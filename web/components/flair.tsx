'use client'
import Link from 'next/link'
import type { ComponentProps, PointerEvent } from 'react'

/** Records where the pointer crossed the edge, so the fill grows from there and leaves the same way. */
function track(e: PointerEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect()
  e.currentTarget.style.setProperty('--x', `${e.clientX - r.left}px`)
  e.currentTarget.style.setProperty('--y', `${e.clientY - r.top}px`)
}
const cls = (kind: string, c?: string) => `btn btn-${kind}${c ? ` ${c}` : ''}`
type Kind = { kind?: 'solid' | 'line' }

export function FlairButton({ kind = 'solid', className, children, ...p }: ComponentProps<'button'> & Kind) {
  return <button {...p} className={cls(kind, className)} onPointerEnter={track} onPointerLeave={track}><span>{children}</span></button>
}
export function FlairLink({ kind = 'solid', className, children, ...p }: ComponentProps<typeof Link> & Kind) {
  return <Link {...p} className={cls(kind, className)} onPointerEnter={track} onPointerLeave={track}><span>{children}</span></Link>
}
