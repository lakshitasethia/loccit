import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { parseArxivHtml, parsePlain } from '../lib/core/parse'

const numbered = Array.from({ length: 8 }, (_, i) => `[${i + 1}] Author ${i + 1}. Paper number ${i + 1}. 201${i}.`).join('\n')

describe('plain text', () => {
  test('a range such as [3-6] cites every paper in it', () => {
    const p = parsePlain('Many groups confirmed this effect [3-6].', numbered)
    expect(p.claims[0].refKeys).toEqual(['3', '4', '5', '6'])
  })

  test('a list such as [1, 4] cites both', () => {
    expect(parsePlain('It works well [1, 4].', numbered).claims[0].refKeys).toEqual(['1', '4'])
  })

  test('grouped author-year citations are separated', () => {
    const refs = 'Lee, J. (2020). Sparse attention.\nKim, H. (2021). Dense retrieval.'
    const p = parsePlain('This has been shown before (Lee, 2020; Kim, 2021).', refs)
    expect(p.claims[0].refKeys).toHaveLength(2)
    expect(p.references.map((r) => r.year)).toEqual([2020, 2021])
  })

  test('a narrative citation, Lee et al. (2020), is found', () => {
    const p = parsePlain('Lee et al. (2020) report faster training.', 'Lee, J. and Roy, A. (2020). Sparse attention.')
    expect(p.claims).toHaveLength(1)
  })

  test('abbreviations do not split a sentence', () => {
    const p = parsePlain('As Smith et al. noted in Fig. 2, i.e. the main plot, loss falls by 0.4 points [1]. Next we go on.', numbered)
    expect(p.claims).toHaveLength(1)
    expect(p.claims[0].text).toContain('As Smith et al. noted')
    expect(p.claims[0].text).toContain('0.4 points')
  })

  test('reads BibTeX and LaTeX cite commands', () => {
    const bib = `@article{vaswani2017,
      title = {Attention Is {All} You Need}, author = {Vaswani, Ashish and Shazeer, Noam},
      year = {2017}, doi = {10.5555/3295222}, eprint = {1706.03762}
    }`
    const p = parsePlain('Transformers drop recurrence \\citep{vaswani2017}.', bib)
    expect(p.references[0]).toMatchObject({
      key: 'vaswani2017', title: 'Attention Is All You Need', year: 2017, doi: '10.5555/3295222', arxivId: '1706.03762',
    })
    expect(p.claims[0].refKeys).toEqual(['vaswani2017'])
  })

  test('each source gets the part of the sentence it is cited for', () => {
    const p = parsePlain('Dropout reduces overfitting in large networks [1], while batch normalisation speeds up training [2].', numbered)
    expect(p.claims[0].focus['1']).toContain('Dropout reduces overfitting')
    expect(p.claims[0].focus['1']).not.toContain('batch normalisation')
    expect(p.claims[0].focus['2']).toContain('batch normalisation speeds up training')
  })

  test('a marker with no matching reference is ignored, not invented', () => {
    expect(parsePlain('Odd claim [99].', numbered).claims).toHaveLength(0)
  })
})

describe('arXiv HTML', () => {
  const p = parseArxivHtml(readFileSync(join(__dirname, 'fixtures/attention.html'), 'utf8'))

  test('finds the title, references and claims', () => {
    expect(p.title).toBe('Attention Is All You Need')
    expect(p.references).toHaveLength(40)
    expect(p.claims.length).toBeGreaterThan(20)
  })

  test('every cited key exists in the reference list', () => {
    const keys = new Set(p.references.map((r) => r.key))
    for (const c of p.claims) for (const k of c.refKeys) expect(keys.has(k)).toBe(true)
  })

  test('reads a reference into fields', () => {
    expect(p.references[0]).toMatchObject({ title: 'Layer normalization', year: 2016, arxivId: '1607.06450' })
  })

  test('the reading view contains each claim once', () => {
    const shown = p.blocks.flatMap((b) => (b.kind === 'para' ? b.sentences.map((s) => s.claimId) : [])).filter(Boolean)
    expect(shown).toEqual(p.claims.map((c) => c.id))
  })
})
