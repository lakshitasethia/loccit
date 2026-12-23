import { terms } from './core/passages'
import { splitSentences } from './core/parse'
import type { Passage } from './core/types'

/**
 * Splits a passage around the sentence that shares most with the claim, which is the one to highlight.
 * If the agent quoted exact words, those are highlighted instead.
 */
export function spotlight({ text: passage, quote }: Pick<Passage, 'text' | 'quote'>, claim: string): [string, string, string] {
  const at = quote ? passage.toLowerCase().indexOf(quote.toLowerCase()) : -1
  if (at >= 0) return [passage.slice(0, at).trim(), passage.slice(at, at + quote!.length), passage.slice(at + quote!.length).trim()]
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
