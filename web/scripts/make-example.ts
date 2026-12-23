// Runs the landing page's example through the real services and saves exactly what came back.
// Usage: pnpm tsx --env-file=.env.local scripts/make-example.ts
import { writeFileSync } from 'node:fs'
import { escalate } from '../lib/agent'
import { fetchSource, safeHttp } from '../lib/core/fetch-source'
import { topPassages } from '../lib/core/passages'
import { resolveReference } from '../lib/core/resolve'
import { decide } from '../lib/core/verdict'
import { freeLlm, type Llm } from '../lib/llm'

const claim = 'Transformers beat the previous best English to German translation by over 4 BLEU.'
async function main() {
  const http = safeHttp()
  const found = await resolveReference({ key: '1', raw: '', title: 'Attention Is All You Need', year: 2017 }, http)
  if (!found) throw new Error('reference not resolved')
  const source = await fetchSource({ ...found, arxivId: found.arxivId ?? '1706.03762' }, http)
  const passages = topPassages(claim, source, 6)
  const res = await fetch(process.env.JUDGE_URL!, { method: 'POST', headers: { authorization: `Bearer ${process.env.JUDGE_SECRET}`, 'content-type': 'application/json' }, body: JSON.stringify({ pairs: passages.map((p) => ({ claim, passage: `${p.heading}. ${p.text}` })) }) })
  const { scores } = await res.json()
  const first = decide(claim, passages, scores, source.access)
  const steps: unknown[] = []
  const free = freeLlm(process.env.OPENROUTER_API_KEY!, ['nvidia/nemotron-3-ultra-550b-a55b:free', 'nvidia/nemotron-3.5-lightning:free', 'particle-ai/particle-1:free', 'recursive/flint-v1.1:free'])
  const llm: Llm = async (m, t) => { const r = await free(m, t); steps.push(r.toolCalls.length ? { search: r.toolCalls.map((x) => x.args.query) } : { answer: r.content }); return r }
  const final = await escalate(claim, source, first, llm)
  const at = first.passage ? passages.findIndex((p) => p.id === first.passage!.id) : 0
  const out = { claim, source: { title: found.title, year: found.year, via: found.via, url: source.url, access: source.access }, headings: [...new Set(source.sections.map((s) => s.heading))], passagesRead: passages.map((p) => p.heading), scores: scores[at], first, steps, final }
  writeFileSync('content/example.json', JSON.stringify(out, null, 2))
  console.log(JSON.stringify({ ...out, first: { ...first, passage: first.passage?.heading }, final: { ...final, passage: final.passage?.text.slice(0, 200) } }, null, 1))
}
main()
