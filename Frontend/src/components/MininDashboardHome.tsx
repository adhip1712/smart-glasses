import type { Tab } from '../App'

type Props = {
  setActiveTab: (tab: Tab) => void
  displayName: string
  backendOnline: boolean
  glassesOnline: number
  aiProvider: string
}

const shortcuts: { label: string; detail: string; tab: Tab; mark: string }[] = [
  { label: 'Ask Minin', detail: 'Start a conversation', tab: 'ai', mark: 'AI' },
  { label: 'Contacts', detail: 'Find people and make calls', tab: 'calling', mark: 'TEL' },
  { label: 'Adjust view', detail: 'Display and device controls', tab: 'device', mark: 'CFG' },
  { label: 'Review alerts', detail: 'Notifications', tab: 'notifications', mark: '!' },
]

function GlassesIllustration() {
  return (
    <svg viewBox="0 0 320 130" fill="none" aria-hidden="true">
      <path d="M19 49c6-27 25-38 51-35l65 7c15 2 35 2 50 0l65-7c26-3 45 8 51 35" />
      <path d="M20 48c1 46 23 68 60 68 41 0 52-27 53-63 0-9 9-16 27-16s27 7 27 16c1 36 12 63 53 63 37 0 59-22 60-68M80 116c-37 0-59-22-60-68l113 5M240 116c37 0 59-22 60-68l-113 5" />
      <path className="lens" d="M31 55c2 34 18 50 49 50 28 0 39-16 42-43L31 55ZM289 55c-2 34-18 50-49 50-28 0-39-16-42-43l91-7Z" />
    </svg>
  )
}

export default function MininDashboardHome({ setActiveTab, displayName }: Props) {
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const firstName = displayName.trim().split(/\s+/)[0] || displayName

  return (
    <>
      <section className="welcome-card">
        <div>
          <div className="eyebrow"><span className="live-dot" /> YOUR MININ WORKSPACE</div>
          <h2>{greeting}, {firstName}.</h2>
          <p>Your workspace is ready. What would you like to do?</p>
        </div>
        <div className="glasses-visual"><GlassesIllustration /></div>
      </section>

      <section className="panel quick-panel">
        <div className="panel-title"><div><small>Shortcuts</small><h3>Quick actions</h3></div></div>
        <div className="quick-grid">
          {shortcuts.map((item) => (
            <button onClick={() => setActiveTab(item.tab)} key={item.tab}>
              <span className="icon quick-action-icon" aria-hidden="true">{item.mark}</span>
              <span>{item.label}</span>
              <small>{item.detail}</small>
            </button>
          ))}
        </div>
      </section>
    </>
  )
}
