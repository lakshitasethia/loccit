import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { CheckView } from '@/components/check-view'
import { Nav } from '@/components/chrome'
import { FlairLink } from '@/components/flair'
import { getCheck } from '@/lib/server'

const load = cache(getCheck)
type Props = { params: Promise<{ id: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await load((await params).id)
  // Share links are private, so search engines are asked to stay out.
  return { title: c?.title ?? 'Check not found', robots: { index: false, follow: false } }
}

export default async function CheckPage({ params }: Props) {
  const check = await load((await params).id)
  if (!check) notFound()
  return (
    <>
      <Nav><FlairLink kind="line" href="/check/new">Check another</FlairLink></Nav>
      <CheckView check={check} />
    </>
  )
}
