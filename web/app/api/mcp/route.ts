import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { buildServer } from '@/lib/mcp'
import { checkCitation } from '@/lib/pipeline'
import { depsFor, getCheck, LIMITS, readPaper, spend, visitor } from '@/lib/server'

export const maxDuration = 120

/** Stateless: each request stands alone, which suits serverless functions. */
async function handle(req: Request) {
  const who = visitor(req)
  const server = buildServer({
    check: (claim, ref) => checkCitation({ ref_key: ref.key, focus: claim }, depsFor([ref], `mcp:${who}`)),
    paper: readPaper,
    report: getCheck,
    allow: async () => (await spend(who, 'mcp', LIMITS.mcpPerDay)) && (await spend('everyone', 'mcp', LIMITS.everyoneMcp)),
  })
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  return transport.handleRequest(req)
}

export const POST = handle
const notHere = () => Response.json({ jsonrpc: '2.0', error: { code: -32000, message: 'This server is stateless. Use POST.' }, id: null }, { status: 405, headers: { allow: 'POST' } })
export { notHere as GET, notHere as DELETE }
