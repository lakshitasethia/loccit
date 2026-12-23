import { fail, same } from '@/lib/api'
import { db } from '@/lib/server'

/** Runs daily. Deletes checks after 30 days, as the start page promises, and old usage counts. */
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET || !same(req.headers.get('authorization') ?? '', `Bearer ${process.env.CRON_SECRET}`)) return fail(401, 'Not allowed')
  const before = (days: number) => new Date(Date.now() - days * 864e5).toISOString()
  const a = await db().from('checks').delete().lt('created_at', before(30)).neq('kind', 'example')
  const b = await db().from('usage').delete().lt('day', before(7).slice(0, 10))
  return Response.json({ ok: !a.error && !b.error })
}
