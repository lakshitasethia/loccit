'use client'
import { useRouter } from 'next/navigation'
import { useId, useState } from 'react'
import { remember } from '@/lib/history'
import { FlairButton } from './flair'

async function start(body: object): Promise<string> {
  const res = await fetch('/api/checks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .catch(() => { throw new Error('We could not reach the server. Check your connection and try again.') })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? 'Something went wrong on our side. Try again in a minute.')
  remember({ id: data.id, owner: data.owner, at: Date.now() })
  return data.id
}

export function ArxivForm() {
  const router = useRouter()
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const arxiv = String(new FormData(e.currentTarget).get('arxiv') ?? '').trim()
    if (!arxiv) return setError('Paste an arXiv link first.')
    setBusy(true); setError('')
    try { router.push(`/check/${await start({ arxiv })}`) } catch (x) { setError((x as Error).message); setBusy(false) }
  }
  return (
    <form className="arxiv" onSubmit={submit} noValidate>
      <label htmlFor={id}>arXiv link</label>
      <div className="arxiv-row">
        <input id={id} name="arxiv" type="text" inputMode="url" autoComplete="off" spellCheck={false} placeholder="arxiv.org/abs/1706.03762" aria-invalid={!!error} aria-describedby={`${id}-m`} disabled={busy} />
        <FlairButton type="submit" disabled={busy}>{busy ? 'Opening it' : 'Check it'}</FlairButton>
      </div>
      <p id={`${id}-m`} className="form-msg" role="status">{error || (busy ? 'Fetching the paper. This takes a few seconds.' : '')}</p>
    </form>
  )
}

export function PasteForm() {
  const router = useRouter()
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true); setError('')
    try { router.push(`/check/${await start({ text: f.get('text'), refs: f.get('refs') })}`) } catch (x) { setError((x as Error).message); setBusy(false) }
  }
  return (
    <form className="paste" onSubmit={submit}>
      <div><label htmlFor={`${id}-t`}>Your text, with its citation markers</label>
        <textarea id={`${id}-t`} name="text" rows={9} required minLength={20} maxLength={60000} placeholder="Dropout reduces overfitting in large networks [1]." disabled={busy} /></div>
      <div><label htmlFor={`${id}-r`}>Its references, one on each line, or BibTeX</label>
        <textarea id={`${id}-r`} name="refs" rows={7} required minLength={8} maxLength={60000} placeholder="[1] Srivastava, N. et al. (2014). Dropout: a simple way to prevent neural networks from overfitting." disabled={busy} /></div>
      <FlairButton type="submit" disabled={busy}>{busy ? 'Reading it' : 'Check this text'}</FlairButton>
      <p className="form-msg" role="status">{error}</p>
    </form>
  )
}
