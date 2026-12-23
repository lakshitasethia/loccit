import { terms } from './core/passages'
import { splitSentences } from './core/parse'

/** Splits a passage around the sentence that shares most with the claim, which is the one to highlight. */
export function spotlight(passage: string, claim: string): [string, string, string] {
  const about = new Set(terms(claim))
  const sentences = splitSentences(passage)
  let best = 0
  let top = -1
  sentences.forEach((s, i) => {
    const t = new Set(terms(s))
    const shared = [...t].filter((x) => about.has(x)).length / Math.sqrt(t.size + 4)
    if (shared > top) { top = shared; best = i }
  })
  return [sentences.slice(0, best).join(' '), sentences[best] ?? '', sentences.slice(best + 1).join(' ')]
}
