import { expect, test } from 'vitest'
import { fetchSource, isAllowedUrl, safeHttp } from '../lib/core/fetch-source'
import type { Http, Resolved } from '../lib/core/types'

const base: Resolved = { title: 'T', authors: [], url: 'https://doi.org/10.1/x', via: 'crossref' }
const long = 'We measured a gain of 0.4 BLEU on the test set. '.repeat(40)

test('only scholarly hosts over https are allowed', () => {
  expect(isAllowedUrl('https://arxiv.org/html/1706.03762')).toBe(true)
  expect(isAllowedUrl('https://www.ebi.ac.uk/europepmc/webservices/rest/PMC1/fullTextXML')).toBe(true)
  for (const bad of ['http://arxiv.org/x', 'http://169.254.169.254/latest', 'https://arxiv.org.evil.com/', 'https://user@evil.com/arxiv.org', 'file:///etc/passwd', 'https://localhost/', 'nonsense'])
    expect(isAllowedUrl(bad)).toBe(false)
})

test('a redirect to a private address is refused', async () => {
  const hops: string[] = []
  const http = safeHttp(async (url) => {
    hops.push(String(url))
    return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data' } })
  })
  await expect(http('https://arxiv.org/abs/1')).rejects.toThrow(/not allowed/)
  expect(hops).toEqual(['https://arxiv.org/abs/1'])
})

test('a page over the size limit is refused', async () => {
  const http = safeHttp(async () => new Response('x'.repeat(5000)), { maxBytes: 1000 })
  await expect(http('https://arxiv.org/abs/1')).rejects.toThrow(/too large/)
})

test('arXiv papers give full text with headings', async () => {
  const html = `<article class="ltx_document"><h1 class="ltx_title_document">T</h1><section><h2>3 Results</h2><p class="ltx_p">${long}</p></section></article>`
  const http: Http = async (url) => ({ url, status: url.includes('/html/') ? 200 : 404, text: html })
  const s = await fetchSource({ ...base, arxivId: '1607.06450' }, http)
  expect(s.access).toBe('full')
  expect(s.sections[0].heading).toBe('3 Results')
  expect(s.sections[0].text).toContain('0.4 BLEU')
})

test('Europe PMC papers give full text', async () => {
  const xml = `<article><front><article-meta><abstract><p>Short.</p></abstract></article-meta></front><body><sec><title>Methods</title><p>${long}</p></sec></body></article>`
  const http: Http = async (url) => ({ url, status: 200, text: xml })
  const s = await fetchSource({ ...base, pmcid: 'PMC123' }, http)
  expect(s).toMatchObject({ access: 'full' })
  expect(s.sections[0].heading).toBe('Methods')
})

test('falls back to the abstract, and says so', async () => {
  const http: Http = async (url) => ({ url, status: 404, text: '' })
  const s = await fetchSource({ ...base, arxivId: '1607.06450', abstract: 'Training is costly.' }, http)
  expect(s).toMatchObject({ access: 'abstract', sections: [{ heading: 'Abstract', text: 'Training is costly.' }] })
})

test('with nothing to read, access is none', async () => {
  const http: Http = async (url) => ({ url, status: 404, text: '' })
  expect((await fetchSource(base, http)).access).toBe('none')
})

test('a rate limit gets one second try, then is passed on', async () => {
  let calls = 0
  const http = safeHttp(async () => new Response('', { status: ++calls < 2 ? 429 : 200 }), { pace: 0 })
  expect((await http('https://api.crossref.org/works')).status).toBe(200)
  const busy = safeHttp(async () => { calls++; return new Response('', { status: 429 }) }, { pace: 0 })
  calls = 0
  expect((await busy('https://api.crossref.org/works')).status).toBe(429)
  expect(calls).toBe(2)
})
