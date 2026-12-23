import { parse as parseHtml, type HTMLElement, NodeType } from 'node-html-parser'
import type { Block, Claim, ParsedPaper, Reference } from './types'

// While parsing, a citation marker is carried inline as ⟦keys¦visible text⟧.
const MARK = /⟦([^¦⟧]*)¦([^⟧]*)⟧/g
const mark = (keys: string[], shown: string) => `⟦${keys.join('|')}¦${shown}⟧`
const squash = (s: string) => s.replace(/\s+/g, ' ').trim()
const visible = (s: string) => squash(s.replace(MARK, '$2').replace(/\s+([.,;:)])/g, '$1'))

/* ---------- sentences ---------- */

const ABBREVIATION =
  /(?:\b(?:et al|fig|figs|eq|eqs|sec|ref|refs|tab|vs|cf|no|vol|pp|resp|approx|dr|prof|mr|ms|st)|\b(?:i\.e|e\.g|w\.r\.t)|\b[A-Z])\.$/i

export function splitSentences(text: string): string[] {
  const out: string[] = []
  let start = 0
  const end = /[.!?]["'”)\]]*(?=\s+[A-Z0-9⟦"“(\\])/g
  for (let m = end.exec(text); m; m = end.exec(text)) {
    const stop = m.index + m[0].length
    if (ABBREVIATION.test(text.slice(start, m.index + 1))) continue
    out.push(text.slice(start, stop))
    start = stop
  }
  out.push(text.slice(start))
  // A marker placed after the full stop belongs to the sentence before it.
  const joined: string[] = []
  for (const s of out.map(squash).filter(Boolean)) {
    const lead = s.match(/^(⟦[^⟧]*⟧\s*)+/)
    if (lead && joined.length) {
      joined[joined.length - 1] += ' ' + lead[0].trim()
      const rest = s.slice(lead[0].length)
      if (rest) joined.push(rest)
    } else joined.push(s)
  }
  return joined
}

const VERB = /\b(?:is|are|was|were|be|been|has|have|had|can|cannot|could|may|might|will|would|do|does|did|shows?|showed|reduces?|reduced|improves?|improved|increases?|increased|decreases?|decreased|uses?|used|achieves?|achieved|outperforms?|outperformed|reports?|reported|finds?|found|proposes?|proposed|introduces?|introduced|provides?|requires?|suggests?|suggested|demonstrates?|demonstrated|leads?|led|causes?|enables?|allows?|speeds?|learns?|reach(?:es|ed)?|remains?|helps?|helped|predicts?|predicted|affects?|affected|depends?|performs?|performed|produces?|yields?|yielded|gives?|gave|makes?|made)\b/i
/** What follows a marker must open a new clause, or the text after it is still the same one. */
const NEW_CLAUSE = /^\s*(?:[,;:]|(?:and|while|whereas|but)\b)/i

/**
 * The clause a marker is attached to: from the previous marker up to this one. A piece that
 * cannot stand alone, such as a list item with no verb, is checked as the whole sentence.
 */
