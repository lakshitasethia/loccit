import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'

export const fail = (status: number, error: string) => Response.json({ error }, { status })

export function same(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}

/** Given only to whoever made a check. A share link lets others read it, not delete it. */
export const ownerKey = (id: string) => createHmac('sha256', process.env.WORK_SECRET!).update(`owner:${id}`).digest('hex').slice(0, 40)

/** Hands unfinished work to a fresh function, because each one may only run for five minutes. */
export async function handOver(origin: string, id: string) {
  await fetch(`${origin}/api/work`, {
    method: 'POST', headers: { authorization: `Bearer ${process.env.WORK_SECRET}`, 'content-type': 'application/json' },
    body: JSON.stringify({ id }), signal: AbortSignal.timeout(5000),
  }).catch(() => { /* an open page will nudge it */ })
}
