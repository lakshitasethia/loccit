// Copies the measured results into the site. The pages never contain hand-typed scores.
// Usage: node scripts/sync-results.mjs judge-v2
import { readFileSync, writeFileSync } from 'node:fs'
const name = process.argv[2]
if (!/^[\w-]+$/.test(name ?? '')) throw new Error('Name a results file, such as judge-v2')
const r = JSON.parse(readFileSync(new URL(`../../ml/results/${name}.json`, import.meta.url)))
writeFileSync(new URL('../content/results.json', import.meta.url), JSON.stringify({ name, ...r }, null, 2))
console.log('synced', name)
