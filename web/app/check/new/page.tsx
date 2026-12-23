import type { Metadata } from 'next'
import { Footer, Nav } from '@/components/chrome'
import { HistoryList } from '@/components/history-list'
import { ArxivForm, PasteForm } from '@/components/start-form'

export const metadata: Metadata = { title: 'Check a paper' }

export default function NewCheck() {
  return (
    <>
      <Nav />
      <main id="main" className="start">
        <h1>Which paper are we checking?</h1>
        <ArxivForm />
        <details className="paste-box">
          <summary>Paste text instead</summary>
          <PasteForm />
        </details>
        <section className="terms" aria-labelledby="terms-h">
          <h2 id="terms-h">Before you paste a draft</h2>
          <p>Parts of your text may go to free AI models, whose providers can keep what they receive. Do not paste anything confidential.</p>
          <p>Checks are private to whoever has the link, and are deleted after 30 days. You can delete one sooner from this device.</p>
          <p>Each paper is checked up to its first 80 citations, and you can run 6 checks a day. Loccit runs on free plans, so it may be full on a busy day.</p>
        </section>
        <HistoryList />
      </main>
      <Footer />
    </>
  )
}
