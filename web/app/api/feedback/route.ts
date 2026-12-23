import { z } from 'zod'
import { fail } from '@/lib/api'
import { db, isId, spend, visitor } from '@/lib/server'

const Body = z.object({
  check: z.string().refine(isId), citation: z.number().int().positive(),
  expected: z.enum(['supported', 'partly', 'contradicted', 'not_in_source', 'cant_tell', 'not_found']).optional(), note: z.string().trim().max(1000).optional(),
})

export async function POST(req: Request) {
  const b = Body.safeParse(await req.json().catch(() => null))
  if (!b.success) return fail(400, 'That could not be read')
  if (!(await spend(visitor(req), 'feedback', 40))) return fail(429, 'Thank you. That is the limit for today.')
  const { data } = await db().from('citations').select('id').eq('id', b.data.citation).eq('check_id', b.data.check).maybeSingle()
  if (!data) return fail(404, 'No such citation')
  const { error } = await db().from('feedback').insert({ citation_id: b.data.citation, expected: b.data.expected ?? null, note: b.data.note || null })
  return error ? fail(500, 'Could not save it. Try again.') : new Response(null, { status: 204 })
}
