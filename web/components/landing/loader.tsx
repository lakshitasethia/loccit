'use client'
import { useEffect, useRef, useState } from 'react'

const LINES = [
  'Earlier systems relied on recurrent layers to carry context', 'and were slow to train on long inputs, as others have noted.',
  'Several groups report gains from attention, though the size', 'of the improvement varies with the language pair and data.',
  'Transformers beat the previous best by over 4 BLEU [1].', 'Larger models continue this trend, at a greater cost, and',
  'it is widely agreed that evaluation has not kept pace with', 'the rate at which new results are published and repeated.',
]
const KEPT = 4

/** A page of claims is crossed out until one is left. Shown once per visit and skipped by any key, tap or scroll. */
export function Loader() {
  const [show, setShow] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let seen = true
    try { seen = !!sessionStorage.getItem('seen'); sessionStorage.setItem('seen', '1') } catch { /* private mode: skip it */ }
    if (!seen && !location.hash && !matchMedia('(prefers-reduced-motion: reduce)').matches) setShow(true)
  }, [])
  useEffect(() => {
    const el = ref.current
    if (!show || !el) return
    let kill = () => {}
    let gone = false
    const done = () => { gone = true; kill(); setShow(false) }
    const events = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const
    events.forEach((e) => addEventListener(e, done, { passive: true, once: true }))
    const limit = setTimeout(done, 5000)
    import('gsap').then(({ gsap }) => {
      if (gone) return
      const lines = [...el.querySelectorAll('p')]
      const rest = lines.filter((_, i) => i !== KEPT)
      const tl = gsap.timeline({ onComplete: done })
        .fromTo(rest.map((l) => l.querySelector('s')), { scaleX: 0 }, { scaleX: 1, duration: 0.28, ease: 'power2.inOut', stagger: 0.11 }, 0.35)
        .to(rest, { autoAlpha: 0, duration: 0.3 }, '+=0.1')
        .fromTo(lines[KEPT].querySelector('s'), { scaleX: 0 }, { scaleX: 1, duration: 0.4, ease: 'power2.inOut' }, '-=0.1')
        .to(el, { yPercent: -100, duration: 0.7, ease: 'power3.inOut' }, '+=0.35')
      kill = () => tl.kill()
    })
    return () => { gone = true; kill(); clearTimeout(limit); events.forEach((e) => removeEventListener(e, done)) }
  }, [show])
  if (!show) return null
  return <div ref={ref} className="loader" aria-hidden="true"><div>{LINES.map((l, i) => <p key={i} className={i === KEPT ? 'kept' : undefined}><s />{l}</p>)}</div></div>
}
