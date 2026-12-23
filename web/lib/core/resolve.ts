import { parse } from 'node-html-parser'
import type { Http, Reference, Resolved } from './types'

const SAME_PAPER = 0.85
const MAX_YEAR_GAP = 2

const words = (s: string) =>
  s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/<[^>]+>/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)

/** Dice overlap of word pairs. Order matters, so "is all" and "is not all" differ. */
export function titleSimilarity(a: string, b: string): number {
  const [x, y] = [words(a), words(b)]
  if (!x.length || !y.length) return 0
  if (x.join(' ') === y.join(' ')) return 1
  const pairs = (w: string[]) => (w.length < 2 ? w : w.slice(1).map((v, i) => `${w[i]} ${v}`))
  const [p, q] = [pairs(x), pairs(y)]
  const left = [...q]
  let shared = 0
  for (const v of p) {
    const i = left.indexOf(v)
    if (i >= 0) { shared++; left.splice(i, 1) }
  }
  return (2 * shared) / (p.length + q.length)
}

/** One differing word is allowed per eight, so short titles must match exactly. */
function sameTitle(a: string, b: string): boolean {
  const [x, y] = [words(a), words(b)]
  const left = [...y]
  const missing = x.filter((w) => { const i = left.indexOf(w); if (i >= 0) left.splice(i, 1); return i < 0 }).length
  return Math.max(missing, left.length) <= Math.floor(Math.min(x.length, y.length) / 8) && titleSimilarity(a, b) >= SAME_PAPER
}
/** Names come as "Xinyi Wang", "Wang, Xinyi" (arXiv) and "Wang X" (Europe PMC). */
const surname = (s = '') => words(s.includes(',') ? s.split(',')[0] : s.trim().replace(/\s+[A-Z]{1,3}$/, '')).at(-1)
/** Reference lists often drop the end of a title. That is fine if the first author and year agree. */
function shortened(ref: Reference, title: string, authors: string[], year?: number): boolean {
  const [short, long] = [words(ref.title ?? ''), words(title)]
  return short.length >= 3 && long.length > short.length && short.every((w, i) => w === long[i])
    && !!ref.year && !!year && Math.abs(ref.year - year) <= 1
    && !!surname(ref.authors?.[0]) && surname(ref.authors?.[0]) === surname(authors[0])
}
/** Journals publish reviews and corrections as records of their own, named after the paper. */
const ABOUT_A_PAPER = /^(peer )?(review|decision letter|author response|response|reply|correction|corrigendum|erratum|retraction|addendum|comment)( notice)? (for|to|of|on) /
const isNotice = (title: string) => ABOUT_A_PAPER.test(words(title).join(' '))
const yearsApart = (a?: number, b?: number) => !!(a && b && Math.abs(a - b) > MAX_YEAR_GAP)

function samePaper(ref: Reference, title: string, year?: number, authors: string[] = []): boolean {
  if (ref.title && !sameTitle(ref.title, title) && !shortened(ref, title, authors, year)) return false
  if (isNotice(title) && !isNotice(ref.title ?? ref.raw)) return false
  // With no parsed title, the full title must at least appear in the reference as written.
  if (!ref.title && !words(ref.raw).join(' ').includes(words(title).join(' '))) return false
  return !yearsApart(ref.year, year)
}

const plain = (s?: string | null) => s?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() || undefined

export async function arxivPage(id: string, http: Http): Promise<Resolved | null> {
  const r = await http(`https://arxiv.org/abs/${id}`)
  if (r.status !== 200) return null
  const meta = parse(r.text).querySelectorAll('meta')
  const all = (n: string) => meta.filter((m) => m.getAttribute('name') === n).map((m) => m.getAttribute('content') ?? '')
  const title = all('citation_title')[0]
  if (!title) return null
  const year = +(all('citation_date')[0]?.slice(0, 4) ?? 0) || undefined
  return { title, year, authors: all('citation_author'), arxivId: id, abstract: plain(all('citation_abstract')[0]), url: `https://arxiv.org/abs/${id}`, via: 'arxiv' }
}

type Search = (q: string, http: Http) => Promise<Resolved[]>
class Unavailable extends Error {}

