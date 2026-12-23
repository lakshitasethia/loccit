type Figure = { value: number; decimals: number; units: Set<string> }

const FIGURE = /(?<![\w.])(?<![A-Za-z]-)(\d[\d,]*(?:\.\d+)?)(\s*%|\s*[x×](?!\w))?(?!\w)/g
const NOT_A_UNIT = new Set('a an and the of in on for to by with from at as is are was were or than over more less per about overall we our its it this that these those which after before during when while'.split(' '))
const unit = (w: string) => (/^per\s?cent$/.test(w) ? '%' : w === 'times' ? 'x' : w.replace(/s$/, ''))

function figures(text: string): Figure[] {
  const t = text.replace(/\[[\d\s,;–-]+\]/g, ' ')
  return [...t.matchAll(FIGURE)].flatMap((m) => {
    const digits = m[1].replace(/,/g, '')
    const units = new Set<string>()
    if (m[2]) units.add(m[2].trim() === '%' ? '%' : 'x')
    else {
      // Units sit within two words: "0.4 points", "0.4 BLEU points".
      const next = t.slice(m.index! + m[0].length).match(/^[\s-]*([A-Za-z]+(?:\s+[A-Za-z]+)?)/)?.[1].toLowerCase().split(/\s+/) ?? []
      for (const w of next) {
        if (NOT_A_UNIT.has(w)) break
        units.add(unit(w))
      }
      if (/^(19|20)\d\d$/.test(digits)) return []
    }
    return [{ value: +digits, decimals: digits.split('.')[1]?.length ?? 0, units }]
  })
}

/** Equal once both are rounded to the coarser of the two, so 28 matches 28.4. */
function same(a: Figure, b: Figure): boolean {
  const d = 10 ** Math.min(a.decimals, b.decimals)
  return Math.round(a.value * d) === Math.round(b.value * d)
}

/** True when the passage gives a different figure for the same unit and never the claimed one. */
export function numbersConflict(claim: string, passage: string): boolean {
  const theirs = figures(passage)
  return figures(claim).some((c) =>
    !theirs.some((t) => same(c, t)) && theirs.some((t) => [...c.units].some((u) => t.units.has(u))))
}
