import 'server-only'
import { createHmac } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { rewriteClaims } from './claims'
import { safeHttp, fetchSource } from './core/fetch-source'
import { enrich, resolveReference } from './core/resolve'
import type { Block, JudgeScores, ParsedPaper, Reference, Resolved, Source } from './core/types'
import { freeLlm } from './llm'
import { runCheck, type Deps, type Outcome, type Store } from './pipeline'

const env = (k: string) => {
  const v = process.env[k]
  if (!v) throw new Error(`Missing setting ${k}`)
  return v
}

let client: ReturnType<typeof createClient<any>> | undefined
export const db = () => (client ??= createClient<any>(env('NEXT_PUBLIC_SUPABASE_URL'), env('SUPABASE_SECRET_KEY'), { auth: { persistSession: false } }))
const ok = <T>(r: { data: T; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

export const http = safeHttp()

/* ---------- limits ---------- */

// The free plan gives 4 hours of computing a month, and stops the site for up to 30 days when it runs out.
// The judge needs about 2.7 seconds for a citation, so a typical paper costs under 3 minutes. 60 papers and
// 50 tool calls a day come to about 3.8 hours.

export const LIMITS = { checksPerDay: 6, attemptsPerDay: 30, everyoneChecks: 12, checksPerMonth: 60, citationsPerCheck: 80, llmPerDay: 45, llmPerCheck: 8, llmKeptForDoubt: 3, textChars: 60_000, mcpPerDay: 20, everyoneMcp: 50 }

/** A daily hash, so usage can be limited without keeping anyone's address. */
export function visitor(req: Request): string {
  const ip = req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'local'
  return createHmac('sha256', env('VISITOR_SALT')).update(`${new Date().toISOString().slice(0, 10)}:${ip}`).digest('hex').slice(0, 24)
}
export const spend = async (who: string, kind: string, limit: number): Promise<boolean> =>
  ok(await db().rpc('spend', { p_who: who, p_kind: kind, p_limit: limit })) as boolean

export async function checksThisMonth(): Promise<number> {
  const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10)
  const days = ok(await db().from('usage').select('count').eq('who', 'everyone').eq('kind', 'check').gte('day', since)) as { count: number }[]
  return days.reduce((n, d) => n + d.count, 0)
}

/* ---------- papers, read once and shared ---------- */

const words = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const paperKey = (r: Reference) =>
  r.arxivId ? `arxiv:${r.arxivId}` : r.doi ? `doi:${r.doi.toLowerCase()}` : `title:${words(r.title ?? r.raw).slice(0, 220)}:${r.year ?? ''}`
const NOT_FOUND_DAYS = 3

const inFlight = new Map<string, ReturnType<Deps['paper']>>()
export function readPaper(ref: Reference): ReturnType<Deps['paper']> {
  const key = paperKey(ref)
  const running = inFlight.get(key)
  if (running) return running
  const work = (async () => {
    const row = ok(await db().from('papers').select('*').eq('key', key).maybeSingle()) as any
    if (row?.found) return { found: row.resolved as Resolved, source: { access: row.access, url: row.url, sections: row.sections } as Source }
    if (row && Date.now() - Date.parse(row.fetched_at) < NOT_FOUND_DAYS * 864e5) return { found: null, source: null }
    const hit = await resolveReference(ref, http)
    const found = hit && (await enrich(hit, http))
    const source = found && (await fetchSource(found, http))
    ok(await db().from('papers').upsert({ key, found: !!found, resolved: found, access: source?.access ?? null, url: source?.url ?? null, sections: source?.sections ?? [], fetched_at: new Date().toISOString() }, { onConflict: 'key' }))
    return { found, source }
  })().finally(() => inFlight.delete(key))
  inFlight.set(key, work)
  return work
}

/* ---------- judge and LLM ---------- */

export async function askJudge(pairs: { claim: string; passage: string }[]): Promise<JudgeScores[]> {
  const res = await fetch(env('JUDGE_URL'), {
    method: 'POST', signal: AbortSignal.timeout(55_000),
    headers: { authorization: `Bearer ${env('JUDGE_SECRET')}`, 'content-type': 'application/json' },
    body: JSON.stringify({ pairs }),
  })
  if (!res.ok) throw new Error(`Judge unavailable (${res.status})`)
  return (await res.json()).scores
}

const MODELS = ['nvidia/nemotron-3-ultra-550b-a55b:free', 'nvidia/nemotron-3.5-lightning:free', 'particle-ai/particle-1:free', 'recursive/flint-v1.1:free']
export const llm = () => (process.env.OPENROUTER_API_KEY ? freeLlm(process.env.OPENROUTER_API_KEY, MODELS) : null)

export const depsFor = (refs: Reference[], scope: string): Deps => ({
  reference: (k) => refs.find((r) => r.key === k),
  paper: readPaper,
  judge: askJudge,
  llm: llm(),
  spendLlm: async (urgent) => (await spend(scope, 'llm', LIMITS.llmPerCheck - (urgent ? 0 : LIMITS.llmKeptForDoubt))) && (await spend('everyone', 'llm', LIMITS.llmPerDay)),
})

/* ---------- checks ---------- */

export async function createCheck(p: ParsedPaper, o: { kind: 'arxiv' | 'pasted'; arxivId?: string }): Promise<string> {
  const pairs = p.claims.flatMap((c) => c.refKeys.map((k) => ({ claim_id: c.id, ref_key: k, claim: c.text, focus: c.focus[k] ?? c.text })))
  const used = pairs.slice(0, LIMITS.citationsPerCheck)
  const row = ok(await db().from('checks').insert({
    title: p.title.slice(0, 300), kind: o.kind, arxiv_id: o.arxivId ?? null,
    blocks: p.blocks, refs: p.references, total: used.length, truncated: pairs.length > used.length,
  }).select('id').single()) as { id: string }
  ok(await db().from('citations').insert(used.map((x, i) => ({ ...x, check_id: row.id, position: i }))))
  return row.id
}

export type CheckView = {
  id: string; title: string; kind: string; arxivId: string | null; blocks: Block[]; total: number; truncated: boolean; createdAt: string
  refs: Pick<Reference, 'key' | 'raw' | 'title' | 'year'>[]
  citations: { id: number; claimId: string; refKey: string; claim: string; focus: string; state: string; verdict: Outcome['verdict'] | null; confidence: number | null; reason: string | null; passage: Outcome['passage'] | null; decidedBy: string | null; source: Outcome['source'] | null }[]
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isId = (s: string) => UUID.test(s)

async function citationsOf(id: string): Promise<CheckView['citations']> {
  const rows = ok(await db().from('citations').select('*').eq('check_id', id).order('position')) as any[]
  return rows.map((c) => ({ id: c.id, claimId: c.claim_id, refKey: c.ref_key, claim: c.claim, focus: c.focus, state: c.state, verdict: c.verdict, confidence: c.confidence, reason: c.reason, passage: c.passage, decidedBy: c.decided_by, source: c.source }))
}
export async function getCheck(id: string): Promise<CheckView | null> {
  if (!isId(id)) return null
  const c = ok(await db().from('checks').select('*').eq('id', id).maybeSingle()) as any
  if (!c) return null
  return {
    id: c.id, title: c.title, kind: c.kind, arxivId: c.arxiv_id, blocks: c.blocks, total: c.total, truncated: c.truncated, createdAt: c.created_at,
    refs: c.refs.map((r: Reference) => ({ key: r.key, raw: r.raw, title: r.title, year: r.year })), citations: await citationsOf(id),
  }
}
export const getProgress = async (id: string) => (isId(id) ? citationsOf(id) : null)

const storeFor = (id: string): Store => ({
  take: async (n) => (ok(await db().rpc('take_jobs', { p_check: id, p_n: n })) as any[]) ?? [],
  save: async (cid, o) => {
    ok(await db().from('citations').update({ state: 'done', verdict: o.verdict, confidence: o.confidence, reason: o.reason, passage: o.passage ?? null, decided_by: o.decidedBy, source: o.source ?? null, finished_at: new Date().toISOString() }).eq('id', cid).eq('state', 'working'))
    await announce(id)
  },
  retry: async (cid) => void ok(await db().from('citations').update({ state: 'queued', locked_at: null }).eq('id', cid)),
})

/** Tells open pages that something changed. They then ask the server, so nothing private is broadcast. */
async function announce(id: string) {
  await fetch(`${env('NEXT_PUBLIC_SUPABASE_URL')}/realtime/v1/api/broadcast`, {
    method: 'POST', headers: { apikey: env('SUPABASE_SECRET_KEY'), 'content-type': 'application/json' }, signal: AbortSignal.timeout(3000),
    body: JSON.stringify({ messages: [{ topic: `check:${id}`, event: 'changed', payload: {} }] }),
  }).catch(() => { /* pages also poll */ })
}

/** Before any judging, one LLM request turns clipped clauses into standalone claims. Optional. */
async function prepare(id: string, refs: Reference[], d: Deps) {
  if (!d.llm || !(await spend(id, 'rewrite', 1))) return
  const rows = ok(await db().from('citations').select('id, claim, focus, ref_key').eq('check_id', id).eq('state', 'queued').order('position').limit(40)) as any[]
  if (!rows.length || !(await spend('everyone', 'llm', LIMITS.llmPerDay))) return
  const better = await rewriteClaims(rows.map((r) => ({ id: r.id, sentence: r.claim, focus: r.focus, source: refs.find((x) => x.key === r.ref_key)?.title ?? '' })), d.llm)
  await Promise.all([...better].map(([cid, focus]) => db().from('citations').update({ focus }).eq('id', cid).eq('state', 'queued')))
}

export async function work(id: string, seconds: number): Promise<{ finished: boolean; done: number }> {
  const c = ok(await db().from('checks').select('refs').eq('id', id).maybeSingle()) as { refs: Reference[] } | null
  if (!c) return { finished: true, done: 0 }
  const untilMs = Date.now() + seconds * 1000
  const d = depsFor(c.refs, id)
  await prepare(id, c.refs, d)
  return runCheck(storeFor(id), d, { lanes: 4, untilMs })
}
