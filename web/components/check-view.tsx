'use client'
import { createClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Verdict } from '@/lib/core/types'
import { spotlight } from '@/lib/evidence'
import { past, remember } from '@/lib/history'
import type { CheckView as Check } from '@/lib/server'
import { ORDER, VERDICTS } from '@/lib/verdicts'
import { FlairButton } from './flair'
import { Mark } from './mark'

type Citation = Check['citations'][number]
const RANK = new Map(ORDER.map((v, i) => [v, i]))

/** Follows a running check: a broadcast says "changed", and polling covers for a lost connection. */
function useProgress(check: Check) {
  const [citations, setCitations] = useState(check.citations)
  const [offline, setOffline] = useState(false)
  const done = citations.filter((c) => c.state === 'done').length
  const finished = done === citations.length
  const lastMove = useRef(0)
  useEffect(() => { lastMove.current = Date.now() }, [done])

  useEffect(() => {
    if (finished) return
    let stop = false
    let waiting = false
    const pull = async () => {
      if (waiting || stop) return
      waiting = true
      const stalled = Date.now() - lastMove.current > 40_000
      if (stalled) lastMove.current = Date.now()
      try {
        const res = await fetch(`/api/checks/${check.id}${stalled ? '?nudge' : ''}`)
        if (!res.ok) throw new Error()
        const data = await res.json()
        if (!stop) { setCitations(data.citations); setOffline(false) }
      } catch { if (!stop) setOffline(true) } finally { waiting = false }
    }
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_KEY!, { auth: { persistSession: false } })
    let soon: ReturnType<typeof setTimeout> | undefined
    const channel = sb.channel(`check:${check.id}`).on('broadcast', { event: 'changed' }, () => { clearTimeout(soon); soon = setTimeout(pull, 250) }).subscribe()
    const timer = setInterval(pull, 5000)
    return () => { stop = true; clearInterval(timer); clearTimeout(soon); sb.removeChannel(channel) }
  }, [check.id, finished])
  return { citations, done, finished, offline }
}

/** The verdict that most needs attention stands for the whole sentence. */
const worst = (cs: Citation[]): Verdict | null => {
  const v = cs.map((c) => c.verdict).filter((x): x is Verdict => !!x)
  return cs.some((c) => c.state !== 'done') || !v.length ? null : v.reduce((a, b) => (RANK.get(b)! < RANK.get(a)! ? b : a))
}

/** The answer being filtered for comes first, then whatever most needs attention. */
const urgency = (c: Citation, only: Verdict | null) => (c.verdict && c.verdict === only ? -1 : c.verdict ? RANK.get(c.verdict)! : 99)

