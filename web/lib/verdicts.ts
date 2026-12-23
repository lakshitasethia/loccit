import type { Verdict } from './core/types'

export const VERDICTS: Record<Verdict, { label: string; short: string; meaning: string }> = {
  supported: { label: 'Supported', short: 'supported', meaning: 'A passage in the source states the claim.' },
  partly: { label: 'Partly supported', short: 'partly', meaning: 'The source backs a weaker or narrower claim.' },
  contradicted: { label: 'Contradicted', short: 'contradicted', meaning: 'A passage in the source conflicts with the claim.' },
  not_in_source: { label: 'Not in source', short: 'not in source', meaning: 'We read the full text and found nothing that backs it.' },
  cant_tell: { label: 'Can’t tell', short: 'can’t tell', meaning: 'The evidence was unclear, or only an abstract was open.' },
  not_found: { label: 'Source not found', short: 'not found', meaning: 'No database we asked had this reference. Check it by hand.' },
}
export const ORDER: Verdict[] = ['contradicted', 'not_in_source', 'not_found', 'partly', 'cant_tell', 'supported']
