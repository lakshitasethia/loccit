import { beforeEach, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const used: string[] = []
let refuse = ''
let month = 0
const http = vi.fn(async (url: string) => ({ status: 404, url, text: '' }))
vi.mock('@/lib/server', () => ({
  LIMITS: { checksPerDay: 6, attemptsPerDay: 30, everyoneChecks: 12, checksPerMonth: 60, textChars: 60_000 },
  visitor: () => 'me', http, work: vi.fn(), createCheck: vi.fn(async () => 'id'), checksThisMonth: async () => month,
  spend: async (who: string, kind: string) => { used.push(`${who}:${kind}`); return `${who}:${kind}` !== refuse },
}))
vi.mock('next/server', () => ({ after: () => {} }))

beforeEach(() => { used.length = 0; refuse = ''; month = 0; http.mockClear() })
vi.stubEnv('WORK_SECRET', 'test')
const post = (body: unknown) => new Request('https://evil.example/api/checks', { method: 'POST', body: JSON.stringify(body) })

test('the worker secret only ever goes to our own address, not one named by the request', async () => {
  const { siteOrigin } = await import('../lib/api')
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://loccit.example')
  expect(siteOrigin(new Request('https://evil.example/api/work'))).toBe('https://loccit.example')
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', '')
  vi.stubEnv('NODE_ENV', 'production')
  expect(() => siteOrigin(new Request('https://evil.example/api/work'))).toThrow()
  vi.unstubAllEnvs()
  vi.stubEnv('WORK_SECRET', 'test')
})
test('past the attempt limit nothing is fetched', async () => {
  refuse = 'me:attempt'
  const { POST } = await import('../app/api/checks/route')
  expect((await POST(post({ arxiv: '1706.03762' }))).status).toBe(429)
  expect(http).not.toHaveBeenCalled()
})
test('a paper that cannot be read does not use up a check', async () => {
  const { POST } = await import('../app/api/checks/route')
  expect((await POST(post({ arxiv: '1706.03762' }))).status).toBe(422)
  expect(used).toEqual(['me:attempt'])
})
test('there is one daily limit for everyone, which keeps the site inside its free plan', async () => {
  refuse = 'everyone:check'
  const { POST } = await import('../app/api/checks/route')
  const r = await POST(post({ text: 'Dropout reduces overfitting in large networks [1].', refs: '[1] Lee, J. Dropout as a regulariser. 2014.' }))
  expect(r.status).toBe(429)
  expect((await r.json()).error).toMatch(/everyone/)
})

test('the monthly limit stops new checks before the free computing time runs out', async () => {
  month = 60
  const { POST } = await import('../app/api/checks/route')
  const r = await POST(post({ text: 'Dropout reduces overfitting in large networks [1].', refs: '[1] Lee, J. Dropout as a regulariser. 2014.' }))
  expect(r.status).toBe(429)
  expect((await r.json()).error).toMatch(/month/)
})
