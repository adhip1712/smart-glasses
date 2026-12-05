import { useEffect } from 'react'

type Props = {
  onComplete: () => void
  userName?: string
  userId?: number | string
  avatarUrl?: string | null
}

export default function IntroSplash({ onComplete }: Props) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  useEffect(() => {
    const timer = window.setTimeout(onComplete, reducedMotion ? 900 : 4200)
    return () => window.clearTimeout(timer)
  }, [onComplete, reducedMotion])

  return (
    <main className="vn-identity-intro minin-intro" aria-label="Minin startup animation">
      <div className="minin-startup-stage">
        <img
          className="minin-startup-wordmark"
          src="/minin-wordmark.png"
          alt="Minin"
        />
        <div className="minin-startup-streak" aria-hidden="true" />
        <div className="minin-startup-voice" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>
      </div>
    </main>
  )
}
