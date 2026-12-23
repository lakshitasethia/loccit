import { isCredit } from '../lib/claims'
import { describe, expect, test } from 'vitest'
import { runCheck, type Deps, type Job, type Outcome, type Store } from '../lib/pipeline'
import { rewriteClaims } from '../lib/claims'
import type { JudgeScores, Reference, Source } from '../lib/core/types'

const yes: JudgeScores = { supported: 0.95, partly: 0.03, contradicted: 0.01, unsupported: 0.01 }
const silent: JudgeScores = { supported: 0.01, partly: 0.02, contradicted: 0.01, unsupported: 0.96 }
const unsure: JudgeScores = { supported: 0.3, partly: 0.3, contradicted: 0.2, unsupported: 0.2 }
const text = (t: string): Source => ({ access: 'full', url: 'https://arxiv.org/x', sections: [{ heading: 'Results', text: t }] })
const ref = (key: string): Reference => ({ key, raw: `Paper ${key}`, title: `Paper ${key}` })

function memory(n: number, claim = (i: number) => `Method ${i} improves results`) {
  const jobs = Array.from({ length: n }, (_, i): Job & { state: string } => ({ id: i, claim_id: `c${i}`, ref_key: String(i), claim: claim(i), focus: claim(i), attempts: 0, state: 'queued' }))
  const saved = new Map<number, Outcome[]>()
  const store: Store = {
    take: async (k) => jobs.filter((j) => j.state === 'queued').slice(0, k).map((j) => { j.state = 'working'; j.attempts++; return { ...j } }),
    save: async (id, o) => { jobs[id].state = 'done'; saved.set(id, [...(saved.get(id) ?? []), o]) },
    retry: async (id) => { jobs[id].state = 'queued' },
  }
  return { jobs, saved, store, final: (i: number) => saved.get(i)!.at(-1)! }
}
const deps = (over: Partial<Deps> = {}): Deps => ({
  reference: ref,
  paper: async (r) => ({ found: { title: r.title!, authors: [], url: 'https://arxiv.org/x', via: 'arxiv' }, source: text('Method improves results a lot.') }),
  judge: async (pairs) => pairs.map(() => yes),
  llm: null,
  spendLlm: async () => false,
  ...over,
})

describe('runCheck', () => {
  test('120 citations all reach a verdict', async () => {
    const m = memory(120)
    const r = await runCheck(m.store, deps(), { lanes: 6, untilMs: Date.now() + 20_000 })
    expect(m.saved.size).toBe(120)
    expect(r.finished).toBe(true)
  })

  test('one source that keeps failing does not stop the rest', async () => {
    const m = memory(5)
    const good = deps()
    await runCheck(m.store, deps({ paper: async (r) => { if (r.key === '2') throw new Error('boom'); return good.paper(r) } }), { lanes: 2, untilMs: Date.now() + 20_000 })
    expect(m.saved.size).toBe(5)
    expect(m.final(2)).toMatchObject({ verdict: 'cant_tell', decidedBy: 'rule' })
    expect(m.final(3).verdict).toBe('supported')
  })

  test('a failing job is tried three times and saved once', async () => {
    const m = memory(1)
    let tries = 0
    await runCheck(m.store, deps({ paper: async () => { tries++; throw new Error('boom') } }), { lanes: 1, untilMs: Date.now() + 20_000 })
    expect(tries).toBe(3)
    expect(m.saved.get(0)).toHaveLength(1)
  })

  test('a paper no database has is "not found", never called fake', async () => {
    const m = memory(1)
    await runCheck(m.store, deps({ paper: async () => ({ found: null, source: null }) }), { lanes: 1, untilMs: Date.now() + 9000 })
    expect(m.final(0).verdict).toBe('not_found')
    expect(m.final(0).reason).not.toMatch(/fake|fabricat|invented/i)
  })

  test('with no LLM quota, unsure cases still get a verdict', async () => {
    const m = memory(1)
    await runCheck(m.store, deps({ judge: async (p) => p.map(() => unsure), llm: async () => { throw new Error('must not be called') } }), { lanes: 1, untilMs: Date.now() + 9000 })
    expect(m.final(0)).toMatchObject({ verdict: 'cant_tell', decidedBy: 'model' })
  })

  test('it stops at its deadline and reports unfinished work', async () => {
    const m = memory(50)
    const r = await runCheck(m.store, deps({ judge: async (p) => { await new Promise((ok) => setTimeout(ok, 20)); return p.map(() => yes) } }), { lanes: 2, untilMs: Date.now() + 100 })
    expect(r.finished).toBe(false)
    expect(m.jobs.filter((j) => j.state === 'working')).toHaveLength(0)
  })

  test('crediting a tool is not reported as an unsupported claim', async () => {
    const m = memory(1, () => 'We use the Adam optimizer')
    await runCheck(m.store, deps({ judge: async (p) => p.map(() => silent) }), { lanes: 1, untilMs: Date.now() + 9000 })
    expect(m.final(0).verdict).toBe('cant_tell')
    expect(m.final(0).reason).toMatch(/what the authors did/i)
  })
})

