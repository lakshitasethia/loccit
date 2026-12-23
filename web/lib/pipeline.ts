import { escalate } from './agent'
import { isCredit } from './claims'
import { numbersConflict } from './core/numbers'
import { topPassages } from './core/passages'
import type { Decision, JudgeScores, Reference, Resolved, Source } from './core/types'
import { decide } from './core/verdict'
import type { Llm } from './llm'

export type Job = { id: number; claim_id: string; ref_key: string; claim: string; focus: string; attempts: number }
export type Outcome = Omit<Decision, 'escalate'> & { source?: { title: string; year?: number; url: string; access: Source['access'] } }

export type Store = {
  take(n: number): Promise<Job[]>
  save(id: number, o: Outcome): Promise<void>
  retry(id: number): Promise<void>
}
export type Deps = {
  reference(key: string): Reference | undefined
  paper(r: Reference): Promise<{ found: Resolved | null; source: Source | null }>
  judge(pairs: { claim: string; passage: string }[]): Promise<JudgeScores[]>
  llm: Llm | null
  /** True if one more LLM request fits today's free allowance. Part of it is kept for urgent ones. */
  spendLlm(urgent?: boolean): Promise<boolean>
}

const PASSAGES = 6
const MAX_TRIES = 3
const gaveUp = (reason: string): Outcome => ({ verdict: 'cant_tell', confidence: 0, reason, decidedBy: 'rule' })

export async function checkCitation(job: Pick<Job, 'ref_key' | 'focus'>, d: Deps): Promise<Outcome> {
  const ref = d.reference(job.ref_key)
  if (!ref) return gaveUp('This marker has no matching entry in the reference list.')
  const { found, source } = await d.paper(ref)
  if (!found || !source)
    return { verdict: 'not_found', confidence: 0, reason: 'We could not match this reference in five paper databases. It may be a book, a website or a typo, so check it by hand.', decidedBy: 'rule' }

  const about = { title: found.title, year: found.year, url: source.url || found.url, access: source.access }
  const passages = topPassages(job.focus, source, PASSAGES)
  const scores = passages.length ? await d.judge(passages.map((p) => ({ claim: job.focus, passage: `${p.heading}. ${p.text}` }))) : []
  let decision = decide(job.focus, passages, scores, source.access)

  // What the authors did is not something a source can confirm, so it never uses the small LLM allowance.
  if (isCredit(job.focus)) {
    const backed = decision.verdict === 'supported' || decision.verdict === 'partly'
    decision = backed ? { ...decision, escalate: false }
      : { ...decision, verdict: 'cant_tell', escalate: false, reason: 'This says what the authors did with the source, not what the source found, so there is nothing to confirm.' }
  }
  // A false accusation is the worst mistake here, so it takes two checks: our model, and the agent or a clash of figures.
  const alone = (x: Decision) => x.verdict === 'contradicted' && x.decidedBy === 'model' && !numbersConflict(job.focus, x.passage?.text ?? '')
  const urgent = alone(decision)
  if ((decision.escalate || urgent) && d.llm && (await d.spendLlm(urgent))) {
    let first = true
    // Each further step of the agent also has to fit the allowance.
    const metered: Llm = async (m, t) => {
      if (!first && !(await d.spendLlm(urgent))) throw new Error('Daily allowance reached')
      first = false
      return d.llm!(m, t)
    }
    decision = await escalate(job.focus, source, decision, metered)
  }
  if (alone(decision))
    decision = { ...decision, verdict: 'cant_tell', reason: 'Our model thinks this passage may disagree with the claim, but no second check has confirmed it. Read it and decide.' }
  const { verdict, confidence, reason, passage, decidedBy } = decision
  return { verdict, confidence, reason, passage, decidedBy, source: about }
}

/** Works through a check until it is finished or time runs out. A job is only started if there is time left for it. */
export async function runCheck(store: Store, d: Deps, o: { lanes: number; untilMs: number }): Promise<{ finished: boolean; done: number }> {
  let finished = false
  let done = 0
  const lane = async () => {
    while (Date.now() < o.untilMs) {
      const [job] = await store.take(1)
      if (!job) { finished = true; return }
      try {
        await store.save(job.id, await checkCitation(job, d))
        done++
      } catch (e) {
        if (job.attempts < MAX_TRIES) { await store.retry(job.id); continue }
        console.error('citation failed', job.id, (e as Error).message)
        await store.save(job.id, gaveUp('We could not reach this source after three tries.'))
        done++
      }
    }
  }
  await Promise.all(Array.from({ length: o.lanes }, lane))
  return { finished, done }
}
