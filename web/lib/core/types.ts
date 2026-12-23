export type Reference = {
  key: string
  raw: string
  title?: string
  authors?: string[]
  year?: number
  doi?: string
  arxivId?: string
}

/** One sentence that cites something. `focus` holds the part of it each source is cited for. */
export type Claim = {
  id: string
  text: string
  section?: string
  refKeys: string[]
  focus: Record<string, string>
}

/** The paper as it is shown to the reader. */
export type Block =
  | { kind: 'heading'; text: string }
  | { kind: 'para'; sentences: { text: string; claimId?: string }[] }

export type ParsedPaper = {
  title: string
  references: Reference[]
  claims: Claim[]
  blocks: Block[]
}

/** A minimal fetch, so tests can stand in for the network. `url` is the final address after redirects. */
export type Http = (url: string) => Promise<{ status: number; url: string; text: string }>

export type Resolved = {
  title: string
  year?: number
  authors: string[]
  doi?: string
  arxivId?: string
  pmcid?: string
  abstract?: string
  url: string
  via: 'arxiv' | 'crossref' | 'openalex' | 'semanticscholar' | 'europepmc'
}

export type Source = {
  access: 'full' | 'abstract' | 'none'
  url: string
  sections: { heading: string; text: string }[]
}

/** `quote` holds the exact words an agent relied on, once checked against the text. */
export type Passage = { id: number; heading: string; text: string; score: number; quote?: string }

export const LABELS = ['supported', 'partly', 'contradicted', 'unsupported'] as const
export type JudgeLabel = (typeof LABELS)[number]
/** Calibrated probabilities for one passage. */
export type JudgeScores = Record<JudgeLabel, number>

export type Verdict = 'supported' | 'partly' | 'contradicted' | 'not_in_source' | 'cant_tell' | 'not_found'

export type Decision = {
  verdict: Verdict
  confidence: number
  reason: string
  passage?: Passage
  decidedBy: 'model' | 'agent' | 'rule'
  escalate: boolean
  /** The judge's highest "contradicted" score, used to back up or overrule the agent. */
  against?: number
}
