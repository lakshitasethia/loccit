'use client'
import Link from 'next/link'
import { useEffect, useRef } from 'react'

export function ThemeToggle() {
  const flip = () => {
    const root = document.documentElement
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
    root.dataset.theme = dark ? 'light' : 'dark'
    try { localStorage.setItem('theme', root.dataset.theme) } catch { /* private mode */ }
  }
  return (
    <button type="button" className="icon-btn" onClick={flip} aria-label="Switch between light and dark">
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M10 3a7 7 0 0 1 0 14Z" fill="currentColor" /></svg>
    </button>
  )
}

export function Nav({ children }: { children?: React.ReactNode }) {
  return (
    <header className="nav">
      <Link href="/" className="wordmark" aria-label="Loccit home">Loccit</Link>
      <nav aria-label="Main">
        {children}
        <ThemeToggle />
      </nav>
    </header>
  )
}

const LETTERS = 'abcdefghijklmnopqrstuvwxyz'
/** Footer links ripple once and briefly scramble. Kept short on purpose. */
function WaveLink({ href, text }: { href: string; text: string }) {
  const ref = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const spans = [...el.querySelectorAll<HTMLElement>('i')]
    let busy = false
    const run = async () => {
      if (busy) return
      busy = true
      const { gsap } = await import('gsap')
      gsap.timeline({ onComplete: () => { busy = false } })
        .to(spans, { y: -5, duration: 0.18, ease: 'sine.out', stagger: 0.02 })
        .to(spans, { y: 0, duration: 0.26, ease: 'sine.in', stagger: 0.02 }, 0.14)
      spans.forEach((s, i) => {
        const real = text[i]
        if (!/[a-z]/i.test(real)) return
        gsap.delayedCall(i * 0.02, () => { s.textContent = LETTERS[(i * 7) % 26] })
        gsap.delayedCall(i * 0.02 + 0.12, () => { s.textContent = real === ' ' ? '\u00a0' : real })
      })
    }
    el.addEventListener('pointerenter', run)
    return () => el.removeEventListener('pointerenter', run)
  }, [text])
  const ext = href.startsWith('http')
  return (
    <a ref={ref} href={href} className="wave" aria-label={text} {...(ext && { target: '_blank', rel: 'noreferrer' })}>
      {[...text].map((c, i) => <i key={i} aria-hidden="true">{c === ' ' ? '\u00a0' : c}</i>)}
    </a>
  )
}

export function Footer() {
  return (
    <footer className="footer">
      <p>Loccit is short for <em>loco citato</em>, “in the place cited”. It is a free student project and it makes mistakes, so open the source before you act on a verdict.</p>
      <ul>
        <li><WaveLink href="/check/new" text="Check a paper" /></li>
        <li><WaveLink href="/#results" text="Test results" /></li>
        <li><WaveLink href="/#mcp" text="Use it from Claude" /></li>
        <li><WaveLink href="https://github.com/lakshitasethia/loccit" text="Source code" /></li>
      </ul>
    </footer>
  )
}
