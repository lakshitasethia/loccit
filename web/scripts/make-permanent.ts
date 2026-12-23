// Keeps one finished check as the public example, so the daily clean-up skips it.
// Usage: pnpm tsx --env-file=.env.local scripts/make-permanent.ts <check id>
import { writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!)
db.from('checks').update({ kind: 'example' }).eq('id', process.argv[2]).select('id, title, total').single().then((r) => {
  if (r.error) throw new Error(r.error.message)
  writeFileSync('content/sample.json', JSON.stringify(r.data, null, 2))
  console.log(r.data)
})
