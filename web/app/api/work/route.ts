import { after } from 'next/server'
import { fail, handOver, same, siteOrigin } from '@/lib/api'
import { isId, work } from '@/lib/server'

export const maxDuration = 300

export async function POST(req: Request) {
  if (!same(req.headers.get('authorization') ?? '', `Bearer ${process.env.WORK_SECRET}`)) return fail(401, 'Not allowed')
  const { id } = await req.json().catch(() => ({}))
  if (typeof id !== 'string' || !isId(id)) return fail(400, 'Bad id')
  const origin = siteOrigin(req)
  after(async () => {
    const r = await work(id, 230)
    // Hand over again only if this turn achieved something, so a stuck check cannot loop forever.
    if (!r.finished && r.done) await handOver(origin, id)
  })
  return new Response(null, { status: 202 })
}
