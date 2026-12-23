// Resolves and fetches real references. Usage: pnpm tsx scripts/smoke-sources.ts [arxivId] [count]
import { parseArxivHtml } from '../lib/core/parse'
import { enrich, resolveReference } from '../lib/core/resolve'
import { fetchSource, safeHttp } from '../lib/core/fetch-source'

const [id = '1706.03762', n = '12'] = process.argv.slice(2)
async function main() {
  const http = safeHttp()
  const paper = parseArxivHtml((await http(`https://arxiv.org/html/${id}`)).text)
  console.log(`${paper.title}: ${paper.references.length} references, ${paper.claims.length} claims`)
  const tally: Record<string, number> = {}
  const refs = paper.references.slice(0, +n)
  const t = Date.now()
  await Promise.all([0, 1, 2].map(async (w) => {
    for (let i = w; i < refs.length; i += 3) {
      const ref = refs[i]
      let line = ''
      try {
        const r = await resolveReference(ref, http)
        if (!r) line = 'NOT FOUND'
        else { const s = await fetchSource(await enrich(r, http), http); line = `${s.access} via ${r.via} ${s.url}` }
      } catch (e) { line = `ERROR ${(e as Error).message}` }
      const kind = line.split(' ')[0]
      tally[kind] = (tally[kind] ?? 0) + 1
      console.log(`  ${ref.key.padEnd(10)} ${(ref.title ?? ref.raw).slice(0, 58).padEnd(60)} ${line}`)
    }
  }))
  console.log(tally, `${((Date.now() - t) / 1000).toFixed(0)}s`)
}
main()