async function getJson(url: string, http: Http) {
  const r = await http(url)
  if (r.status === 429 || r.status >= 500) throw new Unavailable()
  if (r.status !== 200) return null
  try { return JSON.parse(r.text) } catch { throw new Unavailable() }
}

const crossref: Search = async (q, http) => {
  const d = await getJson(`https://api.crossref.org/works?rows=5&select=title,DOI,issued,author,abstract&query.bibliographic=${encodeURIComponent(q)}`, http)
  return (d?.message?.items ?? []).map((x: any) => ({
    title: x.title?.[0] ?? '', year: x.issued?.['date-parts']?.[0]?.[0] ?? undefined,
    authors: (x.author ?? []).map((a: any) => [a.given, a.family].filter(Boolean).join(' ')),
    doi: x.DOI, abstract: plain(x.abstract), url: `https://doi.org/${x.DOI}`, via: 'crossref' as const,
  }))
}

const arxivIdIn = (s?: string | null) => s?.match(/arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})/i)?.[1] ?? s?.match(/10\.48550\/arxiv\.(\d{4}\.\d{4,5})/i)?.[1]

function fromOpenalex(x: any): Resolved {
  const inverted: Record<string, number[]> | undefined = x.abstract_inverted_index
  const abstract = inverted && Object.entries(inverted).flatMap(([w, at]) => at.map((i) => [i, w] as const)).sort((a, b) => a[0] - b[0]).map((p) => p[1]).join(' ')
  const doi = x.doi?.replace('https://doi.org/', '')
  const arxivId = (x.locations ?? []).map((l: any) => arxivIdIn(l.landing_page_url) ?? arxivIdIn(l.pdf_url)).find(Boolean) ?? arxivIdIn(x.doi)
  return {
    title: x.display_name ?? '', year: x.publication_year, authors: (x.authorships ?? []).map((a: any) => a.author?.display_name).filter(Boolean),
    doi, arxivId, pmcid: x.ids?.pmcid?.match(/PMC\d+/)?.[0] ?? (x.ids?.pmcid ? `PMC${x.ids.pmcid.match(/\d+/)?.[0]}` : undefined),
    abstract: abstract || undefined, url: doi ? `https://doi.org/${doi}` : x.ids?.openalex, via: 'openalex',
  }
}
const OA_FIELDS = 'select=ids,doi,display_name,publication_year,authorships,locations,abstract_inverted_index'
const openalex: Search = async (q, http) => {
  const d = await getJson(`https://api.openalex.org/works?per-page=5&${OA_FIELDS}&filter=title.search:${encodeURIComponent(words(q).join(' '))}`, http)
  return (d?.results ?? []).map(fromOpenalex)
}

function fromS2(x: any): Resolved {
  const doi = x.externalIds?.DOI
  return {
    title: x.title ?? '', year: x.year ?? undefined, authors: (x.authors ?? []).map((a: any) => a.name), doi,
    arxivId: x.externalIds?.ArXiv, pmcid: x.externalIds?.PubMedCentral && `PMC${x.externalIds.PubMedCentral}`,
    abstract: plain(x.abstract), url: doi ? `https://doi.org/${doi}` : `https://www.semanticscholar.org/paper/${x.paperId}`, via: 'semanticscholar',
  }
}
const S2_FIELDS = 'fields=title,year,authors,externalIds,abstract'
const semanticScholar: Search = async (q, http) => {
  const d = await getJson(`https://api.semanticscholar.org/graph/v1/paper/search?limit=5&${S2_FIELDS}&query=${encodeURIComponent(q)}`, http)
  return (d?.data ?? []).map(fromS2)
}

const arxivSearch: Search = async (q, http) => {
  const r = await http(`https://export.arxiv.org/api/query?max_results=5&search_query=${encodeURIComponent(`ti:"${words(q).join(' ')}"`)}`)
  if (r.status === 429 || r.status >= 500) throw new Unavailable()
  if (r.status !== 200) return []
  return parse(r.text).querySelectorAll('entry').map((e) => {
    const arxivId = arxivIdIn(e.querySelector('id')?.text)
    return {
      title: plain(e.querySelector('title')?.text) ?? '', year: +(e.querySelector('published')?.text.slice(0, 4) ?? 0) || undefined,
      authors: e.querySelectorAll('author name').map((n) => n.text), arxivId, abstract: plain(e.querySelector('summary')?.text),
      url: `https://arxiv.org/abs/${arxivId}`, via: 'arxiv' as const,
    }
  }).filter((x) => x.arxivId)
}

