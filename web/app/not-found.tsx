import { Nav } from '@/components/chrome'
import { FlairLink } from '@/components/flair'

export default function NotFound() {
  return (
    <>
      <Nav />
      <main id="main" className="start">
        <h1>Nothing at this address</h1>
        <p>If this was a check, it may have been deleted. Checks are kept for 30 days.</p>
        <FlairLink href="/check/new">Check a paper</FlairLink>
      </main>
    </>
  )
}
