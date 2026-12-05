import type { Tab } from '../App'

type Props = {
  setActiveTab: (tab: Tab) => void
  displayName: string
  backendOnline: boolean
  glassesOnline: number
  aiProvider: string
}

const shortcuts: { label: string; detail: string; tab: Tab; mark: string }[] = [
  { label: 'Ask Minin', detail: 'AI Assistant', tab: 'ai', mark: '✳' },
  { label: 'Open vision', detail: 'Camera and scene analysis', tab: 'vision', mark: '◈' },
  { label: 'Play music', detail: 'Music and Spotify', tab: 'music', mark: '♫' },
  { label: 'Find a route', detail: 'Navigation and maps', tab: 'nav', mark: '↗' },
  { label: 'Check weather', detail: 'Local conditions', tab: 'weather', mark: '☼' },
  { label: 'Open contacts', detail: 'Calling and WhatsApp', tab: 'calling', mark: '☎' },
  { label: 'Manage device', detail: 'Pairing and device controls', tab: 'device', mark: '▣' },
  { label: 'Review alerts', detail: 'Notifications', tab: 'notifications', mark: '◎' },
  { label: 'Personalize Minin', detail: 'Settings and preferences', tab: 'settings', mark: '⚙' },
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

export default function MininDashboardHome({
  setActiveTab,
  displayName,
  backendOnline,
  glassesOnline,
  aiProvider,
}: Props) {
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const firstName = displayName.trim().split(/\s+/)[0] || displayName
  const provider = aiProvider

  return (
    <>
      <section className="welcome-card">
        <div>
          <div className="eyebrow"><span className="live-dot" /> EMS is with you</div>
          <h2>{greeting}, {firstName}.</h2>
          <p>{glassesOnline > 0 ? 'Your Minin device is connected and ready.' : 'Your workspace is ready. Connect your glasses whenever you are.'}</p>
        </div>
        <div className="glasses-visual">
          <GlassesIllustration />
          <span><i /> {glassesOnline > 0 ? `${glassesOnline} DEVICE${glassesOnline === 1 ? '' : 'S'} CONNECTED` : 'NO CONNECTED DEVICE'}</span>
        </div>
      </section>

      <div className="metric-grid">
        <article>
          <span className="metric-icon" aria-hidden="true">API</span>
          <div><small>Backend</small><strong>{backendOnline ? 'Online' : 'Offline'}</strong></div>
          <div className="metric-status">{backendOnline ? 'Connected to your Minin services' : 'Minin services are unavailable'}</div>
        </article>
        <article>
          <span className="metric-icon" aria-hidden="true">⌘</span>
          <div><small>Connected devices</small><strong>{glassesOnline}</strong></div>
          <div className="metric-status">{glassesOnline === 1 ? 'One device connected' : `${glassesOnline} devices connected`}</div>
        </article>
        <article>
          <span className="metric-icon" aria-hidden="true">✳</span>
          <div><small>AI provider</small><strong>{provider}</strong></div>
          <div className="metric-status">{backendOnline ? 'Live backend status' : 'Waiting for backend connection'}</div>
        </article>
      </div>

      <div className="dash-columns">
        <section className="panel activity-panel">
          <div className="panel-title">
            <div><small>Live services</small><h3>System status</h3></div>
          </div>
          <div className="timeline">
            <div><i /><span>API</span><p><b>Minin backend</b>{backendOnline ? 'Connected' : 'Unavailable'}</p></div>
            <div><i /><span>EMS</span><p><b>AI provider</b>{provider}</p></div>
            <div><i /><span>GLS</span><p><b>Smart glasses</b>{glassesOnline > 0 ? `${glassesOnline} connected` : 'No devices connected'}</p></div>
          </div>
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
      </div>
    </>
  )
}
