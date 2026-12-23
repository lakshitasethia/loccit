import { expect, test } from 'vitest'
import { enrich, resolveReference, titleSimilarity } from '../lib/core/resolve'
import type { Http } from '../lib/core/types'

const json = (o: unknown, status = 200) => ({ status, text: JSON.stringify(o) })
function fake(routes: Record<string, { status: number; text: string }>) {
  const seen: string[] = []
  const http: Http = async (url) => {
    seen.push(url)
    const hit = Object.keys(routes).find((k) => url.includes(k))
    return { url, ...(hit ? routes[hit] : { status: 404, text: '' }) }
  }
  return { http, seen }
}
const crossref = (title: string, year: number, doi = '10.1/x') =>
  json({ message: { items: [{ title: [title], DOI: doi, issued: { 'date-parts': [[year]] }, author: [{ family: 'Lee', given: 'J' }] }] } })
const openalex = (title: string, year: number) =>
  json({ results: [{ display_name: title, publication_year: year, authorships: [], ids: { openalex: 'https://openalex.org/W1' } }] })
const quiet = { 'export.arxiv.org': { status: 200, text: '<feed></feed>' }, 'api.openalex.org': json({ results: [] }) }

test('title similarity ignores case, punctuation and accents', () => {
  expect(titleSimilarity('Attention Is All You Need', 'attention is all you need.')).toBe(1)
  expect(titleSimilarity('Pokémon: a study', 'Pokemon a study')).toBe(1)
  expect(titleSimilarity('Attention is all you need', 'Attention is not all you need for grammar')).toBeLessThan(0.85)
})

test('an arXiv id is used directly, without a title search', async () => {
  const page = `<meta name="citation_title" content="Layer Normalization"/><meta name="citation_date" content="2016/07/21"/><meta name="citation_author" content="Ba, Jimmy"/><meta name="citation_abstract" content="Training is costly."/>`
  const { http, seen } = fake({ 'arxiv.org/abs/1607.06450': { status: 200, text: page } })
  const r = await resolveReference({ key: '1', raw: 'x', title: 'Layer normalization', arxivId: '1607.06450' }, http)
  expect(r).toMatchObject({ title: 'Layer Normalization', year: 2016, arxivId: '1607.06450', abstract: 'Training is costly.', via: 'arxiv' })
  expect(seen).toHaveLength(1)
})

test('an arXiv id that points to a different paper is not trusted', async () => {
  const page = '<meta name="citation_title" content="Dark matter halos in dwarf galaxies"/>'
  const { http } = fake({ 'arxiv.org/abs/1607.06450': { status: 200, text: page } })
  expect(await resolveReference({ key: '1', raw: 'x', title: 'Layer normalization', arxivId: '1607.06450' }, http)).toBeNull()
})

test('a similar title is not accepted as the same paper', async () => {
  const { http } = fake({ ...quiet, 'api.crossref.org': crossref('Dropout: An Effective Approach to Prevent Neural Networks from Overfitting', 2025) })
  const r = await resolveReference({ key: '1', raw: 'x', title: 'Dropout: a simple way to prevent neural networks from overfitting', year: 2014 }, http)
  expect(r).toBeNull()
})

test('the same title from a very different year is not accepted', async () => {
  const { http } = fake({ ...quiet, 'api.crossref.org': crossref('Sparse attention', 2009) })
  expect(await resolveReference({ key: '1', raw: 'x', title: 'Sparse attention', year: 2020 }, http)).toBeNull()
})

test('when one database is rate limited the next is asked', async () => {
  const { http } = fake({ 'api.crossref.org': { status: 429, text: '' }, 'api.openalex.org': openalex('Sparse attention', 2020) })
  expect(await resolveReference({ key: '1', raw: 'x', title: 'Sparse attention', year: 2020 }, http)).toMatchObject({ via: 'openalex' })
})

test('if every database was unavailable it throws, so this is not reported as not found', async () => {
  const { http } = fake({ api: { status: 429, text: '' }, europepmc: { status: 503, text: '' } })
  await expect(resolveReference({ key: '1', raw: 'x', title: 'Sparse attention' }, http)).rejects.toThrow(/unavailable/)
})

test('one extra word makes a short title a different paper', async () => {
  const { http } = fake({ ...quiet, 'api.crossref.org': crossref('Associative Long Short-Term Memory', 1997) })
  expect(await resolveReference({ key: '1', raw: 'x', title: 'Long short-term memory', year: 1997 }, http)).toBeNull()
})

