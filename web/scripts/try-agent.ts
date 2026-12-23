// Runs the agent once on a small made-up source with each free model, to see which ones cope with the tool.
import { escalate } from '../lib/agent'
import { chat, type Llm } from '../lib/llm'
const source = { access: 'full' as const, url: '', sections: [{ heading: 'Method', text: 'We train with a batch size of 64. Dropout is applied after each layer.' }, { heading: 'Results', text: 'Dropout improves translation quality by 0.4 BLEU points on the test set, a small but steady gain.' }] }
async function main() {
  await Promise.all(process.argv.slice(2).map(async (m) => {
    const t = Date.now(); let steps = 0; let err = ''
    const llm: Llm = async (a, b) => { steps++; try { return await chat(m, a, { key: process.env.OPENROUTER_API_KEY!, tools: b }) } catch (e) { err = (e as Error).message; throw e } }
    const d = await escalate('Dropout improves BLEU by 4 points', source, { verdict: 'cant_tell', confidence: 0.4, reason: '-', decidedBy: 'model', escalate: true }, llm)
    console.log(m, `${Date.now() - t}ms`, `${steps} steps`, d.decidedBy, d.verdict, '|', d.passage?.quote ?? '', '|', err)
  }))
}
main()
