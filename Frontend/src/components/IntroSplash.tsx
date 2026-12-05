import { useEffect } from 'react'

type Props = {
  onComplete: () => void
  userName?: string
  userId?: number | string
  avatarUrl?: string | null
}

export default function IntroSplash({ onComplete }: Props) {
  useEffect(() => {
    const timer = window.setTimeout(onComplete, 4100)
    return () => window.clearTimeout(timer)
  }, [onComplete])

  return (
    <main className="vn-identity-intro minin-intro" aria-label="Minin startup screen">
      <div className="vn-intro-grid" aria-hidden="true" />
      <div className="minin-intro-glow" aria-hidden="true" />
      <div className="minin-wordmark" aria-label="Minin">
        <span className="minin-wordmark-m">M</span>
        <span className="minin-wordmark-rest">inin</span>
      </div>
      <p className="minin-intro-tagline">YOUR WORLD. IN ONE PLACE.</p>
      <div className="minin-intro-progress"><span /></div>
    </main>
  )
}