describe('a contradiction takes two checks', () => {
  const against: JudgeScores = { supported: 0.02, partly: 0.02, contradicted: 0.95, unsupported: 0.01 }
  const says = (verdict: string, quote = 'Method improves results a lot') => async () => ({ content: JSON.stringify({ verdict, quote, reason: 'It says so.' }), toolCalls: [] })
  const run = async (over: Partial<Deps>, claim?: (i: number) => string) => {
    const m = memory(1, claim)
    await runCheck(m.store, deps({ judge: async (p) => p.map(() => against), ...over }), { lanes: 1, untilMs: Date.now() + 9000 })
    return m.final(0)
  }
  test('our model alone cannot accuse a paper', async () => {
    const o = await run({})
    expect(o.verdict).toBe('cant_tell')
    expect(o.reason).toMatch(/may disagree/i)
    expect(o.passage).toBeTruthy()
  })
  test('even a very sure model asks the agent, and agreement stands', async () => {
    expect(await run({ llm: says('contradicted'), spendLlm: async () => true })).toMatchObject({ verdict: 'contradicted', decidedBy: 'agent' })
  })
  test('an agent that is down leaves it undecided', async () => {
    expect((await run({ llm: async () => { throw new Error('429') }, spendLlm: async () => true })).verdict).toBe('cant_tell')
  })
  test('a clash of figures counts as the second check', async () => {
    const o = await run({ paper: async (r) => ({ found: { title: r.title!, authors: [], url: 'https://arxiv.org/x', via: 'arxiv' }, source: text('Method improves results by 4%.') }) }, () => 'Method improves results by 40%')
    expect(o.verdict).toBe('contradicted')
  })
  test('accusations may use the part of the allowance kept for them', async () => {
    const asked: boolean[] = []
    await run({ llm: says('contradicted'), spendLlm: async (urgent) => { asked.push(!!urgent); return true } })
    expect(asked).toEqual([true])
    asked.length = 0
    await run({ judge: async (p) => p.map(() => unsure), llm: says('supported'), spendLlm: async (urgent) => { asked.push(!!urgent); return true } })
    expect(asked).toEqual([false])
  })
})

describe('rewriteClaims', () => {
  const items = [{ id: 1, sentence: 'LSTM [13] and gated recurrent [7] networks are state of the art.', focus: 'gated recurrent', source: 'Empirical evaluation of gated RNNs' }]
  test('uses the standalone wording', async () => {
    const out = await rewriteClaims(items, async () => ({ content: '[{"n":1,"claim":"Gated recurrent networks are state of the art."}]', toolCalls: [] }))
    expect(out.get(1)).toBe('Gated recurrent networks are state of the art.')
  })
  test('a figure that was not in the sentence is refused', async () => {
    const out = await rewriteClaims(items, async () => ({ content: '[{"n":1,"claim":"Gated networks reach 95% accuracy."}]', toolCalls: [] }))
    expect(out.size).toBe(0)
  })
  test('a broken or missing reply changes nothing', async () => {
    expect((await rewriteClaims(items, async () => ({ content: 'sorry', toolCalls: [] }))).size).toBe(0)
    expect((await rewriteClaims(items, async () => { throw new Error('429') })).size).toBe(0)
  })
})

test.each([
  'We used the Adam optimizer with beta_1=0.9 and beta_2=0.98.',
  'We trained a 4-layer transformer on the Wall Street Journal portion of the Penn Treebank.',
  'During training, we employed label smoothing of value 0.1.',
  'Our implementation is built on the tensor library.',
])('%s is what the authors did, not a claim about the source', (s) => expect(isCredit(s)).toBe(true))

test.each([
  'We found that dropout reduces overfitting, which agrees with earlier work.',
  'Separable convolutions decrease the complexity considerably.',
  'Our results are consistent with the finding that larger models generalise better.',
])('%s is still checked', (s) => expect(isCredit(s)).toBe(false))
