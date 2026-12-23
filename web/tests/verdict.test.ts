import { describe, expect, test } from 'vitest'
import { numbersConflict } from '../lib/core/numbers'
import { topPassages } from '../lib/core/passages'
import { decide } from '../lib/core/verdict'
import type { JudgeScores, Passage, Source } from '../lib/core/types'

const s = (supported: number, partly: number, contradicted: number, unsupported: number): JudgeScores => ({ supported, partly, contradicted, unsupported })
const p = (id: number, text: string): Passage => ({ id, heading: 'Results', text, score: 1 })

describe('numbers', () => {
  test('a different figure with the same unit conflicts', () => {
    expect(numbersConflict('Dropout improves BLEU by 4 points', 'We see BLEU improve by 0.4 points on test.')).toBe(true)
    expect(numbersConflict('It fell by 12%', 'The rate fell by 21% overall.')).toBe(true)
  })
  test('the same figure written differently does not', () => {
    expect(numbersConflict('trained on 1,200 images', 'We used 1200 images for training.')).toBe(false)
    expect(numbersConflict('accuracy of 90%', 'accuracy reaches 90 percent')).toBe(false)
    expect(numbersConflict('a gain of 0.40 points', 'a gain of 0.4 points')).toBe(false)
  })
  test('a rounded figure does not', () => {
    expect(numbersConflict('about 28 BLEU', 'reaching 28.4 BLEU')).toBe(false)
  })
  test('years, citation markers and names are not figures', () => {
    expect(numbersConflict('In 2017 this changed [12]', 'We ran 3 trials in 2015.')).toBe(false)
    expect(numbersConflict('COVID-19 spreads by air', 'We enrolled 40 patients.')).toBe(false)
  })
  test('a figure the passage never mentions is not a conflict', () => {
    expect(numbersConflict('improves by 4 points', 'Dropout helps.')).toBe(false)
  })
})

describe('passages', () => {
  const filler = 'The weather in the valley was mild and the river ran slowly past the old mill.'
  const source: Source = {
    access: 'full', url: '', sections: [
      ...Array.from({ length: 30 }, (_, i) => ({ heading: `Part ${i}`, text: `${filler} `.repeat(8) })),
      { heading: '4 Results', text: 'Dropout improves translation quality by 0.4 BLEU points on the test set.' },
    ],
  }
  test('finds the relevant passage in a long source', () => {
    expect(topPassages('Dropout improves BLEU by 4 points', source, 3)[0]).toMatchObject({ heading: '4 Results' })
  })
  test('passages stay short enough for the judge', () => {
    const long: Source = { access: 'full', url: '', sections: [{ heading: 'A', text: `${filler} `.repeat(200) }] }
    for (const x of topPassages('the river mill', long, 5)) expect(x.text.split(' ').length).toBeLessThanOrEqual(170)
  })
  test('an empty source gives none', () => {
    expect(topPassages('x', { access: 'none', url: '', sections: [] }, 3)).toEqual([])
  })
})

describe('decide', () => {
  test('clear support is supported', () => {
    expect(decide('a claim', [p(1, 'text')], [s(0.95, 0.03, 0.01, 0.01)], 'full')).toMatchObject({ verdict: 'supported', escalate: false, passage: { id: 1 } })
  })
  test('one supporting passage outweighs others that are silent', () => {
    const d = decide('a claim', [p(1, 'a'), p(2, 'b')], [s(0.02, 0.03, 0.02, 0.93), s(0.92, 0.05, 0.01, 0.02)], 'full')
    expect(d).toMatchObject({ verdict: 'supported', passage: { id: 2 } })
  })
  test('a wrong figure is never plainly supported', () => {
    const d = decide('improves BLEU by 4 points', [p(1, 'BLEU improves by 0.4 points')], [s(0.97, 0.01, 0.01, 0.01)], 'full')
    expect(d.verdict).not.toBe('supported')
    expect(d.escalate).toBe(true)
  })
  test('silence in the full text is "not in source"', () => {
    expect(decide('a claim', [p(1, 'a')], [s(0.01, 0.02, 0.02, 0.95)], 'full').verdict).toBe('not_in_source')
  })
  test('silence in an abstract is only "can\'t tell"', () => {
    expect(decide('a claim', [p(1, 'a')], [s(0.01, 0.02, 0.02, 0.95)], 'abstract').verdict).toBe('cant_tell')
  })
  test('low confidence is "can\'t tell" and asks for a second look', () => {
    expect(decide('a claim', [p(1, 'a')], [s(0.3, 0.28, 0.22, 0.2)], 'full')).toMatchObject({ verdict: 'cant_tell', escalate: true })
  })
  test('nothing to read is "can\'t tell", with no passage', () => {
    const d = decide('a claim', [], [], 'none')
    expect(d).toMatchObject({ verdict: 'cant_tell', escalate: false })
    expect(d.passage).toBeUndefined()
  })
})
