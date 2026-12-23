import { ImageResponse } from 'next/og'

export const alt = 'Loccit: does your source really say that?'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

export default async function Image() {
  const font = await fetch('https://cdn.jsdelivr.net/fontsource/fonts/besley@latest/latin-800-normal.ttf').then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null)
  const bar = { background: '#15171c', display: 'flex' as const, position: 'absolute' as const }
  return new ImageResponse(
    <div style={{ display: 'flex', width: '100%', height: '100%', background: '#fdfdfb', color: '#15171c', fontFamily: font ? 'Besley' : 'serif' }}>
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 72, width: 740 }}>
        <div style={{ fontSize: 44, display: 'flex' }}>Loccit</div>
        <div style={{ fontSize: 92, lineHeight: 1.05, letterSpacing: -2, display: 'flex' }}>Does your source really say that?</div>
      </div>
      <div style={{ display: 'flex', position: 'relative', width: 460, height: 630 }}>
        <div style={{ position: 'absolute', left: 70, top: 75, width: 360, height: 480, background: '#ffe14a', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 330 }}>1</div>
        <div style={{ ...bar, left: 20, top: 40, width: 60, height: 550 }} /><div style={{ ...bar, left: 20, top: 40, width: 160, height: 50 }} /><div style={{ ...bar, left: 20, top: 540, width: 160, height: 50 }} />
        <div style={{ ...bar, left: 420, top: 40, width: 60, height: 550 }} /><div style={{ ...bar, left: 300, top: 40, width: 160, height: 50 }} /><div style={{ ...bar, left: 300, top: 540, width: 160, height: 50 }} />
      </div>
    </div>,
    { ...size, fonts: font ? [{ name: 'Besley', data: font, weight: 800 }] : undefined },
  )
}