function focusFor(sentence: string): Record<string, string> {
  const marks = [...sentence.matchAll(MARK)]
  const focus: Record<string, string> = {}
  const whole = visible(sentence.replace(MARK, ' '))
  let from = 0
  let stood = true
  marks.forEach((m, i) => {
    const last = i === marks.length - 1
    let part = visible(sentence.slice(from, m.index).replace(MARK, ' '))
    if (last) part = visible(part + ' ' + sentence.slice(m.index! + m[0].length))
    part = part.replace(/^[\s,;:.–-]*(?:(?:and|while|whereas|but|or)\s+)?/i, '').replace(/[\s,;:([]+$/, '')
    const opens = i === 0 || (stood && NEW_CLAUSE.test(sentence.slice(from)))
    stood = marks.length > 1 && opens && part.split(' ').length >= 4 && VERB.test(part)
    const clause = stood ? part : whole
    for (const k of m[1].split('|')) focus[k] ??= clause
    from = m.index! + m[0].length
  })
  return focus
}

class Builder {
  claims: Claim[] = []
  blocks: Block[] = []
  constructor(private known: Set<string>) {}

  heading(text: string) {
    if (text) this.blocks.push({ kind: 'heading', text })
  }

  para(marked: string, section?: string) {
    const sentences = splitSentences(squash(marked)).map((s) => {
      const clean = s.replace(MARK, (all, keys: string, shown: string) => {
        const ok = keys.split('|').filter((k) => this.known.has(k))
        return ok.length ? mark(ok, shown) : shown
      })
      const refKeys = [...new Set([...clean.matchAll(MARK)].flatMap((m) => m[1].split('|')))]
      const text = visible(clean)
      if (!refKeys.length || text.split(' ').length < 3) return { text }
      const id = `c${this.claims.length + 1}`
      this.claims.push({ id, text, section, refKeys, focus: focusFor(clean) })
      return { text, claimId: id }
    })
    if (sentences.some((s) => s.text)) this.blocks.push({ kind: 'para', sentences })
  }
}

/* ---------- references ---------- */

const ARXIV = /(?:arxiv(?:\.org\/(?:abs|pdf|html)\/|\s*(?:preprint)?\s*(?:arxiv)?\s*:?\s*)|abs\/)(\d{4}\.\d{4,5})/i
const DOI = /\b(10\.\d{4,9}\/[^\s"<>{}]+?)(?=[.,;)]?(?:\s|$))/

function details(raw: string): Pick<Reference, 'year' | 'doi' | 'arxivId'> {
  const arxivId = raw.match(ARXIV)?.[1]
  const doi = raw.match(DOI)?.[1]
  const years = [...raw.replace(ARXIV, ' ').matchAll(/\b(19[5-9]\d|20[0-4]\d)\b/g)].map((m) => +m[1])
  return { ...(arxivId && { arxivId }), ...(doi && { doi }), ...(years.length && { year: years[years.length - 1] }) }
}

function names(raw: string): string[] {
  return raw
    .replace(/\(?\b(19|20)\d\d[a-z]?\b\)?.*$/, '')
    .split(/,\s*(?:and\s+)?|\s+(?:and|&)\s+|;/)
    .map((s) => s.replace(/\bet al\.?/, '').trim().replace(/\.$/, ''))
    .filter((s) => s.length > 1)
}

const clean = (s: string) => squash(s).replace(/^["“]|["”]$/g, '').replace(/[.,;]$/, '')

function parseBibtex(src: string): Reference[] {
  const refs: Reference[] = []
  for (const m of src.matchAll(/@(\w+)\s*\{\s*([^,\s]+)\s*,/g)) {
    if (/^(comment|string|preamble)$/i.test(m[1])) continue
    let depth = 1
    let i = m.index! + m[0].length
    const from = i
    for (; i < src.length && depth; i++) depth += src[i] === '{' ? 1 : src[i] === '}' ? -1 : 0
    const body = src.slice(from, i - 1)
    const f: Record<string, string> = {}
    for (const x of body.matchAll(/(\w+)\s*=\s*(?:\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}|"([^"]*)"|(\w+))/g))
      f[x[1].toLowerCase()] = squash((x[2] ?? x[3] ?? x[4]).replace(/[{}]/g, ''))
    const raw = squash([f.author, f.title, f.journal ?? f.booktitle, f.year, f.doi].filter(Boolean).join('. '))
    const arxivId = f.eprint?.match(/\d{4}\.\d{4,5}/)?.[0] ?? body.match(ARXIV)?.[1]
    refs.push({
      key: m[2], raw,
      ...(f.title && { title: f.title }),
      ...(f.author && { authors: f.author.split(/\s+and\s+/) }),
      ...(f.year && /\d{4}/.test(f.year) && { year: +f.year.match(/\d{4}/)![0] }),
      ...(f.doi && { doi: f.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//, '') }),
      ...(arxivId && { arxivId }),
    })
  }
  return refs
}

function parseReferenceList(src: string): Reference[] {
  const isNumbered = /^\s*(\[\d+\]|\d+[.)])\s/m.test(src)
  const items = isNumbered
    ? src.split(/\n(?=\s*(?:\[\d+\]|\d+[.)])\s)/)
    : src.split(/\n\s*\n/).length > 1 ? src.split(/\n\s*\n/) : src.split('\n')
  return items.map(squash).filter((s) => s.length > 8).map((item, i) => {
    const n = item.match(/^(?:\[(\d+)\]|(\d+)[.)])\s*/)
    const raw = n ? item.slice(n[0].length) : item
    const quoted = raw.match(/["“]([^"”]{8,})["”]/)?.[1]
    const apa = raw.match(/\((?:19|20)\d\d[a-z]?\)[.,:]?\s*(.+?)(?:[.?!](?:\s|$)|$)/)?.[1]
    // "Authors. Title. Venue": the first full stop after a word, not after an initial.
    const parts = raw.split(/(?<=[a-z0-9)]{2}|et al)\.\s+/)
    const title = quoted ?? apa ?? (parts.length > 1 ? parts[1] : undefined)
    return { key: n ? (n[1] ?? n[2]) : String(i + 1), raw, authors: names(raw), ...(title && { title: clean(title) }), ...details(raw) }
  })
}

/* ---------- pasted text ---------- */

function expand(list: string): string[] {
  return list.split(/[,;]/).flatMap((part) => {
    const r = part.trim().match(/^(\d+)\s*[-–—]\s*(\d+)$/)
    if (!r) return [part.trim()]
    const [a, b] = [+r[1], +r[2]]
    return b >= a && b - a < 60 ? Array.from({ length: b - a + 1 }, (_, i) => String(a + i)) : []
  })
}

function markPlain(text: string, refs: Reference[]): string {
  const surname = (a: string) => (a.includes(',') ? a.split(',')[0] : a.trim().split(' ').slice(-1)[0]).toLowerCase()
  const find = (name: string, year: string) =>
    refs.filter((r) => r.year === +year.slice(0, 4) &&
      (r.authors?.[0] ? surname(r.authors[0]) === name.toLowerCase() || r.raw.toLowerCase().startsWith(name.toLowerCase()) : false))
      .map((r) => r.key)

  return text
    .replace(/~?\\(?:cite|citep|citet|parencite|textcite|autocite)\*?(?:\[[^\]]*\])*\{([^}]+)\}/g, (_, k: string) => ' ' + mark(k.split(',').map((x) => x.trim()), `[${k}]`))
    .replace(/\[(\d+(?:\s*[-–—,;]\s*\d+)*)\]/g, (all, list: string) => mark(expand(list), all))
    .replace(/\(([^()]*\b(?:19|20)\d\d[a-z]?[^()]*)\)/g, (all, inner: string) => {
      const keys = inner.split(';').flatMap((p) => {
        const m = p.match(/([A-Z][\p{L}'’-]+)[^;]*?\b((?:19|20)\d\d)/u)
        return m ? find(m[1], m[2]) : []
      })
      return keys.length ? mark(keys, all) : all
    })
    .replace(/([A-Z][\p{L}'’-]+)((?:\s+et al\.?|\s+(?:and|&)\s+[A-Z][\p{L}'’-]+)?)\s*\(((?:19|20)\d\d)[a-z]?\)/gu, (all, name: string, rest: string, year: string) => {
      const keys = find(name, year)
      return keys.length ? `${name}${rest} ${mark(keys, `(${year})`)}` : all
    })
}

export function parsePlain(text: string, refs: string): ParsedPaper {
  const references = /@\w+\s*\{/.test(refs) ? parseBibtex(refs) : parseReferenceList(refs)
  const b = new Builder(new Set(references.map((r) => r.key)))
  for (const para of text.split(/\n\s*\n/)) if (para.trim()) b.para(markPlain(para, references))
  return { title: 'Pasted text', references, claims: b.claims, blocks: b.blocks }
}

/* ---------- arXiv HTML (LaTeXML) ---------- */

function inline(node: HTMLElement): string {
  let s = ''
  for (const c of node.childNodes) {
    if (c.nodeType === NodeType.TEXT_NODE) { s += c.text; continue }
    if (c.nodeType !== NodeType.ELEMENT_NODE) continue
    const e = c as HTMLElement
    const tag = e.tagName.toLowerCase()
    if (tag === 'cite') {
      const keys = e.querySelectorAll('a').map((a) => a.getAttribute('href')?.split('#')[1] ?? '').filter((h) => h.startsWith('bib.'))
      s += keys.length ? mark([...new Set(keys)], squash(e.text)) : e.text
    } else if (tag === 'math') s += plainMath(e.getAttribute('alttext') ?? '')
    else if (e.classList.contains('ltx_note') || e.classList.contains('ltx_ERROR') || tag === 'script') continue
    else s += inline(e)
  }
  return s
}

function plainMath(tex: string): string {
  return tex.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\{([^}]*)\}/g, '$1')
    .replace(/\\%/g, '%').replace(/\\times/g, '×').replace(/\\sim|\\approx/g, '~').replace(/\\pm/g, '±')
    .replace(/\\leq?/g, '≤').replace(/\\geq?/g, '≥').replace(/\\cdot/g, '·').replace(/[{}]/g, '').replace(/\\([a-zA-Z]+)/g, '$1')
}

export function parseArxivHtml(html: string): ParsedPaper {
  const root = parseHtml(html)
  const references: Reference[] = root.querySelectorAll('.ltx_bibitem').map((li) => {
    const parts = li.querySelectorAll('.ltx_bibblock').map((b) => clean(b.text)).filter(Boolean)
    const links = li.querySelectorAll('a').map((a) => a.getAttribute('href') ?? '').join(' ')
    const raw = parts.join('. ')
    const titled = parts.length > 1 ? parts[1] : parseReferenceList(raw)[0]?.title
    const title = titled?.replace(/,?\s*(?:19|20)\d\d[a-z]?$/, '')
    return { key: li.id, raw, authors: names(parts[0] ?? ''), ...(title && { title }), ...details(`${raw} ${links}`) }
  })

  const b = new Builder(new Set(references.map((r) => r.key)))
  let section: string | undefined
  const walk = (e: HTMLElement) => {
    const cls = e.classList
    if (cls.contains('ltx_bibliography') || cls.contains('ltx_figure') || cls.contains('ltx_table') || cls.contains('ltx_authors')) return
    const tag = e.tagName?.toLowerCase()
    if (/^h[2-6]$/.test(tag ?? '')) {
      section = squash(inline(e))
      b.heading(section)
      return
    }
    if (tag === 'p' && cls.contains('ltx_p')) return b.para(inline(e), section)
    for (const c of e.childNodes) if (c.nodeType === NodeType.ELEMENT_NODE) walk(c as HTMLElement)
  }
  const doc = root.querySelector('article') ?? root.querySelector('.ltx_document') ?? root
  walk(doc as HTMLElement)
  // Some papers set their name as a logo, which leaves a stray colon at the front.
  const titleIn = (sel: string) => squash(root.querySelector(sel)?.text ?? '').replace(/^[\s:;,.–—-]+/, '')
  const [heading, tab] = [titleIn('.ltx_title_document'), titleIn('title')]
  const title = (heading && tab.endsWith(heading) ? tab : heading) || 'Untitled paper'
  return { title, references, claims: b.claims, blocks: b.blocks }
}