export function CheckView({ check }: { check: Check }) {
  const { citations, done, finished, offline } = useProgress(check)
  const byClaim = useMemo(() => {
    const m = new Map<string, Citation[]>()
    for (const c of citations) m.set(c.claimId, [...(m.get(c.claimId) ?? []), c])
    return m
  }, [citations])
  const [open, setOpen] = useState<string | null>(null)
  const [only, setOnly] = useState<Verdict | null>(null)
  const panel = useRef<HTMLElement>(null)
  const counts = useMemo(() => ORDER.map((v) => [v, citations.filter((c) => c.verdict === v).length] as const).filter(([, n]) => n), [citations])
  const inFilter = useCallback((id: string) => !only || !!byClaim.get(id)?.some((c) => c.verdict === only), [only, byClaim])
  const ids = useMemo(() => [...byClaim.keys()].filter(inFilter), [byClaim, inFilter])

  useEffect(() => {
    const mine = past().find((p) => p.id === check.id)
    remember({ id: check.id, at: mine?.at ?? Date.now(), title: check.title, owner: mine?.owner })
    const h = location.hash.slice(1)
    if (byClaim.has(h)) setOpen(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [check.id])

  const choose = useCallback((id: string | null, scroll = false) => {
    setOpen(id)
    history.replaceState(null, '', id ? `#${id}` : location.pathname)
    if (id && scroll) document.getElementById(id)?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    panel.current?.scrollTo(0, 0)
  }, [])
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const from = open
      choose(null)
      document.getElementById(from)?.focus({ preventScroll: true })
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [open, choose])
  const step = (d: 1 | -1) => {
    if (!ids.length) return
    const at = open ? ids.indexOf(open) : -1
    choose(ids[at < 0 ? (d > 0 ? 0 : ids.length - 1) : (at + d + ids.length) % ids.length], true)
  }

  return (
    <main id="main" className="check">
      <header className="check-head">
        <h1>{check.title}</h1>
        <div className="progress" role="status">
          {finished ? <p>All {citations.length} citations checked.{check.truncated && ' This paper has more, but only the first 80 are checked.'}</p>
            : <p>Checked {done} of {citations.length}. {offline ? 'We lost the connection and are trying again.' : 'You can start reading now.'}</p>}
          <progress max={citations.length} value={done} aria-label="Citations checked" />
        </div>
        {counts.length > 0 && (
          <div className="filters" role="group" aria-label="Show only">
            {counts.map(([v, n]) => (
              <button key={v} type="button" className="filter" aria-pressed={only === v} onClick={() => setOnly(only === v ? null : v)}>
                <Mark verdict={v} size={18} />{VERDICTS[v].label} <b>{n}</b>
              </button>
            ))}
          </div>
        )}
        <Tools check={check} citations={citations} step={step} />
      </header>

      <div className="desk">
        <article className={`paper${only ? ' filtered' : ''}`} aria-label="The paper">
          {check.blocks.map((b, i) => b.kind === 'heading' ? <h2 key={i}>{b.text}</h2> : (
            <p key={i}>
              {b.sentences.map((s, j) => {
                const cs = s.claimId && byClaim.get(s.claimId)
                if (!cs) return <span key={j}>{s.text} </span>
                const v = worst(cs)
                return (
                  <span key={j}>
                    <a id={s.claimId} href={`#${s.claimId}`} className={`claim ${v ? `c-${v}` : 'c-open'}${only && !inFilter(s.claimId!) ? ' dim' : ''}`} aria-current={open === s.claimId || undefined}
                      onClick={(e) => { e.preventDefault(); choose(s.claimId!) }}>
                      {s.text}{v && <><Mark verdict={v} size={16} /><span className="sr"> ({VERDICTS[v].label})</span></>}
                    </a>{' '}
                  </span>
                )
              })}
            </p>
          ))}
        </article>
        <aside ref={panel} className={`evidence${open ? ' is-open' : ''}`} aria-label="What the source says" aria-live="polite" data-lenis-prevent>
          {open && byClaim.get(open) ? (
            <>
              <button type="button" className="text-btn close" onClick={() => choose(null)}>Close</button>
              {[...byClaim.get(open)!].sort((a, b) => urgency(a, only) - urgency(b, only)).map((c) => <Evidence key={c.id} c={c} check={check} />)}
            </>
          ) : (
            <div className="evidence-empty">
              <h2>Pick a marked sentence</h2>
              <p>The line from its source will show up here.</p>
              <dl>{ORDER.map((v) => <div key={v}><dt><Mark verdict={v} size={18} />{VERDICTS[v].label}</dt><dd>{VERDICTS[v].meaning}</dd></div>)}</dl>
            </div>
          )}
        </aside>
      </div>
    </main>
  )
}

const DECIDED = { model: 'Decided by our trained model', agent: 'Decided by the AI agent after a second look', rule: 'Set by a rule, not a judgement' } as const

function Evidence({ c, check }: { c: Citation; check: Check }) {
  const ref = check.refs.find((r) => r.key === c.refKey)
  if (c.state !== 'done' || !c.verdict)
    return <section className="proof"><h2 className="proof-verdict waiting">Still reading this one</h2><p className="proof-source">{ref?.title ?? ref?.raw}</p></section>
  const parts = c.passage && spotlight(c.passage, c.focus)
  return (
    <section className="proof">
      <h2 className={`proof-verdict v-${c.verdict}`}><Mark verdict={c.verdict} size={26} />{VERDICTS[c.verdict].label}</h2>
      <p>{c.reason}</p>
      <h3>What was checked</h3>
      <p className="quoted">{c.focus}</p>
      {parts && (
        <>
          <h3>{c.verdict === 'not_in_source' || c.verdict === 'cant_tell' ? 'Closest passage' : 'What the source says'}{c.passage!.heading && `, in “${c.passage!.heading}”`}</h3>
          <blockquote className="quoted">{parts[0]} <mark>{parts[1]}</mark> {parts[2]}</blockquote>
        </>
      )}
      <h3>Source</h3>
      <p className="proof-source">
        {c.source ? <a href={c.source.url} target="_blank" rel="noreferrer">{c.source.title}</a> : ref?.raw}
        {c.source && <>{c.source.year ? `, ${c.source.year}` : ''}. {{ full: 'We read the full text.', abstract: 'Only the abstract was open to us.', none: 'No open copy was found.' }[c.source.access]}</>}
      </p>
      <p className="fine">{c.decidedBy && DECIDED[c.decidedBy as keyof typeof DECIDED]}{c.decidedBy === 'model' && c.confidence ? `, ${Math.round(c.confidence * 100)}% sure` : ''}.</p>
      <Disagree check={check.id} citation={c.id} />
    </section>
  )
}

function Disagree({ check, citation }: { check: string; citation: number }) {
  const [state, setState] = useState<'idle' | 'open' | 'sending' | 'sent' | 'failed'>('idle')
  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setState('sending')
    const res = await fetch('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ check, citation, expected: f.get('expected') || undefined, note: f.get('note') || undefined }) }).catch(() => null)
    setState(res?.ok ? 'sent' : 'failed')
  }
  if (state === 'sent') return <p role="status" className="fine">Thank you. We use this to measure our mistakes, not to train on your text.</p>
  if (state === 'idle') return <button type="button" className="text-btn" onClick={() => setState('open')}>This verdict is wrong</button>
  return (
    <form className="disagree" onSubmit={send}>
      <label>It should be<select name="expected" defaultValue=""><option value="">Not sure</option>{ORDER.map((v) => <option key={v} value={v}>{VERDICTS[v].label}</option>)}</select></label>
      <label>Why, if you like<textarea name="note" rows={2} maxLength={1000} /></label>
      <FlairButton kind="line" type="submit" disabled={state === 'sending'}>Send</FlairButton>
      {state === 'failed' && <p role="status">That did not send. Try again.</p>}
    </form>
  )
}

function Tools({ check, citations, step }: { check: Check; citations: Citation[]; step: (d: 1 | -1) => void }) {
  const [copied, setCopied] = useState('')
  async function copy() {
    try { await navigator.clipboard.writeText(location.origin + location.pathname); setCopied('Link copied. Anyone with it can read this check.') } catch { setCopied('Copy the address from your browser instead.') }
  }
  function save() {
    const line = (s?: string | null) => (s ?? '').replace(/\s+/g, ' ').trim()
    const rows = citations.filter((c) => c.verdict).sort((a, b) => RANK.get(a.verdict!)! - RANK.get(b.verdict!)!)
    const md = [`# Citation check: ${check.title}`, '', `${citations.length} citations. Made with Loccit, which makes mistakes. Open the source before acting on a verdict.`, '',
      ...rows.flatMap((c) => [`## ${VERDICTS[c.verdict!].label}`, '', `Claim: ${line(c.focus)}`, '', `Source: ${line(c.source?.title ?? check.refs.find((r) => r.key === c.refKey)?.raw)} ${c.source?.url ?? ''}`, '', `Why: ${line(c.reason)}`, '', ...(c.passage ? [`> ${line(spotlight(c.passage, c.focus)[1])}`, ''] : [])])].join('\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }))
    a.download = 'loccit-report.md'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return (
    <div className="tools">
      <FlairButton kind="line" type="button" onClick={() => step(-1)}>Previous</FlairButton>
      <FlairButton kind="line" type="button" onClick={() => step(1)}>Next</FlairButton>
      <FlairButton kind="line" type="button" onClick={copy}>Copy link</FlairButton>
      <FlairButton kind="line" type="button" onClick={save}>Save report</FlairButton>
      <span role="status" className="fine">{copied}</span>
    </div>
  )
}
