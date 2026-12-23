// Sends one realistic escalation to each free model. Usage: pnpm tsx --env-file=.env.local scripts/try-models.ts model...
import { escalate } from '../lib/agent'
import { chat } from '../lib/llm'
import type { Source } from '../lib/core/types'
const source: Source = { access: 'full', url: '', sections: [
  { heading: 'Abstract', text: 'We study dropout for neural machine translation with recurrent models.' },
  { heading: 'Results', text: 'On the German to English task, dropout improved test BLEU by 0.4 points over the baseline, a small but consistent gain.' }] }
Promise.all(process.argv.slice(2).map(async (m) => {
  const t = Date.now()
  let raw = ''
  try {
    const d = await escalate('Dropout improves BLEU by 4 points', source, { verdict: 'cant_tell', confidence: 0.4, reason: 'first', decidedBy: 'model', escalate: true },
      async (msgs, tools) => { try { const r = await chat(m, msgs, { key: process.env.OPENROUTER_API_KEY!, tools }); raw += ` | ${r.toolCalls.length ? 'search' : r.content.slice(0, 160)}`; return r } catch (e) { raw += ` | ${(e as Error).message}`; throw e } })
    console.log(m, `${((Date.now() - t) / 1000).toFixed(1)}s`, d.decidedBy, d.verdict, '-', d.reason, raw.replace(/\n/g, ' '))
  } catch (e) { console.log(m, 'ERROR', (e as Error).message) }
}))
