import { numbersConflict } from './numbers'
import type { Decision, JudgeScores, Passage, Source } from './types'

/** Below this the judge abstains. */
export const SURE = 0.6
/** Below this a verdict stands, but is worth a second look when quota allows. */
export const VERY_SURE = 0.85

const speaks = (s: JudgeScores) => Math.max(s.supported, s.partly, s.contradicted)

/** Turns the judge's scores for a source's best passages into one verdict. */
export function decide(claim: string, passages: Passage[], scores: JudgeScores[], access: Source['access']): Decision {
  const model = { decidedBy: 'model' as const, against: Math.max(0, ...scores.map((x) => x.contradicted)) }
  if (access === 'none' || !passages.length)
    return { verdict: 'cant_tell', confidence: 0, reason: 'No open copy of this source was available to read.', decidedBy: 'rule', escalate: false }

  const best = scores.reduce((b, s, i) => (speaks(s) > speaks(scores[b]) ? i : b), 0)
  const [passage, s] = [passages[best], scores[best]]
  const strongest = (['supported', 'partly', 'contradicted'] as const).reduce((a, b) => (s[b] > s[a] ? b : a))
  const confidence = s[strongest]

  if (confidence >= SURE) {
    if (strongest !== 'contradicted' && numbersConflict(claim, passage.text))
      return { ...model, verdict: 'cant_tell', confidence, passage, escalate: true, reason: 'The wording matches, but the figures in the claim and the source look different.' }
    const other = strongest === 'supported' ? 'contradicted' : strongest === 'contradicted' ? 'supported' : null
    if (other && scores.some((x) => x[other] >= SURE))
      return { ...model, verdict: 'cant_tell', confidence, passage, escalate: true, reason: 'Different parts of the source seem to point in different directions.' }
    const reason = { supported: 'This passage states the claim.', partly: 'This passage backs part of the claim, or a weaker version of it.', contradicted: 'This passage conflicts with the claim.' }[strongest]
    return { ...model, verdict: strongest, confidence, passage, reason, escalate: confidence < VERY_SURE }
  }

  const silence = Math.min(...scores.map((x) => x.unsupported))
  if (silence >= SURE) {
    if (access === 'full')
      return { ...model, verdict: 'not_in_source', confidence: silence, passage, escalate: silence < VERY_SURE, reason: 'We read the full text and found nothing that backs this claim. The closest passage is shown.' }
    return { ...model, verdict: 'cant_tell', confidence: silence, passage, escalate: false, reason: 'Only the abstract is open, and it does not mention this. The full paper might.' }
  }
  return { ...model, verdict: 'cant_tell', confidence, passage, escalate: true, reason: 'The closest passage is not clear enough to decide either way.' }
}
