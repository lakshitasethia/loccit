// Forgets papers saved as "not found", so they are looked up again.
import { createClient } from '@supabase/supabase-js'
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!)
db.from('papers').delete().eq('found', false).select('key').then((r) => console.log(r.error?.message ?? r.data!.map((x) => x.key)))
