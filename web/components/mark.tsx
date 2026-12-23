import type { Verdict } from '@/lib/core/types'

/** Pen marks, so a verdict never depends on colour alone. */
const PATHS: Record<Verdict, string> = {
  supported: 'M3.5 11.5 8 16.5 17 4',
  partly: 'M3 11.5 6.5 15.5 11 9 M12.5 15.5h5',
  contradicted: 'M4 4 16 16 M16.5 3.5 4 16.5',
  not_in_source: 'M7 3H3.5v14H7 M13 3h3.5v14H13',
  cant_tell: 'M6 6.5C6.3 4 8 3 10 3c2.300 0 4 1.400 4 3.500 0 3-4 3-4 6 M10 16.500v.4',
  not_found: 'M6 3H3v14h3 M14 3h3v14h-3 M7.500 12.500l5-5 M7.500 7.500l5 5',
}

export function Mark({ verdict, size = 20 }: { verdict: Verdict; size?: number }) {
  return (
    <svg className={`mark v-${verdict}`} width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[verdict]} />
    </svg>
  )
}
