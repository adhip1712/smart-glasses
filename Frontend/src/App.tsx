import { useCallback, useEffect, useState } from 'react'
import MininDashboardHome from './components/MininDashboardHome'
import AIAssistant from './components/AIAssistant'
import Vision from './components/Vision'
import Music from './components/Music'
import Weather from './components/Weather'
import Navigation from './components/Navigation'
import Notifications from './components/Notifications'
import Device from './components/Device'
import Settings from './components/Settings'
import Calling from './components/Calling'
import { apiFetch, OAUTH_API_URL, readJson } from './services/api'
import VoiceControl from './components/VoiceControl'
import { speakText, stopSpeaking } from './services/speech'
import { parseMusicCommand, publishMusicCommand, openNamedYouTubeWindow, type MusicCommandAction } from './services/voiceMusic'
import { parseCallIntent } from './services/callIntent'
import { parseWhatsAppMessageIntent } from './services/whatsappIntent'
import { readMusicPreferenceConfig, resolveMusicServiceFromCommand } from './services/preferences'
import { executeAiWindowsAgent, executeUniversalAppCommand, executeWindowsUiCommand, executeWebsiteMusicCommand, getUniversalAppContext, rememberSuccessfulAppAction, setPreferredApp, type AppCategory } from '../../UniversalAppControl/frontend'
import IntroSplash from './components/IntroSplash'
import AuthScreen from './components/AuthScreen'
import DownloadPage from './components/DownloadPage'
import MininLanding from './components/MininLanding'
import { getToken, getStoredUser, getSessionApiUrl, setSession } from './services/api'

// Share the one-time ticket exchange across React StrictMode effect replays.
let oauthExchangeTicket: string | null = null
let oauthExchangePromise: Promise<{ ok: boolean; data: { access_token?: string; user?: { id:number; email:string; display_name:string|null } } | null }> | null = null

export type Tab = 'dashboard' | 'ai' | 'vision' | 'music' | 'weather' | 'nav' | 'notifications' | 'whatsapp' | 'calling' | 'device' | 'settings'

const DashIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="w-5 h-5">
    <rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" />
  </svg>
)
const AIIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="w-5 h-5">
    <circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r="8" opacity="0.4" />
    <line x1="12" y1="2" x2="12" y2="4" /><line x1="12" y1="20" x2="12" y2="22" />
    <line x1="2" y1="12" x2="4" y2="12" /><line x1="20" y1="12" x2="22" y2="12" />
  </svg>
)
const ChipIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="w-5 h-5">
    <rect x="7" y="7" width="10" height="10" rx="1" />
    <path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4" strokeLinecap="round" />
  </svg>
)
const MusicIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="w-5 h-5">
    <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
  </svg>
)
const WeatherIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="w-5 h-5">
    <path d="M17.5 19a4.5 4.5 0 0 0 0-9 6 6 0 0 0-11.6 1.6A4 4 0 0 0 7 19h10.5z" />
  </svg>
)
const NavIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="w-5 h-5">
    <polygon points="3 11 22 2 13 21 11 13 3 11" />
  </svg>
)
const BellIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="w-5 h-5">
    <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" />
  </svg>
)
const PhoneIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="w-5 h-5">
    <path d="M5 3h4l2 5-3 2a15 15 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2C10 21 3 14 3 5a2 2 0 0 1 2-2Z" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)
const GearIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="w-5 h-5">
    <circle cx="12" cy="12" r="3" />
    <path d="M12 1v3M12 20v3M4.22 4.22l2.12 2.12M17.66 17.66l2.12 2.12M1 12h3M20 12h3M4.22 19.78l2.12-2.12M17.66 6.34l2.12-2.12" strokeLinecap="round" />
  </svg>
)

const tabs = [
  { id: 'dashboard' as Tab, label: 'Dashboard', Icon: DashIcon },
  { id: 'ai' as Tab, label: 'AI Assistant', Icon: AIIcon },
  { id: 'calling' as Tab, label: 'Contacts', Icon: PhoneIcon },
  { id: 'device' as Tab, label: 'Device', Icon: ChipIcon },
  { id: 'notifications' as Tab, label: 'Notification', Icon: BellIcon },
  { id: 'settings' as Tab, label: 'Settings', Icon: GearIcon },
]

