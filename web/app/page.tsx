import { Footer, Nav } from '@/components/chrome'
import { FlairLink } from '@/components/flair'
import { Loader } from '@/components/landing/loader'
import { LandingMotion } from '@/components/landing/motion'
import { Mark } from '@/components/mark'
import { ArxivForm } from '@/components/start-form'
import example from '@/content/example.json'
import sample from '@/content/sample.json'
import results from '@/content/results.json'
import type { Verdict } from '@/lib/core/types'
import { VERDICTS } from '@/lib/verdicts'
import './landing.css'

const pct = (n: number) => `${Math.round(n * 100)}%`
const verdict = example.final.verdict as Verdict
const ANSWERS: Verdict[] = ['supported', 'partly', 'contradicted', 'not_in_source', 'cant_tell', 'not_found']
const SCORES = [['supported', 'Supported'], ['partly', 'Partly'], ['contradicted', 'Contradicted'], ['unsupported', 'Not there']] as const
const exam = results.external
const RIVALS = [
  { name: 'After', f1: exam.judge.macro_f1, ours: true },
  { name: 'Before', f1: exam.untuned.macro_f1 },
]

// "Partly" is left out here because the outside exam has no such label to compare with.
const said = Object.entries(exam.abstaining.when_it_says as Record<string, { times: number; right: number }>).filter(([k]) => k !== 'partly').sort((a, b) => b[1].right - a[1].right)

export default function Home() {
  return (
    <>
      <Loader />
      <LandingMotion />
      <Nav>
        <a className="nav-link nav-wide" href="#how">How it works</a>
        <a className="nav-link nav-wide" href="#results">Test results</a>
        <FlairLink href="/check/new">Check a paper</FlairLink>
      </Nav>
      <main id="main">
        <section className="hero" aria-labelledby="h">
          <div className="hero-text">
            <h1 id="h">Does your source really say that?</h1>
            <p className="lede">Paste a paper. We open what it cites and find the line.</p>
            <ArxivForm />
            <p><a href={`/check/${sample.id}`}>See a finished check</a></p>
          </div>
          <div className="door">
            <p className="door-claim quoted">{example.claim.replace(/\.$/, '')}</p>
            <svg viewBox="0 0 400 480" aria-hidden="true">
              <rect className="door-fill" x="44" y="24" width="312" height="432" />
              <text className="door-digit" x="200" y="352" textAnchor="middle">1</text>
              <path d="M150 0H0V480H150V432H58V48H150Z M250 0H400V480H250V432H342V48H250Z" fill="currentColor" />
            </svg>
          </div>
          <div className="source">
            <div className="source-page">
              <h2>{example.source.title}</h2>
              <div className="greek" aria-hidden="true"><i /><i /><i /></div>
              <p className="source-line quoted"><span className="source-swipe" />“{example.final.passage.quote}”</p>
              <div className="greek" aria-hidden="true"><i /><i /></div>
            </div>
            <div className="source-verdict">
              <p className="source-word"><Mark verdict={verdict} size={64} />{VERDICTS[verdict].label}</p>
              <p>The claim says 4. The paper says 2. We made up the claim for this demo. The paper is real, and so is Loccit’s answer.</p>
            </div>
          </div>
        </section>

        <section className="answers" aria-labelledby="a">
          <h2 id="a">Six answers, and two of them admit doubt</h2>
          <ul>
            {ANSWERS.map((v) => <li key={v} className="answer"><Mark verdict={v} size={56} /><h3>{VERDICTS[v].label}</h3><p>{VERDICTS[v].meaning}</p></li>)}
          </ul>
        </section>

        <section className="steps" id="how" aria-labelledby="s">
          <div className="steps-rail">
            <h2 id="s">What happened to that claim, step by step</h2>
            <article>
              <h3>Find the paper</h3>
              <p>The title and year have to match. Opening the wrong paper is worse than opening none.</p>
              <p className="big">{example.source.year}</p>
            </article>
            <article>
              <h3>Read all of it</h3>
              <p>The {example.source.access === 'full' ? 'full text was open' : 'abstract was open'}. The underlined parts came closest to the claim.</p>
              <ol className="headings">{example.headings.filter((h) => example.passagesRead.includes(h) || /^\d+ /.test(h)).map((h) => <li key={h} className={example.passagesRead.includes(h) ? 'read' : undefined}>{h}</li>)}</ol>
            </article>
            <article>
              <h3>Score the closest line</h3>
              <p>A small model we trained scores that passage in four ways.</p>
              <dl className="scores">{SCORES.map(([k, l]) => <div key={k}><dt>{l}</dt><dd><span className="bar"><i style={{ transform: `scaleX(${example.scores[k]})` }} /></span>{pct(example.scores[k])}</dd></div>)}</dl>
            </article>
            <article>
              <h3>Look again if unsure</h3>
              <p>An AI agent can search the paper for itself. It has to quote words that are really there, or its answer is thrown out.</p>
              <p className="agent quoted">{example.final.decidedBy === 'agent' ? example.final.reason : 'It was not needed for this claim.'}</p>
            </article>
          </div>
        </section>

        <section className="results" id="results" aria-labelledby="r">
          <div className="results-head">
            <h2 id="r">Trust it more when it says no</h2>
            <p>Tested on {exam.judge.n.toLocaleString('en-GB')} citations labelled by another research team. It answered {pct(exam.abstaining.answered)}. It can miss a claim that twists a real finding, so read the line it shows you.</p>
          </div>
          <div className="rivals">
            <h3>How often each answer was right</h3>
            <dl>{said.map(([k, v]) => <div key={k} className="ours"><dt>{SCORES.find(([s]) => s === k)![1]}</dt><dd><span className="bar"><i style={{ transform: `scaleX(${v.right})` }} /></span>{pct(v.right)}</dd></div>)}</dl>
            <h3>Score out of 100, before and after training</h3>
            <dl>{RIVALS.map((r) => <div key={r.name} className={r.ours ? 'ours' : undefined}><dt>{r.name}</dt><dd><span className="bar"><i style={{ transform: `scaleX(${r.f1})` }} /></span>{Math.round(r.f1 * 100)}</dd></div>)}</dl>
            <p className="fine">Macro F1, for the model without the agent.</p>
          </div>
        </section>

        <section className="mcp" id="mcp" aria-labelledby="m">
          <div>
            <h2 id="m">Ask Claude to check its own sources</h2>
            <p>Loccit is also an MCP server. It is free and needs no key.</p>
          </div>
          <pre tabIndex={0} aria-label="Command to add Loccit to Claude Code"><code>{`claude mcp add --transport http loccit \\\n  ${process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'}/api/mcp`}</code></pre>
          <pre className="reply" tabIndex={0} aria-label="What the tool answers for the example claim"><code>{JSON.stringify({ verdict: example.final.verdict, reason: example.final.reason, passage: { section: example.final.passage.heading, text: example.final.passage.quote }, source: example.source.url }, null, 2)}</code></pre>
        </section>

        <section className="last" aria-labelledby="l">
          <h2 id="l">Check one before you hand it in</h2>
          <ArxivForm />
        </section>
      </main>
      <Footer />
    </>
  )
}