test('looking for an open copy never swaps in a different paper or year', async () => {
  const atom = '<feed><entry><id>http://arxiv.org/abs/1602.03032v2</id><title>Long Short-Term Memory</title><published>2016-02-09</published></entry></feed>'
  const { http } = fake({ 'export.arxiv.org': { status: 200, text: atom } })
  const r = await enrich({ title: 'Long Short-Term Memory', year: 1997, authors: [], url: 'https://doi.org/10.1/x', via: 'crossref' }, http)
  expect(r.arxivId).toBeUndefined()
})

test('if a main database never answered, the paper is not reported as missing', async () => {
  const { http } = fake({ ...quiet, 'api.crossref.org': json({ message: { items: [] } }), 'export.arxiv.org': { status: 429, text: '' }, europepmc: json({}) })
  await expect(resolveReference({ key: '1', raw: 'x', title: 'Sparse attention' }, http)).rejects.toThrow(/unavailable/)
})

test('a shortened title is accepted when the first author and year agree, and only then', async () => {
  const atom = (author: string) => ({ ...quiet, 'api.crossref.org': json({ message: { items: [] } }), 'export.arxiv.org': { status: 200, text: `<feed><entry><id>http://arxiv.org/abs/1606.01933v2</id><title>A Decomposable Attention Model for Natural Language Inference</title><published>2016-06-06</published><author><name>${author}</name></author></entry></feed>` } })
  const ref = { key: '1', raw: 'x', title: 'A decomposable attention model', year: 2016, authors: ['Ankur Parikh', 'Oscar Täckström'] }
  expect(await resolveReference(ref, fake(atom('Ankur P. Parikh')).http)).toMatchObject({ arxivId: '1606.01933' })
  expect(await resolveReference(ref, fake(atom('Mei Chen')).http)).toBeNull()
})

test('a published review or correction of a paper is not mistaken for the paper', async () => {
  const title = 'Scite: a smart citation index that displays the context of citations and classifies their intent using deep learning'
  const items = (...t: string[]) => json({ message: { items: t.map((x, i) => ({ title: [x], DOI: `10.1/${i}`, issued: { 'date-parts': [[2021]] }, author: [] })) } })
  const ref = { key: 'a', raw: title, title, year: 2021 }
  const both = await resolveReference(ref, fake({ ...quiet, 'api.crossref.org': items(`Review for "${title}"`, title) }).http)
  expect(both?.doi).toBe('10.1/1')
  for (const other of [`Review for "${title}"`, `Decision letter for "${title}"`, `Correction to: ${title}`])
    expect(await resolveReference(ref, fake({ ...quiet, 'api.crossref.org': items(other) }).http)).toBeNull()
})

test('a short, common title is searched for with its author and year', async () => {
  const f = fake({ ...quiet, 'api.crossref.org': crossref('Random decision forests', 1995) })
  await resolveReference({ key: 'a', raw: '', title: 'Random decision forests', year: 1995, authors: ['Tin Kam Ho'] }, f.http)
  const asked = decodeURIComponent(f.seen.find((u) => u.includes('crossref'))!)
  expect(asked).toMatch(/Random decision forests ho 1995$/)
  // Databases that search titles only must not be sent the author.
  const g = fake({ ...quiet, 'api.crossref.org': json({ message: { items: [] } }) })
  await resolveReference({ key: 'a', raw: '', title: 'Random decision forests', year: 1995, authors: ['Tin Kam Ho'] }, g.http)
  expect(g.seen.filter((u) => !u.includes('crossref')).some((u) => /ho(%20|\+| )1995/i.test(u))).toBe(false)
})

test('a preprint renamed since it was cited is still found by its arXiv id', async () => {
  const page = (author: string) => ({ status: 200, text: `<meta name="citation_title" content="Large Language Models Are Latent Variable Models: Explaining and Finding Good Demonstrations for In-Context Learning"><meta name="citation_author" content="${author}"><meta name="citation_date" content="2023/01/27">` })
  const ref = { key: 'a', raw: '', arxivId: '2301.11916', year: 2023, authors: ['Xinyi Wang'], title: 'Large language models are implicitly topic models: Explaining and finding good demonstrations for in-context learning' }
  expect((await resolveReference(ref, fake({ 'arxiv.org/abs': page('Wang, Xinyi') }).http))?.arxivId).toBe('2301.11916')
  expect(await resolveReference(ref, fake({ 'arxiv.org/abs': page('Smith, Ann') }).http)).toBeNull()
})