const tabLabels: Record<Tab, string> = {
  dashboard: 'Dashboard',
  ai: 'AI Assistant',
  vision: 'Vision',
  music: 'Music',
  weather: 'Weather',
  nav: 'Navigation',
  notifications: 'Notification',
  whatsapp: 'Contacts',
  calling: 'Contacts',
  device: 'Device',
  settings: 'Settings',
}

interface SystemStatus {
  backend: boolean
  aiProvider: string
  glassesOnline: number
  wifiLabel: string
}

function quickCalculation(spoken: string): string | null {
  const match = spoken.toLowerCase().replace(/,/g, '').trim().match(
    /^(?:(?:hey\s+)?(?:what is|what's|calculate|compute)\s+)?(-?\d+(?:\.\d+)?)\s*(times|multiplied by|multiply|plus|added to|minus|divided by|over|[x*+/-])\s*(-?\d+(?:\.\d+)?)\??$/
  )
  if (!match) return null
  const left = Number(match[1])
  const right = Number(match[3])
  const operator = match[2]
  let answer: number
  if (operator === 'times' || operator === 'multiplied by' || operator === 'multiply' || operator === 'x' || operator === '*') answer = left * right
  else if (operator === 'plus' || operator === 'added to' || operator === '+') answer = left + right
  else if (operator === 'minus' || operator === '-') answer = left - right
  else {
    if (right === 0) return 'Division by zero is undefined.'
    answer = left / right
  }
  if (!Number.isFinite(answer)) return null
  return String(left) + ' ' + operator + ' ' + String(right) + ' is ' + String(Number(answer.toPrecision(10))) + '.'
}

export default function App() {
  const [activeTab, setActiveTab] = useState<Tab>('dashboard')
  const [showAuth, setShowAuth] = useState(() => new URLSearchParams(window.location.search).has('oauth_error'))
  const [showLanding, setShowLanding] = useState(false)
  const [navigationDestination, setNavigationDestination] = useState('')
  const [pendingVoiceCommand, setPendingVoiceCommand] = useState('')
  const [pendingWhatsAppDraft, setPendingWhatsAppDraft] = useState<{ recipient: string; message: string } | null>(null)
  const [pendingCallRequest, setPendingCallRequest] = useState<{ recipient: string; channel: 'phone' | 'whatsapp' } | null>(null)
  const consumeCallRequest = useCallback(() => setPendingCallRequest(null), [])
  const [status, setStatus] = useState<SystemStatus>({ backend: false, aiProvider: 'Checking', glassesOnline: 0, wifiLabel: 'UNKNOWN' })
  const [authReady, setAuthReady] = useState(false)
  const [authenticated, setAuthenticated] = useState(false)
  const [, setProfileVersion] = useState(0)
  const storedUser = getStoredUser()
  const displayName = storedUser?.display_name?.trim() || storedUser?.email?.split('@')[0] || 'My Workspace'

  useEffect(() => {
    const refreshProfile = () => setProfileVersion(version => version + 1)
    window.addEventListener('minin:profile-updated', refreshProfile)
    return () => window.removeEventListener('minin:profile-updated', refreshProfile)
  }, [])
  const userInitialsText = displayName.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() || '').join('') || 'VN'
  const avatarUrl = (storedUser as (typeof storedUser & { avatar_url?: string | null }) | null)?.avatar_url || null

  useEffect(() => {
    document.title = authenticated && storedUser
      ? 'Minin | ' + displayName
      : 'Minin'
  }, [authenticated, displayName, storedUser?.id])

  // Play the intro once when a browser tab session starts. Ordinary refreshes
  // keep the session marker; a hard-refresh shortcut clears it before reload.
  const [showIntro, setShowIntro] = useState(() => {
    const desktopShell = Boolean((window as Window & { mininDesktop?: { isDesktop?: boolean } }).mininDesktop?.isDesktop)
    if (desktopShell || window.location.pathname === '/download') return false
    const params = new URLSearchParams(window.location.search)
    const isOAuthReturn = params.has('oauth_ticket') || params.has('oauth_error')
    try {
      if (sessionStorage.getItem('vn_intro_seen_v2') === '1') return false
      sessionStorage.setItem('vn_intro_seen_v2', '1')
    } catch {
      // If session storage is unavailable, keep the intro for this page load.
    }
    return !isOAuthReturn
  })

  useEffect(() => {
    const allowIntroOnReload = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase()
      const hardRefresh = (event.ctrlKey && event.shiftKey && key === 'r') ||
        (event.ctrlKey && key === 'f5')
      if (hardRefresh) {
        try { sessionStorage.removeItem('vn_intro_seen_v2') } catch { /* storage unavailable */ }
      }
    }
    window.addEventListener('keydown', allowIntroOnReload)
    return () => window.removeEventListener('keydown', allowIntroOnReload)
  }, [])

  useEffect(() => {
    let mounted = true
    const restoreSession = async () => {
      const oauthTicket = new URLSearchParams(window.location.search).get('oauth_ticket')
      if (oauthTicket) {
        try {
          if (oauthExchangeTicket !== oauthTicket || !oauthExchangePromise) {
            oauthExchangeTicket = oauthTicket
            oauthExchangePromise = (async () => {
              const response = await fetch(OAUTH_API_URL + '/api/auth/oauth/exchange', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ ticket: oauthTicket }) })
              const payload = await readJson<{ access_token?: string; user?: { id:number; email:string; display_name:string|null } }>(response)
              return { ok: response.ok, data: payload }
            })()
          }
          const { ok, data } = await oauthExchangePromise
          if (!ok || !data?.access_token || !data.user) throw new Error('Social sign-in could not be completed.')
          setSession(data.access_token, data.user, OAUTH_API_URL)
          window.history.replaceState({}, document.title, '/')
          if (mounted) { setAuthenticated(true); setShowIntro(false) }
        } catch {
          setSession(null, null)
          window.history.replaceState({}, document.title, '/?oauth_error=failed')
          if (mounted) setAuthenticated(false)
        } finally {
          if (mounted) setAuthReady(true)
        }
        return
      }
      const token = getToken()
      if (!token) {
        if (mounted) setAuthReady(true)
        return
      }

      // Do not discard a saved login because the session endpoint is temporarily unavailable.
      const cachedUser = getStoredUser()
      const sessionApiUrl = getSessionApiUrl()
      let sessionResponse: Response | null = null
      let oauthResponse: Response | null = null

      try {
        sessionResponse = sessionApiUrl
          ? await fetch(sessionApiUrl + '/api/auth/session', { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' } })
          : await apiFetch('/api/auth/session')
      } catch {
        // Try the hosted auth API before deciding whether the session is invalid.
      }

      if ((!sessionResponse || !sessionResponse.ok) && sessionApiUrl !== OAUTH_API_URL) {
        try {
          oauthResponse = await fetch(OAUTH_API_URL + '/api/auth/session', { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' } })
          if (oauthResponse.ok) {
            sessionResponse = oauthResponse
            setSession(token, cachedUser, OAUTH_API_URL)
          }
        } catch {
          // A network error is not proof that the user's login expired.
        }
      }

      const primaryRejected = Boolean(sessionResponse && (sessionResponse.status === 401 || sessionResponse.status === 403))
      const oauthRejected = Boolean(oauthResponse && (oauthResponse.status === 401 || oauthResponse.status === 403))
      const sessionDefinitelyExpired = primaryRejected && (sessionApiUrl === OAUTH_API_URL || oauthRejected)

      if (sessionResponse?.ok) {
        if (mounted) setAuthenticated(true)
      } else if (sessionDefinitelyExpired) {
        setSession(null, null)
        if (mounted) setAuthenticated(false)
      } else if (cachedUser) {
        // Keep the signed-in workspace available during transient API/network failures.
        if (mounted) setAuthenticated(true)
      } else if (mounted) {
        setAuthenticated(false)
      }
      if (mounted) setAuthReady(true)
    }
    void restoreSession()
    return () => { mounted = false }
  }, [])

  useEffect(() => {
    let mounted = true
    const load = async () => {
      const next: SystemStatus = { backend: false, aiProvider: 'Checking', glassesOnline: 0, wifiLabel: 'UNKNOWN' }
      try {
        const response = await apiFetch('/api/health')
        const data = await readJson<{ ai?: { provider: string | null; configured: boolean } }>(response)
        next.backend = response.ok
        next.aiProvider = data?.ai?.configured ? data.ai.provider || 'READY' : 'NOT CONFIGURED'
      } catch {
        next.backend = false
      }
      try {
        const response = await apiFetch('/api/device/provision/status')
        const data = await readJson<{ devices?: { connection_status: string }[] }>(response)
        const online = (data?.devices || []).filter(
          device => device.connection_status === 'online' || device.connection_status === 'connected',
        ).length
        next.glassesOnline = online
        next.wifiLabel = online > 0 ? 'GLASSES LINKED' : 'NO GLASSES'
      } catch {
        next.wifiLabel = 'UNKNOWN'
      }
      if (mounted) setStatus(next)
    }
    void load()
    const interval = window.setInterval(() => void load(), 15000)
    return () => {
      mounted = false
      window.clearInterval(interval)
    }
  }, [])

  useEffect(() => {
    if (!pendingVoiceCommand) return
    window.dispatchEvent(new CustomEvent('visionary:voice-command', { detail: { text: pendingVoiceCommand, activeTab: 'ai' } }))
    setPendingVoiceCommand('')
  }, [pendingVoiceCommand])

  useEffect(() => {
    let speaking = false
    let pausePending = false
    let pausedByCompanion = false
    let resumeAfterPause = false
    let disposed = false

    const resumeDesktopAudio = async () => {
      if (pausePending) {
        resumeAfterPause = true
        return
      }
      if (!pausedByCompanion) return
      try {
        const response = await fetch('http://127.0.0.1:8765/audio/focus/resume', { method: 'POST' })
        if (response.ok) pausedByCompanion = false
      } catch {
        // The local companion may be offline; do not block speech playback.
      }
    }

    const pauseDesktopAudio = async () => {
      if (pausePending || pausedByCompanion) return
      pausePending = true
      try {
        const response = await fetch('http://127.0.0.1:8765/audio/focus/pause', { method: 'POST' })
        const result = await response.json().catch(() => null)
        pausedByCompanion = Boolean(response.ok && result?.success && result?.paused)
      } catch {
        // Local app audio control is optional; internal music still pauses in Music.tsx.
      } finally {
        pausePending = false
        if ((disposed || !speaking || resumeAfterPause) && pausedByCompanion) {
          resumeAfterPause = false
          void resumeDesktopAudio()
        }
      }
    }

    const onSpeechState = (event: Event) => {
      speaking = (event as CustomEvent<{ speaking?: boolean }>).detail?.speaking === true
      if (speaking) {
        resumeAfterPause = false
        void pauseDesktopAudio()
      } else {
        void resumeDesktopAudio()
      }
    }

    window.addEventListener('visionary:assistant-speech', onSpeechState)
    return () => {
      disposed = true
      window.removeEventListener('visionary:assistant-speech', onSpeechState)
      if (pausedByCompanion && !pausePending) void resumeDesktopAudio()
    }
  }, [])

  // Spotify redirects back to this SPA route; mount the Music tab so
  // SpotifyMusic can validate the OAuth state and exchange the PKCE code.
  useEffect(() => {
    if (window.location.pathname === '/spotify/callback') setActiveTab('music')
  }, [])

  const routeVoiceMusic = async (action: MusicCommandAction, query: string, text: string) => {
    const preferenceConfig = readMusicPreferenceConfig()
    const preferredService = resolveMusicServiceFromCommand(text, preferenceConfig.service)
    const destination = preferenceConfig.destination

    if (preferredService.toLowerCase() !== 'spotify') {
      const result = await executeWebsiteMusicCommand(preferredService, action, query)
      if (result.success && (action !== 'play' || result.verified)) {
        rememberSuccessfulAppAction(preferredService, 'music', action)
      }
      speakText(result.message)
      return
    }

    if (preferredService.toLowerCase() === 'spotify') {
      try {
        if (['pause', 'stop', 'resume', 'next', 'previous'].includes(action)) {
          const spotifyAction = action === 'next' ? 'next'
            : action === 'previous' ? 'previous'
            : action === 'pause' ? 'pause'
            : action === 'resume' ? 'resume'
            : action === 'stop' ? 'stop' : 'play_pause'
          const response = await fetch('http://127.0.0.1:8765/spotify/control', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: spotifyAction }),
          })
          const result = await response.json().catch(() => null)
          if (!response.ok || !result?.success) throw new Error(result?.error || 'Spotify media control failed.')
          if (result?.verified) rememberSuccessfulAppAction('Spotify', 'music', action, ['spotify', 'music'])
          speakText(result?.verified
            ? `Spotify ${result.playback_state || action} confirmed. ${result.now_playing || ''}`
            : `Spotify received ${action}, but its playback state could not be verified.`)
          return
        }

        const endpoint = action === 'open' && !query ? '/launch' : action === 'play' ? '/spotify/play' : '/spotify/search'
        const payload = endpoint === '/launch' ? { app: 'Spotify' } : { query: query || 'phonk' }
        const response = await fetch('http://127.0.0.1:8765' + endpoint, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        const result = await response.json().catch(() => null)
        if (!response.ok || !result?.success) throw new Error(result?.error || 'Spotify could not complete the request.')
        if (result?.verified) rememberSuccessfulAppAction('Spotify', 'music', action, ['spotify', 'music'])
        speakText(action === 'play'
          ? result?.verified && result?.playback_started
            ? `Playing your ${result.playlist} playlist. ${result.now_playing || 'Playback started.'}`
            : `Spotify did not confirm playback. ${result?.error || 'The requested playlist was not found.'}`
          : action === 'search' ? `Searched Spotify for ${query}.` : 'Opened Spotify.')
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'Unknown companion error.'
        speakText(`I couldn't control Spotify from this browser. Check that the Visionary Nexus Windows Companion is running. ${detail}`)
      }
      return
    }

    if (['pause', 'stop', 'resume', 'next', 'previous'].includes(action) && destination === 'website') {
      speakText('I cannot verify playback controls in an external music website yet. Use the player controls.')
      return
    }

    if (destination === 'website' && ['play', 'search', 'open'].includes(action)) {
      const url = query
        ? 'https://www.youtube.com/results?search_query=' + encodeURIComponent(query)
        : 'https://www.youtube.com/'
      if (!openNamedYouTubeWindow(url)) {
        speakText('The YouTube tab was blocked. Allow pop-ups for Visionary Nexus and try again.')
      }
      return
    }

    setActiveTab('music')
    publishMusicCommand({
      activeTab: 'music',
      provider: 'youtube',
      source: 'voice',
      intent: 'music',
      action,
      query,
      text,
    })
  }

  if (window.location.pathname === '/download') {
    return <DownloadPage />
  }

  if (!authReady) {
    return <div className="min-h-screen bg-[#050c08]" aria-label="Restoring session" />
  }

  if (showIntro) {
    return <IntroSplash onComplete={() => setShowIntro(false)} userName={authenticated ? displayName : undefined} userId={authenticated ? storedUser?.id : undefined} avatarUrl={authenticated ? avatarUrl : null} />
  }

  if (!authenticated && showAuth) {
    return <AuthScreen onAuthenticated={() => {
      setAuthenticated(true)
      setShowIntro(false)
      setShowAuth(false)
      setShowLanding(false)
    }} />
  }

  if (!authenticated || showLanding) {
    return <MininLanding enterDashboard={() => {
      const hasSavedSession = Boolean(getToken() && getStoredUser())
      if (authenticated || hasSavedSession) {
        setAuthenticated(true)
        setShowAuth(false)
        setShowLanding(false)
      } else {
        setShowAuth(true)
      }
    }} />
  }

  return (
    <div className="ems-shell">
      <aside className="sidebar">
        <div className="side-logo">
          <button className="brand compact" type="button" onClick={() => setShowLanding(true)} aria-label="Minin home">
            <img src="/minin-wordmark.png" alt="Minin" />
          </button>
        </div>
        <nav aria-label="Application navigation">
          {tabs.map(({ id, label, Icon }) => {
            const isActive = activeTab === id
            return (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                title={label}
                className={isActive ? 'active' : ''}
              >
                <Icon />
                <span>{label}</span>
              </button>
            )
          })}
        </nav>

        <div className="sidebar-bottom">
          <button type="button" onClick={() => setActiveTab('settings')}>
            {avatarUrl ? <img className="avatar mini" src={avatarUrl} alt="" /> : <span className="avatar mini">{userInitialsText}</span>}
            <span>
              <b>{displayName}</b>
              <small>Personal profile · VN-{storedUser?.id ?? 'GUEST'}</small>
            </span>
            <span className="profile-arrow">›</span>
          </button>
          <button className="back-button" type="button" onClick={() => setShowLanding(true)}>
            <span aria-hidden="true">←</span><span>Back to Minin</span>
          </button>
          <a href="https://minin-downloads.vercel.app" className="download-link" target="_blank" rel="noopener noreferrer">
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v3h16v-3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            DOWNLOAD COMPANION
          </a>
        </div>
      </aside>

      <section className="dashboard-stage">
        <header className="dash-header">
          <div>
            <small>MININ / EMS</small>
            <h1>{tabLabels[activeTab]}</h1>
          </div>
          <div className="header-tools">
            <span className="device-pill"><i />{status.glassesOnline > 0 ? 'MININ ONE' : 'NO DEVICE'}</span>
            <button type="button" aria-label="Notifications" onClick={() => setActiveTab('notifications')}><BellIcon /></button>
            {avatarUrl ? <img className="avatar mini" src={avatarUrl} alt="" /> : <span className="avatar mini">{userInitialsText}</span>}
          </div>
        </header>
        <VoiceControl onCommand={async (spoken) => {
          const stopRequest = /^(?:(?:visionary nexus|please stop|pls stop|stop|stop speaking|stop talking|stop telling me(?: through (?:the )?speaker)?|stop reading|stop narration|be quiet|quiet|silence|no more|no more audio|no more speaking|no more talking|mute (?:the )?voice|don't speak|do not speak|don't talk|do not talk|i don't hear no more|i don't hear any more|i do not hear any more|i don't want to hear any more|i don't want to hear anymore|i don't need audio|i don't want audio|that's enough|enough)(?:\s+(?:now|please|anymore|any more))?)$/i.test(spoken.trim())
          if (stopRequest) {
            stopSpeaking()
            return
          }
          const calculation = quickCalculation(spoken)
          if (calculation) {
            speakText(calculation)
            return
          }
          const callIntent = parseCallIntent(spoken)
          if (callIntent) {
            setPendingCallRequest(callIntent)
            setActiveTab('calling')
            speakText(`Opening the ${callIntent.channel === 'whatsapp' ? 'WhatsApp' : 'phone'} calling flow for ${callIntent.recipient}.`)
            return
          }
          const whatsappMessage = parseWhatsAppMessageIntent(spoken)
          if (whatsappMessage) {
            setPendingWhatsAppDraft(whatsappMessage)
            setActiveTab('calling')
            speakText(whatsappMessage.message
              ? 'Opening WhatsApp for ' + whatsappMessage.recipient + '. Review the message and press Send.'
              : 'Opening the WhatsApp chat for ' + whatsappMessage.recipient + '.')
            return
          }
          let pendingGame = ''
          try { pendingGame = localStorage.getItem('visionary-pending-game') || '' } catch { /* storage may be disabled */ }
          if (pendingGame && /^(?:on my phone|on phone|mobile|phone)$/i.test(spoken.trim())) {
            try { localStorage.removeItem('visionary-pending-game') } catch { /* storage may be disabled */ }
            speakText('Android game launching is not connected in this local Windows-first build yet. I have not launched another app.')
            return
          }
          if (pendingGame && /^(?:in chat|here|chat|not on phone|play it here|you decide|your choice|choose for me)$/i.test(spoken.trim())) {
            setActiveTab('ai')
            setPendingVoiceCommand('in chat')
            return
          }
          const gameMatch = spoken.trim().match(/^(?:(?:hey|okay|ok)\s+)?(?:vision(?:ary nexus)?[,: ]*)?(?:please\s+)?(?:play|start|launch)(?:\s+(?:a|the))?\s+(?:game of\s+)?(chess|sudoku|snake|solitaire|checkers|wordle|tetris|twenty questions)(?:\s+game)?[.!?]*$/i)
          if (gameMatch) {
            try { localStorage.setItem('visionary-pending-game', gameMatch[1].toLowerCase()) } catch { /* storage may be disabled */ }
            speakText('Do you want to play ' + gameMatch[1] + ' on your connected Android phone, or play an AI-led text game here in Visionary Nexus chat?')
            return
          }
          const directYouTubeOpen = /^(?:(?:open|launch|go to)\s+)?(?:yt|youtub|youtube)(?:\s+website)?$/i.test(spoken.trim())
          if (directYouTubeOpen) {
            routeVoiceMusic('open', '', spoken)
            return
          }
          // Explicit website targets take priority over generic music/video intent.
          // This applies to any domain, not just neal.fun.
          const explicitWebsiteActivity = spoken.trim().match(/^(?:(?:hey|okay|ok) +)?(?:i +)?(?:want +to +)?(?:please +)?(?:play|start|launch|open) +(.+?) +(?:on|at) +((?:https?:[/][/])?(?:www[.])?[a-z0-9-]+(?:[.][a-z]{2,})+(?:[/][^ ]*)?)[.!?]*$/i)
          if (explicitWebsiteActivity) {
            const activity = explicitWebsiteActivity[1].trim()
            const website = explicitWebsiteActivity[2].replace(/[.!?]+$/, '')
            const baseUrl = new URL(/^https?:\/\//i.test(website) ? website : 'https://' + website)
            const activitySlug = activity.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
            const directTarget = baseUrl.pathname !== '/' ? baseUrl.toString() : new URL('/' + activitySlug + '/', baseUrl.origin).toString()
            const direct = await executeUniversalAppCommand('open ' + directTarget, activity)
            const directEvidence = direct.websiteInspection
              ? [direct.websiteInspection.title, ...direct.websiteInspection.visible_text, ...direct.websiteInspection.controls.map(control => control.name)].join(' ').toLowerCase()
              : ''
            const activityWords = activity.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(word => word.length > 2)
            const directMatch = activityWords.length > 0 && activityWords.every(word => directEvidence.includes(word))
            if (direct.handled && directMatch) {
              speakText((direct.message || ('Opened ' + website + '.')) + ' The requested activity page is open.')
              return
            }
            const root = await executeUniversalAppCommand('open ' + website)
            if (!root.handled || !/opened /i.test(root.message || '')) {
              speakText(root.message || direct.message || 'I could not open the requested website.')
              return
            }
            const aiSelected = await executeAiWindowsAgent('play ' + activity)
            if (aiSelected.handled) {
              speakText((root.message || ('Opened ' + website + '.')) + ' ' + (aiSelected.message || 'The AI Windows agent handled the request.'))
              return
            }
            const selected = await executeWindowsUiCommand('play ' + activity)
            speakText((root.message || ('Opened ' + website + '.')) + ' ' + (selected.message || 'I could not verify that the requested activity opened.'))
            return
          }
          const musicCommand = parseMusicCommand(spoken)
          if (musicCommand) {
            routeVoiceMusic(musicCommand.action, musicCommand.query, spoken)
            return
          }
          const preferenceMatch = spoken.match(/^(?:please\s+)?(?:use|prefer|set)\s+(.+?)\s+(?:as|for)\s+(music|video|browser|maps|messaging|games|productivity)(?:\s+app)?[.!?]*$/i)
          if (preferenceMatch) {
            const categories: Record<string, AppCategory> = { music: 'music', video: 'video', browser: 'browser', maps: 'maps', messaging: 'messaging', games: 'games', productivity: 'productivity' }
            const category = categories[preferenceMatch[2].toLowerCase()]
            setPreferredApp(category, preferenceMatch[1].trim())
            speakText('Saved ' + preferenceMatch[1].trim() + ' as your preferred ' + category + ' app.')
            return
          }
          const aiWindowsAction = await executeAiWindowsAgent(spoken)
          if (aiWindowsAction.handled) {
            speakText(aiWindowsAction.message || 'The AI Windows agent handled the request.')
            return
          }
          const windowsAction = await executeWindowsUiCommand(spoken)
          if (windowsAction.handled) {
            speakText(windowsAction.message || 'The Windows action was handled.')
            return
          }
          const universalAction = await executeUniversalAppCommand(spoken)
          if (universalAction.handled) {
            speakText(universalAction.message || 'I handled that app request.')
            return
          }
          try {
            const response = await apiFetch('/api/intent/classify', {
              method: 'POST',
              body: JSON.stringify({
                message: spoken,
                context: { active_tab: activeTab },
                app_knowledge: getUniversalAppContext(),
              }),
            })
            const intent = await readJson<{
              intent?: string
              action?: string
              destination?: string
              query?: string
              polished_text?: string
              recipient?: string
              message_text?: string
            }>(response)
            const routedIntent = (intent?.intent || 'general').toLowerCase()
            const polished = intent?.polished_text?.trim() || spoken
            if (routedIntent === 'music') {
              const action = (['play', 'search', 'open', 'pause', 'stop', 'resume', 'next', 'previous'].includes(String(intent?.action))
                ? intent?.action as MusicCommandAction
                : 'play')
              routeVoiceMusic(action, intent?.query || '', polished)
              return
            }
            if (routedIntent === 'whatsapp') {
              setPendingWhatsAppDraft({ recipient: intent?.recipient || '', message: intent?.message_text || '' })
              setActiveTab('calling')
              speakText(intent?.recipient && intent?.message_text
                ? `Preparing a WhatsApp message to ${intent.recipient}. Review it and open WhatsApp to send.`
                : 'Open WhatsApp to choose the recipient and complete the message.')
              return
            }
            if (routedIntent === 'navigation' && intent?.destination) {
              speakText(`Getting directions to ${intent.destination}.`)
              window.open('https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(intent.destination), '_blank', 'noopener,noreferrer')
              return
            }
            if (routedIntent === 'weather') {
              setActiveTab('ai')
              setPendingVoiceCommand(polished)
              return
            }
            const intentTabs: Partial<Record<string, Tab>> = {
              vision: 'vision',
              audio: 'ai',
              dashboard: 'dashboard',
              ai: 'ai',
              notifications: 'notifications',
              device: 'device',
              settings: 'settings',
            }
            const destinationTab = intentTabs[routedIntent]
            const explicitAiNavigation = /^(?:open|show|switch to|go to)\s+(?:the\s+)?(?:ai|assistant|audio)(?:\s+(?:assistant|tab))?$/i.test(spoken.trim())
            if (destinationTab && routedIntent !== 'general' && (!['ai', 'audio'].includes(routedIntent) || explicitAiNavigation)) {
              speakText(`Opening ${routedIntent}.`)
              setActiveTab(destinationTab)
              if (routedIntent === 'vision') {
                window.dispatchEvent(new CustomEvent('visionary:vision-command', { detail: { text: polished, action: intent?.action || 'analyze' } }))
              }
              return
            }
            setPendingVoiceCommand(polished)
          } catch (error) {
            console.warn('AI voice understanding unavailable; forwarding speech to the AI Assistant.', error)
            speakText('I could not classify that request. I will answer without changing your tab.')
            setPendingVoiceCommand(spoken)
          }
        }} />
        <div className="dashboard-content vn-content">
          {activeTab === 'dashboard' && <MininDashboardHome setActiveTab={setActiveTab} displayName={displayName} backendOnline={status.backend} glassesOnline={status.glassesOnline} aiProvider={status.aiProvider} />}
          <div style={{ display: activeTab === 'ai' ? 'block' : 'none' }} aria-hidden={activeTab !== 'ai'}>
            <AIAssistant
              onNavigate={(destination) => { window.open('https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(destination), '_blank', 'noopener,noreferrer') }}
            />
          </div>
          {activeTab === 'vision' && <Vision />}
          {/* Keep Music mounted while other tabs are open so playback and playlist editing continue. */}
          <div style={{ display: activeTab === 'music' ? 'block' : 'none' }} aria-hidden={activeTab !== 'music'}>
            <Music />
          </div>
          {activeTab === 'weather' && <Weather />}
          {activeTab === 'nav' && <Navigation initialDestination={navigationDestination} />}
          {activeTab === 'notifications' && <Notifications />}
          {activeTab === 'calling' && (
            <Calling initialRequest={pendingCallRequest} onRequestConsumed={consumeCallRequest} />
          )}
          {activeTab === 'device' && <Device />}
          {activeTab === 'settings' && <Settings onSignOut={() => {
            setSession(null, null)
            setAuthenticated(false)
            setShowIntro(false)
            setShowAuth(true)
            setShowLanding(false)
            setActiveTab('dashboard')
            window.history.replaceState({}, document.title, '/')
          }} />}
        </div>
        <nav className="mobile-tabs" aria-label="Application navigation">
          {tabs.map(({ id, label, Icon }) => (
            <button className={activeTab === id ? 'active' : ''} onClick={() => setActiveTab(id)} key={id}>
              <Icon /><span>{label === 'AI Assistant' ? 'Assistant' : label}</span>
            </button>
          ))}
        </nav>
      </section>

    </div>
  )
}
