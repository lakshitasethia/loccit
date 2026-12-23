import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { expect, test } from 'vitest'
import { buildServer, type McpDeps } from '../lib/mcp'

const deps = (o: Partial<McpDeps> = {}): McpDeps => ({
  check: async () => ({ verdict: 'contradicted', confidence: 0.9, reason: 'It says 2.', decidedBy: 'model', passage: { id: 1, heading: 'Abstract', text: 'over 2 BLEU', score: 1 } }),
  paper: async () => ({ found: { title: 'T', authors: [], url: 'u', via: 'arxiv' }, source: { access: 'full', url: 'u', sections: [{ heading: 'Results', text: 'Dropout helps translation.' }] } }),
  report: async () => null,
  allow: async () => true,
  ...o,
})
async function connect(d: McpDeps) {
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '1' })
  await Promise.all([buildServer(d).connect(a), client.connect(b)])
  return async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean }
    return { text: r.content[0].text, isError: !!r.isError, client }
  }
}

test('a real client can list all three tools', async () => {
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '1' })
  await Promise.all([buildServer(deps()).connect(a), client.connect(b)])
  expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual(['check_citation', 'find_passage', 'get_report'])
})
test('check_citation returns the verdict and the passage behind it', async () => {
  const r = JSON.parse((await (await connect(deps()))('check_citation', { claim: 'It improves by 4 BLEU', title: 'Attention' })).text)
  expect(r).toMatchObject({ verdict: 'contradicted', passage: { section: 'Abstract', text: 'over 2 BLEU' } })
})
test('find_passage returns text without a verdict', async () => {
  const r = JSON.parse((await (await connect(deps()))('find_passage', { query: 'dropout', title: 'Attention' })).text)
  expect(r).toMatchObject({ found: true, read: 'full' })
  expect(r.verdict).toBeUndefined()
})
test('get_report says plainly when there is none', async () => {
  const r = await (await connect(deps()))('get_report', { id: '00000000-0000-4000-8000-000000000000' })
  expect(r).toMatchObject({ isError: true })
})
test('past the daily limit nothing is fetched', async () => {
  let ran = false
  const r = await (await connect(deps({ allow: async () => false, check: async () => { ran = true; throw new Error() } })))('check_citation', { claim: 'It improves by 4 BLEU', title: 'Attention' })
  expect(r.isError).toBe(true)
  expect(ran).toBe(false)
})
test('an internal error is not leaked to the caller', async () => {
  const r = await (await connect(deps({ check: async () => { throw new Error('postgres://secret') } })))('check_citation', { claim: 'It improves by 4 BLEU', title: 'Attention' })
  expect(r.isError).toBe(true)
  expect(r.text).not.toContain('secret')
})
