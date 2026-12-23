import { after } from 'next/server'
import { z } from 'zod'
import { fail, handOver, ownerKey, siteOrigin } from '@/lib/api'
import { parseArxivHtml, parsePlain } from '@/lib/core/parse'
import { arxivPage } from '@/lib/core/resolve'
import { checksThisMonth, createCheck, http, LIMITS, spend, visitor, work } from '@/lib/server'

export const maxDuration = 300

const Body = z.union([
  z.object({ arxiv: z.string().trim().max(200) }),
  z.object({ text: z.string().trim().min(20).max(LIMITS.textChars), refs: z.string().trim().min(8).max(LIMITS.textChars) }),
])

async function read(body: z.infer<typeof Body>) {
  if ('text' in body) {
    const paper = parsePlain(body.text, body.refs)
    if (!paper.references.length) return { error: 'We could not read the reference list. Put one reference on each line, or paste BibTeX.' }
    if (!paper.claims.length) return { error: 'We found no citations that match your reference list. Markers can look like [3], (Lee, 2020) or \\cite{lee2020}.' }
    return { paper, kind: 'pasted' as const }
  }
  const id = body.arxiv.match(/(?:^|\/|arxiv:)\s*(\d{4}\.\d{4,5})(?:v\d+)?(?:\.pdf)?\/?(?:[?#].*)?$/i)?.[1]
  if (!id) return { error: 'That does not look like an arXiv link. It should look like arxiv.org/abs/1706.03762.' }
  for (const url of [`https://arxiv.org/html/${id}`, `https://ar5iv.labs.arxiv.org/html/${id}`]) {
    const page = await http(url).catch(() => null)
    if (page?.status !== 200) continue
    const paper = parseArxivHtml(page.text)
    if (!paper.claims.length) continue
    // arXiv's own record has the full title, even when the paper draws part of it as a logo.
    const record = await arxivPage(id, http).catch(() => null)
    return { paper: { ...paper, title: record?.title ?? paper.title }, kind: 'arxiv' as const, arxivId: id }
  }
  return { error: 'arXiv has no readable web version of this paper. Try pasting a section and its references instead.' }
}

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail(400, 'Paste an arXiv link, or some text with its references (up to 60,000 characters each).')
  const who = visitor(req)
  if (!(await spend(who, 'attempt', LIMITS.attemptsPerDay))) return fail(429, 'That is a lot of tries for one day. Please come back tomorrow.')
  const got = await read(parsed.data)
  if ('error' in got) return fail(422, got.error!)
  if ((await checksThisMonth()) >= LIMITS.checksPerMonth) return fail(429, 'Loccit has used up this month’s free computing time. You can still read earlier checks.')
  if (!(await spend(who, 'check', LIMITS.checksPerDay))) return fail(429, `That is ${LIMITS.checksPerDay} checks today, the free limit. It resets at midnight UTC.`)
  if (!(await spend('everyone', 'check', LIMITS.everyoneChecks))) return fail(429, 'Loccit has used up today’s free allowance for everyone. It resets at midnight UTC.')
  const id = await createCheck(got.paper, got)
  const origin = siteOrigin(req)
  after(async () => {
    const r = await work(id, 230)
    if (!r.finished) await handOver(origin, id)
  })
  return Response.json({ id, owner: ownerKey(id) }, { status: 201 })
}
