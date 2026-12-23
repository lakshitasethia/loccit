import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'

export const fail = (status: number, error: string) => Response.json({ error }, { status })

export function same(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}

/** Given only to whoever made a check. A share link lets others read it, not delete it. */
export const ownerKey = (id: string) => createHmac('sha256', process.env.WORK_SECRET!).update(`owner:${id}`).digest('hex').slice(0, 40)

/**
 * Our own address. It comes from settings because the worker secret is sent there, and the
 * host named by a request can be chosen by whoever sent it.
 */
export function siteOrigin(req: Request): string {
  const set = process.env.NEXT_PUBLIC_SITE_URL
  if (set) return new URL(set).origin
  if (process.env.NODE_ENV === 'production') throw new Error('Missing setting NEXT_PUBLIC_SITE_URL')
  return new URL(req.url).origin
}

/** Hands unfinished work to a fresh function, because each one may only run for five minutes. */
export async function handOver(origin: string, id: string) {
  await fetch(`${origin}/api/work`, {
    method: 'POST', headers: { authorization: `Bearer ${process.env.WORK_SECRET}`, 'content-type': 'application/json' },
    body: JSON.stringify({ id }), signal: AbortSignal.timeout(5000),
  }).catch(() => { /* an open page will nudge it */ })
}
