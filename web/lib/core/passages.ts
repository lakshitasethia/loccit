import { splitSentences } from './parse'
import type { Passage, Source } from './types'

const MAX_WORDS = 150
const STOP = new Set('a an and are as at be been by can for from has have in is it its of on or our that the their these this those to was we were which with not no than then also such may using used use based'.split(' '))

export const terms = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/\d+(?:\.\d+)?|[a-z]{2,}/g)?.filter((w) => !STOP.has(w))
    .map((w) => (/^\d/.test(w) ? w : w.replace(/(?:ies)$/, 'y').replace(/(?:ing|ed|es|s|ly)$/, '').replace(/e$/, ''))) ?? []

/** Cuts a source into passages of whole sentences, each within one section. */
export function chunk(source: Source): Passage[] {
  const out: Passage[] = []
  const push = (heading: string, text: string) => text && out.push({ id: out.length, heading, text, score: 0 })
  let heading = ''
  let buf: string[] = []
  let count = 0
  const flush = () => { push(heading, buf.join(' ')); buf = []; count = 0 }
  for (const s of source.sections) {
    if (s.heading !== heading) { flush(); heading = s.heading }
    for (let sentence of splitSentences(s.text)) {
      let w = sentence.split(' ')
      while (w.length > MAX_WORDS) { flush(); push(heading, w.slice(0, MAX_WORDS).join(' ')); w = w.slice(MAX_WORDS) }
      sentence = w.join(' ')
      if (count + w.length > MAX_WORDS) {
        const last = buf[buf.length - 1]
        flush()
        // One sentence of overlap, so evidence split across two passages is not lost.
        if (last && last.split(' ').length + w.length <= MAX_WORDS) { buf = [last]; count = last.split(' ').length }
      }
      buf.push(sentence)
      count += w.length
    }
  }
  flush()
  return out
}

/** BM25 keyword ranking. The judge then reads the best few. */
export function topPassages(query: string, source: Source, k: number): Passage[] {
  const all = chunk(source)
  if (!all.length) return []
  const docs = all.map((p) => terms(`${p.heading} ${p.text}`))
  const avg = docs.reduce((n, d) => n + d.length, 0) / docs.length || 1
  const q = [...new Set(terms(query))]
  const df = new Map(q.map((t) => [t, docs.filter((d) => d.includes(t)).length]))
  return all.map((p, i) => {
    let score = 0
    for (const t of q) {
      const tf = docs[i].filter((x) => x === t).length
      if (tf) score += Math.log(1 + (docs.length - df.get(t)! + 0.5) / (df.get(t)! + 0.5)) * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * docs[i].length / avg))
    }
    return { ...p, score }
  }).sort((a, b) => b.score - a.score || a.id - b.id).slice(0, k)
}
