import { after } from 'next/server'
import { fail, handOver, ownerKey, same, siteOrigin } from '@/lib/api'
import { db, getProgress, isId, spend } from '@/lib/server'

type Ctx = { params: Promise<{ id: string }> }

export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params
  const citations = await getProgress(id)
  if (!citations?.length) return fail(404, 'No such check')
  // If the worker died, an open page restarts the work, at most a few times an hour per check.
  if (new URL(req.url).searchParams.has('nudge') && citations.some((c) => c.state !== 'done')) {
    const origin = siteOrigin(req)
    after(async () => { if (await spend(`${id}:${new Date().getUTCHours()}`, 'nudge', 12)) await handOver(origin, id) })
  }
  return Response.json({ citations }, { headers: { 'cache-control': 'no-store' } })
}

export async function DELETE(req: Request, { params }: Ctx) {
  const { id } = await params
  if (!isId(id) || !same(req.headers.get('x-owner') ?? '', ownerKey(id))) return fail(403, 'Only the person who made this check can delete it')
  const { error } = await db().from('checks').delete().eq('id', id)
  return error ? fail(500, 'Could not delete it. Try again.') : new Response(null, { status: 204 })
}
