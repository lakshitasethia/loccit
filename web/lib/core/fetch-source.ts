import { parse, type HTMLElement } from 'node-html-parser'
import { parseArxivHtml } from './parse'
import type { Http, Resolved, Source } from './types'

const HOSTS = new Set([
  'arxiv.org', 'export.arxiv.org', 'ar5iv.labs.arxiv.org', 'ar5iv.org', 'www.ebi.ac.uk',
  'api.crossref.org', 'api.openalex.org', 'api.semanticscholar.org',
])

export function isAllowedUrl(u: string): boolean {
  try {
    const url = new URL(u)
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && HOSTS.has(url.hostname)
  } catch { return false }
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>

/** The only way this app reaches the network for papers. Every hop is checked, not only the first. */
/** arXiv asks automated clients for no more than one request every three seconds. */
const GAP: Record<string, number> = { 'export.arxiv.org': 3000 }
const nextSlot = new Map<string, number>()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function waitTurn(host: string) {
  if (!GAP[host]) return
  const at = Math.max(Date.now(), nextSlot.get(host) ?? 0)
  nextSlot.set(host, at + GAP[host])
  if (at > Date.now()) await sleep(at - Date.now())
}

export function safeHttp(fetcher: Fetch = fetch, { maxBytes = 12_000_000, timeoutMs = 20_000, pace = 1 } = {}): Http {
  return async (start) => {
    let url = start
    let retried = false
    for (let hop = 0; hop < 5; hop++) {
      if (!isAllowedUrl(url)) throw new Error(`Address not allowed: ${url.slice(0, 80)}`)
      await waitTurn(new URL(url).host)
      const res = await fetcher(url, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'Loccit/1.0 (citation checker)' } })
      if (res.status === 429 && !retried) {
        // One polite second try. After that the caller decides.
        retried = true
        await res.body?.cancel()
        await sleep(Math.min(8000, (+(res.headers.get('retry-after') ?? 0) || 2) * 1000) * pace)
        hop--
        continue
      }
      const next = res.status >= 300 && res.status < 400 && res.headers.get('location')
      if (next) { url = new URL(next, url).href; continue }
      if (+(res.headers.get('content-length') ?? 0) > maxBytes) throw new Error('Page too large')
      const chunks: Uint8Array[] = []
      let size = 0
      if (res.body) for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
        size += c.length
        if (size > maxBytes) throw new Error('Page too large')
        chunks.push(c)
      }
      return { status: res.status, url, text: Buffer.concat(chunks).toString('utf8') }
    }
    throw new Error('Too many redirects')
  }
}

const ENOUGH = 1000
const total = (s: Source['sections']) => s.reduce((n, x) => n + x.text.length, 0)

function arxivSections(html: string): Source['sections'] {
  const out: Source['sections'] = []
  let heading = 'Abstract'
  for (const b of parseArxivHtml(html).blocks) {
    if (b.kind === 'heading') { heading = b.text; continue }
    const text = b.sentences.map((s) => s.text).join(' ')
    if (text) out.push({ heading, text })
  }
  return out
}

function pmcSections(xml: string): Source['sections'] {
  const root = parse(xml)
  const out: Source['sections'] = []
  const add = (heading: string, e: HTMLElement | null) => {
    for (const p of e?.querySelectorAll('p') ?? []) {
      const text = p.text.replace(/\s+/g, ' ').trim()
      if (text) out.push({ heading, text })
    }
  }
  for (const sec of root.querySelectorAll('body > sec')) add(sec.querySelector('title')?.text.trim() || 'Body', sec)
  if (!out.length) add('Body', root.querySelector('body'))
  if (out.length) {
    const body = [...out]
    out.length = 0
    add('Abstract', root.querySelector('abstract'))
    return [...body, ...out]
  }
  return out
}

/** Reads the most complete open copy. `access` records how much was really read. */
export async function fetchSource(r: Resolved, http: Http): Promise<Source> {
  const tries: [string, (t: string) => Source['sections']][] = []
  if (r.arxivId) tries.push([`https://arxiv.org/html/${r.arxivId}`, arxivSections], [`https://ar5iv.labs.arxiv.org/html/${r.arxivId}`, arxivSections])
  if (r.pmcid) tries.push([`https://www.ebi.ac.uk/europepmc/webservices/rest/${r.pmcid}/fullTextXML`, pmcSections])
  for (const [url, read] of tries) {
    try {
      const page = await http(url)
      if (page.status !== 200) continue
      const sections = read(page.text)
      if (total(sections) >= ENOUGH) return { access: 'full', url, sections }
    } catch { /* try the next copy */ }
  }
  if (r.abstract) return { access: 'abstract', url: r.url, sections: [{ heading: 'Abstract', text: r.abstract }] }
  return { access: 'none', url: r.url, sections: [] }
}
