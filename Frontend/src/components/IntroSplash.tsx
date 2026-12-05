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
    const timer = window.setTimeout(onComplete, reducedMotion ? 700 : 4300)
    return () => window.clearTimeout(timer)
  }, [onComplete, reducedMotion])

  return (
    <main className="vn-identity-intro minin-intro minin-stitch-intro" aria-label="Minin startup animation">
      <div className="minin-stitch-stage is-playing">
        <div className="minin-stitch-wordmark" aria-label="Minin">
          <span className="anim-m">M</span>
          <span className="minin-stitch-letters">
            <span className="anim-l1">i</span>
            <span className="anim-l2">n</span>
            <span className="anim-l3">i</span>
            <span className="anim-l4">n</span>
          </span>
        </div>
        <div className="minin-stitch-streak" aria-hidden="true" />
        <div className="minin-stitch-voice" aria-hidden="true">
          <span /><span /><span /><span /><span />
        </div>
      </div>
    </main>
  )
}

[executed on device: GEPhantom (9645d532-061d-4cab-81ce-79928d86c905)]