const EPMC = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=5&query='
function fromEpmc(x: any): Resolved {
  return {
    title: plain(x.title)?.replace(/\.$/, '') ?? '', year: +x.pubYear || undefined, authors: x.authorString?.split(', ') ?? [],
    doi: x.doi, pmcid: x.isOpenAccess === 'Y' ? x.pmcid : undefined, abstract: plain(x.abstractText),
    url: x.doi ? `https://doi.org/${x.doi}` : `https://europepmc.org/article/${x.source}/${x.id}`, via: 'europepmc',
  }
}
const europePmc: Search = async (q, http) => {
  const d = await getJson(EPMC + encodeURIComponent(`TITLE:"${words(q).join(' ')}"`), http)
  return (d?.resultList?.result ?? []).map(fromEpmc)
}

/**
 * Finds the paper a reference points to. Null means the three main databases all answered and
 * none had it. If one of them did not answer this throws, so an outage or a rate limit is
 * never reported as a missing paper.
 */
export async function resolveReference(ref: Reference, http: Http): Promise<Resolved | null> {
  if (ref.arxivId) {
    const hit = await arxivPage(ref.arxivId, http)
    // Preprints get renamed. The id, the first author and most of the title are enough to be sure.
    const renamed = hit && !!surname(ref.authors?.[0]) && surname(ref.authors?.[0]) === surname(hit.authors[0]) && titleSimilarity(ref.title ?? '', hit.title) >= 0.5
    if (hit) return renamed || samePaper({ ...ref, year: undefined }, hit.title) ? hit : null
  }
  const query = ref.title ?? ref.raw.slice(0, 200)
  // Crossref searches whole references, and many papers share a short title, so it also gets the author and year.
  const fuller = ref.title ? [query, surname(ref.authors?.[0]), ref.year].filter(Boolean).join(' ') : query
  const silent = new Set<Search>()
  for (const search of [crossref, arxivSearch, openalex, semanticScholar, europePmc]) {
    let found: Resolved[]
    try { found = await search(search === crossref ? fuller : query, http) } catch { silent.add(search); continue }
    const same = found.filter((f) => f.title && samePaper(ref, f.title, f.year, f.authors))
    if (same.length) return same.find((f) => f.arxivId || f.pmcid || f.abstract) ?? same[0]
  }
  if ([crossref, arxivSearch, openalex].some((s) => silent.has(s))) throw new Error('Paper databases are unavailable right now')
  return null
}

/** Looks for an open copy or abstract of a paper already identified. Failure here is harmless. */
export async function enrich(r: Resolved, http: Http): Promise<Resolved> {
  if (r.arxivId || r.pmcid) return r
  let out = r
  const add = (x?: Resolved | null) => {
    if (!x || !sameTitle(x.title, r.title) || yearsApart(x.year, r.year)) return
    out = { ...out, arxivId: out.arxivId ?? x.arxivId, pmcid: out.pmcid ?? x.pmcid, abstract: out.abstract ?? x.abstract }
  }
  const doi = r.doi && encodeURIComponent(r.doi)
  const tries: (() => Promise<void>)[] = [
    async () => { if (doi) { const d = await getJson(`https://api.openalex.org/works/doi:${doi}?${OA_FIELDS}`, http); add(d && fromOpenalex(d)) } },
    async () => { for (const x of await arxivSearch(r.title, http)) add(x) },
    async () => { if (doi) { const d = await getJson(EPMC + encodeURIComponent(`DOI:"${r.doi}"`), http); add(d?.resultList?.result?.[0] && fromEpmc(d.resultList.result[0])) } },
    async () => { if (doi) { const d = await getJson(`https://api.semanticscholar.org/graph/v1/paper/DOI:${doi}?${S2_FIELDS}`, http); add(d && fromS2(d)) } },
  ]
  for (const t of tries) {
    if (out.arxivId || out.pmcid) break
    try { await t() } catch { /* try the next one */ }
  }
  return out
}
