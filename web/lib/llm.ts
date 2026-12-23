export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; tool_calls?: unknown[] }
  | { role: 'tool'; content: string; tool_call_id: string }
export type ChatReply = { content: string; toolCalls: { id: string; name: string; args: Record<string, unknown> }[] }
export type Llm = (messages: ChatMessage[], tools?: unknown[]) => Promise<ChatReply>

const FREE = /^[\w.-]+\/[\w.-]+:free$/

/**
 * One request to OpenRouter. This project must never cost money, so there are two locks:
 * only ids ending in ":free" are sent, and the request itself refuses any priced provider.
 */
export async function chat(
  model: string, messages: ChatMessage[],
  opts: { key: string; tools?: unknown[]; fetcher?: (url: string, init: RequestInit) => Promise<Response>; timeoutMs?: number },
): Promise<ChatReply> {
  if (!FREE.test(model)) throw new Error(`Only free models are allowed, not "${model}"`)
  const res = await (opts.fetcher ?? fetch)('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000),
    headers: { authorization: `Bearer ${opts.key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model, messages, temperature: 0, max_tokens: 6000,
      // Long hidden thinking used up the whole answer on big requests, so only the agent thinks, and briefly.
      reasoning: opts.tools ? { effort: 'low' } : { enabled: false }, ...(opts.tools && { tools: opts.tools }), provider: { max_price: { prompt: 0, completion: 0 } } }),
  })
  if (!res.ok) throw new Error(`LLM unavailable (${res.status})`)
  const data = await res.json()
  const m = data.choices?.[0]?.message
  if (!m) throw new Error('LLM gave no answer')
  const toolCalls = (m.tool_calls ?? []).map((t: any) => {
    let args = {}
    try { args = JSON.parse(t.function.arguments) } catch { /* treated as an empty search */ }
    return { id: t.id, name: t.function?.name, args }
  })
  if (!m.content && !toolCalls.length) throw new Error('LLM gave an empty answer')
  return { content: m.content ?? '', toolCalls }
}

/** Tries free models in order. */
export const freeLlm = (key: string, models: string[], fetcher?: Parameters<typeof chat>[2]['fetcher']): Llm => async (messages, tools) => {
  let last: unknown = new Error('No free model configured')
  for (const model of models) {
    try { return await chat(model, messages, { key, tools, fetcher }) } catch (e) { last = e }
  }
  console.warn('no free model answered:', (last as Error).message)
  throw last
}
