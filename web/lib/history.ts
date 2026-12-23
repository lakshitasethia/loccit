/** Past checks are remembered on this device only. The owner key is what allows deleting one. */
export type Past = { id: string; owner?: string; at: number; title?: string }
const KEY = 'loccit-history'

export function past(): Past[] {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? '[]') as Past[]).filter((p) => p?.id) } catch { return [] }
}
const write = (p: Past[]) => { try { localStorage.setItem(KEY, JSON.stringify(p.slice(0, 30))) } catch { /* private mode */ } }
export function remember(p: Past) {
  const old = past().find((x) => x.id === p.id)
  write([{ ...old, ...p, at: old?.at ?? p.at }, ...past().filter((x) => x.id !== p.id)])
}
export const forget = (id: string) => write(past().filter((x) => x.id !== id))
