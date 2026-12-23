'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { forget, past, type Past } from '@/lib/history'

export function HistoryList() {
  const [list, setList] = useState<Past[]>([])
  const [error, setError] = useState('')
  useEffect(() => setList(past()), [])
  if (!list.length) return null
  async function remove(p: Past) {
    setError('')
    const res = await fetch(`/api/checks/${p.id}`, { method: 'DELETE', headers: { 'x-owner': p.owner! } }).catch(() => null)
    if (!res?.ok) return setError('We could not delete that check. Try again.')
    forget(p.id); setList(past())
  }
  return (
    <section className="history" aria-labelledby="hist-h">
      <h2 id="hist-h">Your checks on this device</h2>
      <ul>
        {list.map((p) => (
          <li key={p.id}>
            <Link href={`/check/${p.id}`}>{p.title ?? 'Untitled check'}</Link>
            <time dateTime={new Date(p.at).toISOString()}>{new Date(p.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</time>
            {p.owner && <button type="button" className="text-btn" onClick={() => remove(p)} aria-label={`Delete ${p.title ?? 'this check'}`}>Delete</button>}
          </li>
        ))}
      </ul>
      <p className="form-msg" role="status">{error}</p>
    </section>
  )
}
