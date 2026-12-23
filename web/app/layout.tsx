import type { Metadata, Viewport } from 'next'
import { Besley, Hanken_Grotesk, Literata } from 'next/font/google'
import './globals.css'

const display = Besley({ subsets: ['latin'], variable: '--face-display', display: 'swap' })
const ui = Hanken_Grotesk({ subsets: ['latin'], variable: '--face-ui', display: 'swap' })
const paper = Literata({ subsets: ['latin'], variable: '--face-paper', display: 'swap' })

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'),
  title: { default: 'Loccit: does your source say that?', template: '%s, Loccit' },
  description: 'Paste a paper. Loccit opens the sources it cites and shows you the line that backs each claim, or the one that does not.',
  openGraph: { type: 'website', siteName: 'Loccit' },
}
export const viewport: Viewport = { themeColor: [{ media: '(prefers-color-scheme: light)', color: '#fdfdfb' }, { media: '(prefers-color-scheme: dark)', color: '#17191e' }] }

// Runs before paint, so the chosen theme never flashes.
const theme = `try{var t=localStorage.getItem('theme');if(t)document.documentElement.dataset.theme=t}catch(e){}`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${ui.variable} ${paper.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: theme }} /></head>
      <body><a className="skip" href="#main">Skip to content</a>{children}</body>
    </html>
  )
}
