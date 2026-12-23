'use client'
import { useEffect } from 'react'

/**
 * All landing motion. The page is complete without it: with scripting off or reduced motion,
 * the source panel and the steps simply sit in the page one after another.
 */
export function LandingMotion() {
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let off = () => {}
    let gone = false
    ;(async () => {
      const [{ gsap }, { ScrollTrigger }, { default: Lenis }] = await Promise.all([import('gsap'), import('gsap/ScrollTrigger'), import('lenis')])
      await document.fonts.ready
      if (gone) return
      gsap.registerPlugin(ScrollTrigger)
      const root = document.documentElement
      root.classList.add('fx')
      const lenis = new Lenis({ lerp: 0.11, wheelMultiplier: 0.9, anchors: { offset: -72, duration: 1.6, easing: (t: number) => 0.5 - Math.cos(Math.PI * t) / 2 } })
      lenis.on('scroll', ScrollTrigger.update)
      const tick = (t: number) => lenis.raf(t * 1000)
      gsap.ticker.add(tick)
      gsap.ticker.lagSmoothing(0)

      const ctx = gsap.context(() => {
        dive(gsap)
        track(gsap)
        gsap.utils.toArray<HTMLElement>('.answer').forEach((row) => {
          const line = row.querySelector('path')
          if (!line) return
          const n = line.getTotalLength()
          gsap.fromTo(line, { strokeDasharray: n, strokeDashoffset: n }, { strokeDashoffset: 0, duration: 0.7, ease: 'power2.out', scrollTrigger: { trigger: row, start: 'top 82%' } })
        })
        gsap.utils.toArray<HTMLElement>('.bar i').forEach((bar) => {
          gsap.from(bar, { scaleX: 0, duration: 1, ease: 'power3.out', scrollTrigger: { trigger: bar, start: 'top 90%' } })
        })
      })
      ScrollTrigger.refresh()
      off = () => { ctx.revert(); gsap.ticker.remove(tick); lenis.destroy(); root.classList.remove('fx') }
    })()
    return () => { gone = true; off() }
  }, [])
  return null
}

type Gsap = typeof import('gsap').gsap

/** Through the bracket. It grows past the edges of the screen, and the source is on the other side. */
function dive(gsap: Gsap) {
  const hero = document.querySelector<HTMLElement>('.hero')
  const door = document.querySelector<SVGElement>('.door svg')
  if (!hero || !door) return
  const centre = () => { const r = door.getBoundingClientRect(); const h = hero.getBoundingClientRect(); return { x: h.width / 2 - (r.left - h.left + r.width / 2), y: h.height / 2 - (r.top - h.top + r.height / 2) } }
  // Big enough for the inside of the bracket to cover the far corner, whatever the screen shape.
  const cover = () => { const r = door.getBoundingClientRect(); return 1.15 * Math.max(innerWidth / (r.width * 0.5), innerHeight / (r.height * 0.8)) }
  const mark = hero.querySelector<SVGPathElement>('.source .mark path')
  const length = mark?.getTotalLength() ?? 0
  gsap.set('.source', { autoAlpha: 0 })
  const tl = gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: { trigger: hero, start: 'top top', end: '+=210%', pin: true, scrub: 0.6, invalidateOnRefresh: true } })
  tl.to('.hero-text, .door-claim', { xPercent: -8, autoAlpha: 0, duration: 0.14 }, 0)
    .to(door, { x: () => centre().x, y: () => centre().y, scale: cover, duration: 0.42, ease: 'power2.in' }, 0.06)
    .to('.door-digit', { autoAlpha: 0, duration: 0.08 }, 0.36)
    .to('.source', { autoAlpha: 1, duration: 0.05 }, 0.53)
    .from('.source-page', { yPercent: 14, duration: 0.17, ease: 'power2.out' }, 0.53)
    .fromTo('.source-swipe', { scaleX: 0 }, { scaleX: 1, duration: 0.12, ease: 'power1.inOut' }, 0.7)
    .from('.source-verdict', { autoAlpha: 0, y: 24, duration: 0.08 }, 0.8)
  if (mark) tl.fromTo(mark, { strokeDasharray: length, strokeDashoffset: length }, { strokeDashoffset: 0, duration: 0.08 }, 0.82)
  tl.to({}, { duration: 0.1 })
}

/** The five steps slide right to left while the section is held. */
function track(gsap: Gsap) {
  const wrap = document.querySelector<HTMLElement>('.steps')
  const rail = document.querySelector<HTMLElement>('.steps-rail')
  if (!wrap || !rail) return
  gsap.matchMedia().add('(min-width: 56rem)', () => {
    const far = () => Math.max(0, rail.scrollWidth - innerWidth)
    gsap.to(rail, { x: () => -far(), ease: 'none', scrollTrigger: { trigger: wrap, start: 'top top', end: () => `+=${far()}`, pin: true, scrub: 0.6, invalidateOnRefresh: true } })
  })
}
