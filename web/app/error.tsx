'use client'
import { FlairButton } from '@/components/flair'

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main id="main" className="start">
      <h1>This page did not load</h1>
      <p>Your check is safe. The database did not answer in time.</p>
      <FlairButton onClick={reset}>Try again</FlairButton>
    </main>
  )
}
