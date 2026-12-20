import { useEffect, useState } from 'react'
import CapabilityHub from './CapabilityHub'
import { apiFetch, getSessionApiUrl, getStoredUser, getToken, readJson, setSession } from '../../services/api'
import { isSupportedMusicProvider, normalizePreference } from '../../services/preferences'
import { getCompanionAutomationHealth, getCompanionServiceHealth, getCompanionLoopbackPermissionState, inspectCompanionBrowserPage, setCompanionChromeProfile, setCompanionChromeProfileException, removeCompanionChromeProfileException, type CompanionAutomationHealth } from '../../services/companion'

function Toggle({
  value,
  onChange,
  color = '#42d99a',
}: {
  value: boolean
  onChange: (v: boolean) => void
  color?: string
}) {
  return (
    <button
      onClick={() => onChange(!value)}
      className="vn-setting-toggle w-11 h-6 rounded-full relative transition-all duration-300 flex-shrink-0"
      style={{
        background: value ? `${color}40` : 'rgba(66,217,154,0.12)',
      }}
    >
      <div
        className="absolute top-0.5 w-5 h-5 rounded-full transition-all duration-300"
        style={{
          left: value ? 'calc(100% - 22px)' : '2px',
          background: value ? color : '#527b65',
          boxShadow: value ? `0 0 10px ${color}80` : 'none',
        }}
      />
    </button>
  )
}

function Select({
  options,
  value,
  onChange,
}: {
  options: string[]
  value: string
  onChange: (v: string) => void
}) {
  return (
    <select
      value={value}
      onChange={e => onChange(e.target.value)}
      className="vn-setting-select outline-none font-mono text-xs"
      style={{ background: '#10291b', color: '#d8f0e1' }}
    >
      {options.map(o => (
        <option
          key={o}
          value={o}
          style={{ background: '#0a1b12', color: '#d8f0e1' }}
        >
          {o}
        </option>
      ))}
    </select>
  )
}

function Slider({
  value,
  onChange,
  min = 0,
  max = 100,
  color = '#00e5ff',
}: {
  value: number
  onChange: (v: number) => void
  min?: number
  max?: number
  color?: string
}) {
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={e => onChange(Number(e.target.value))}
        className="flex-1"
        style={{ accentColor: color }}
      />

      <span
        className="font-mono text-xs w-8 text-right"
        style={{ color }}
      >
        {value}
      </span>
    </div>
  )
}

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <div className="glass vn-settings-card rounded-2xl p-5">
      <div
        className="vn-settings-section-title font-display text-xs tracking-widest uppercase mb-5"
        style={{
          borderBottom: '1px solid rgba(255,255,255,0.06)',
          paddingBottom: '12px',
        }}
      >
        {title}
      </div>

      <div className="vn-settings-section-body space-y-4">
        {children}
      </div>
    </div>
  )
}

function SettingRow({
  label,
  description,
  children,
}: {
  label: string
  description?: string
  children: React.ReactNode
}) {
  return (
    <div className="vn-setting-row flex items-center justify-between gap-4">
      <div className="flex-1 min-w-0">
        <div className="font-mono text-xs text-white/80">
          {label}
        </div>

        {description && (
          <div className="font-mono text-[10px] text-white/30 mt-0.5">
            {description}
          </div>
        )}
      </div>

      <div className="vn-setting-control flex-shrink-0">
        {children}
      </div>
    </div>
  )
}

export default function Settings({ onSignOut }: { onSignOut?: () => void }) {
  const [profileName, setProfileName] = useState(() => getStoredUser()?.display_name || '')
  const [profileSaving, setProfileSaving] = useState(false)
  const [profileStatus, setProfileStatus] = useState('')

  const saveProfileName = async () => {
    const cleanName = profileName.trim()
    if (!cleanName) {
      setProfileStatus('Enter a name before saving.')
      return
    }
    const token = getToken()
    if (!token) {
      setProfileStatus('Sign in to edit your profile name.')
      return
    }
    setProfileSaving(true)
    setProfileStatus('Saving…')
    try {
      const response = await apiFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ display_name: cleanName }),
      })
      const saved = await readJson<{ user?: { id: number; email: string; display_name: string | null }; detail?: string }>(response)
      if (!response.ok || !saved?.user) throw new Error(saved?.detail || 'Could not save your profile name.')
      setSession(token, saved.user, getSessionApiUrl())
      setProfileName(saved.user.display_name || '')
      setProfileStatus('Name saved.')
      window.dispatchEvent(new Event('minin:profile-updated'))
    } catch (error) {
      setProfileStatus(error instanceof Error ? error.message : 'Could not save your profile name.')
    } finally {
      setProfileSaving(false)
    }
  }

  // =========================
  // AI
  // =========================

  const [aiProvider, setAiProvider] = useState('Groq')
  const [aiModel, setAiModel] = useState('Llama')
  const [aiTemp, setAiTemp] = useState(72)
  const [aiContext, setAiContext] = useState(4096)
  const [streamResponse, setStreamResponse] = useState(true)
  const [voiceResponse, setVoiceResponse] = useState(true)
  const [autoAnalyze, setAutoAnalyze] = useState(false)

  // =========================
  // CAMERA
  // =========================

  const [camResolution, setCamResolution] = useState('1920×1080')
  const [camFps, setCamFps] = useState('30fps')
  const [camHDR, setCamHDR] = useState(true)
  const [camNight, setCamNight] = useState(false)
  const [camBrightness, setCamBrightness] = useState(55)
  const [camContrast, setCamContrast] = useState(60)

  // =========================
  // MICROPHONE
  // =========================

  const [micGain, setMicGain] = useState(70)
  const [micNoise, setMicNoise] = useState(true)
  const [micEcho, setMicEcho] = useState(true)
  const [wakeWord, setWakeWord] = useState('Vision')
  const [wakeSensitivity, setWakeSensitivity] = useState('high')
  const [wakeSource, setWakeSource] = useState('auto')
  const [wakeSaved, setWakeSaved] = useState(false)
  const [wakeSaveError, setWakeSaveError] = useState('')

  // =========================
  // SPEAKER
  // =========================

  const [speakerVolume, setSpeakerVolume] = useState(72)
  const [tts, setTts] = useState('Neural-en-US')
  const [speakerEQ, setSpeakerEQ] = useState(false)

  // =========================
  // NETWORK
  // =========================

  const [wifiSSID] = useState('SG-Network-5G')
  const [autoConnect, setAutoConnect] = useState(true)
  const [cloudSync, setCloudSync] = useState(true)
  const [apiEndpoint, setApiEndpoint] = useState(
    'http://192.168.1.100:8000'
  )

  // =========================
  // APPEARANCE
  // =========================

  const [theme, setTheme] = useState('Orion Dark')
  const [accentColor, setAccentColor] = useState('Soft Mint')
  const [animations, setAnimations] = useState(true)
  const [hud, setHud] = useState(true)
  const [blur, setBlur] = useState(true)

  // User-defined function-to-app preferences are stored in the backend database and mirrored locally for offline use.
  const [preferences, setPreferences] = useState<{ id: string; category: string; value: string }[]>(() => {
    const defaults = [{ id: 'calling-default', category: 'Calling', value: 'Phone + WhatsApp' }]
    try {
      const saved = JSON.parse(localStorage.getItem('visionary-preferences') || 'null')
      const rows = Array.isArray(saved?.rows) ? saved.rows : []
      // These are built-in behaviors, not user-selectable app preferences.
      const cleaned = rows.filter((row: { category?: string }) =>
        !['weather', 'navigation', 'maps'].includes(String(row.category || '').trim().toLowerCase()))
      const hasCalling = cleaned.some((row: { category?: string }) =>
        String(row.category || '').trim().toLowerCase() === 'calling')
      return hasCalling ? cleaned : [...cleaned, ...defaults]
    } catch {
      return defaults
    }
  })
  const [preferenceSaveStatus, setPreferenceSaveStatus] = useState('')

  const [automationHealth, setAutomationHealth] = useState<CompanionAutomationHealth | null>(null)
  const [automationStatus, setAutomationStatus] = useState('Checking local automation engines…')
  const [automationBusy, setAutomationBusy] = useState(false)
  const [browserInspection, setBrowserInspection] = useState('')
  const [chromeProfileDirectory, setChromeProfileDirectory] = useState('')
  const [chromeProfileStatus, setChromeProfileStatus] = useState('')
  const [chromeExceptionDomain, setChromeExceptionDomain] = useState('')
  const [chromeExceptionProfile, setChromeExceptionProfile] = useState('')


  const refreshAutomationHealth = async () => {
    const permission = await getCompanionLoopbackPermissionState()
    if (permission === 'denied') {
      setAutomationStatus('Chrome is blocking Loopback network access. Open Site settings for heyminin.vercel.app and allow Apps on device / Loopback network, then test again.')
      return
    }
    setAutomationBusy(true)
    setAutomationStatus(permission === 'prompt'
      ? 'Requesting browser permission to connect to Minin on this PC…'
      : 'Checking Playwright and Windows UI Automation…')
    try {
      const service = await getCompanionServiceHealth()
      if (!service?.success) throw new Error('Minin Desktop is open, but its local automation service is not ready. Restart Minin Desktop and test again.')
      const health = await getCompanionAutomationHealth()
      setAutomationHealth(health)
      setChromeProfileDirectory(health.browser_setup?.preferred_profile_directory || '')
      setChromeExceptionProfile(health.browser_setup?.preferred_profile_directory || health.browser_setup?.profiles?.[0]?.directory || '')
      const browserReady = health.browser?.installed === true
      const desktopReady = health.desktop_uia_available === true
      const browserConnected = health.browser?.connected === true
      setAutomationStatus(
        browserReady && desktopReady
          ? browserConnected
            ? 'Minin Desktop Automation is connected. The Playwright browser session is connected, and Windows UI Automation is available.'
            : 'Minin Desktop Automation is connected. Playwright is installed and ready on demand; it starts a managed browser session when a browser action needs it. Windows UI Automation is available.'
          : [
              browserReady ? '' : 'Playwright browser runtime is unavailable.',
              desktopReady ? '' : 'PyWinAuto unavailable: ' + String(health.desktop_uia?.error || 'Windows UI Automation could not initialize.'),
            ].filter(Boolean).join(' ')
      )
    } catch (error) {
      setAutomationHealth(null)
      setAutomationStatus(error instanceof Error && error.message.includes('127.0.0.1:8765')
        ? 'This website needs Minin Desktop running on this same Windows PC. Open Minin Desktop, wait a few seconds, allow Apps on device / Loopback network for heyminin.vercel.app in Chrome, then select Test connection.'
        : error instanceof Error ? error.message : 'Minin Desktop Automation is not reachable.')
    } finally {
      setAutomationBusy(false)
    }
  }

  const saveChromeProfile = async (profileDirectory: string) => {
    if (!profileDirectory) return
    setChromeProfileDirectory(profileDirectory)
    setChromeProfileStatus('Saving Chrome profile…')
    try {
      const saved = await setCompanionChromeProfile(profileDirectory)
      if (!saved?.success) throw new Error(saved?.error || 'Could not save the Chrome profile.')
      const selectedDirectory = String(saved.profile_directory || profileDirectory)
      setChromeProfileDirectory(selectedDirectory)
      setAutomationHealth(current => current ? {
        ...current,
        browser_setup: current.browser_setup ? {
          ...current.browser_setup,
          preferred_profile: String(saved.profile_name || current.browser_setup.preferred_profile || ''),
          preferred_profile_directory: selectedDirectory,
          profiles: current.browser_setup.profiles?.map(profile => ({
            ...profile,
            selected: profile.directory === selectedDirectory,
          })),
        } : current.browser_setup,
      } : current)
      setChromeProfileStatus('Saved. New website launches will use this Chrome profile.')
    } catch (error) {
      setChromeProfileStatus(error instanceof Error ? error.message : 'Could not save the Chrome profile.')
    }
  }

  const saveChromeProfileException = async () => {
    const domain = chromeExceptionDomain.trim()
    if (!domain || !chromeExceptionProfile) {
      setChromeProfileStatus('Enter a website domain and choose a Chrome profile.')
      return
    }
    setChromeProfileStatus('Saving website exception…')
    try {
      const saved = await setCompanionChromeProfileException(domain, chromeExceptionProfile)
      if (!saved?.success || !saved.domain) throw new Error(saved?.error || 'Could not save the website exception.')
      const exception = {
        domain: saved.domain,
        profile_directory: String(saved.profile_directory || chromeExceptionProfile),
        profile_name: String(saved.profile_name || chromeExceptionProfile),
      }
      setAutomationHealth(current => current?.browser_setup ? ({
        ...current,
        browser_setup: {
          ...current.browser_setup,
          site_exceptions: [
            ...(current.browser_setup.site_exceptions || []).filter(item => item.domain !== exception.domain),
            exception,
          ].sort((a, b) => a.domain.localeCompare(b.domain)),
        },
      }) : current)
      setChromeExceptionDomain('')
      setChromeProfileStatus(exception.domain + ' will open in ' + exception.profile_name + '.')
    } catch (error) {
      setChromeProfileStatus(error instanceof Error ? error.message : 'Could not save the website exception.')
    }
  }

  const deleteChromeProfileException = async (domain: string) => {
    setChromeProfileStatus('Removing website exception…')
    try {
      const result = await removeCompanionChromeProfileException(domain)
      if (!result?.success) throw new Error(result?.error || 'Could not remove the website exception.')
      setAutomationHealth(current => current?.browser_setup ? ({
        ...current,
        browser_setup: {
          ...current.browser_setup,
          site_exceptions: (current.browser_setup.site_exceptions || []).filter(item => item.domain !== domain),
        },
      }) : current)
      setChromeProfileStatus('Removed the ' + domain + ' profile exception.')
    } catch (error) {
      setChromeProfileStatus(error instanceof Error ? error.message : 'Could not remove the website exception.')
    }
  }

  const inspectAutomationBrowser = async () => {
    setAutomationBusy(true)
    setBrowserInspection('Inspecting the active Chromium page…')
    try {
      const page = await inspectCompanionBrowserPage()
      if (!page?.success) throw new Error(page?.error || 'No active browser page could be inspected.')
      const title = String(page.title || 'Active browser page')
      const controls = Array.isArray(page.controls) ? page.controls.length : 0
      setBrowserInspection(title + ' — ' + controls + ' controls detected.')
    } catch (error) {
      setBrowserInspection(error instanceof Error ? error.message : 'Browser inspection failed.')
    } finally {
      setAutomationBusy(false)
    }
  }

  useEffect(() => {
    let active = true
    void getCompanionLoopbackPermissionState().then(permission => {
      if (!active) return
      if (permission === 'granted') {
        void refreshAutomationHealth()
      } else if (permission === 'denied') {
        setAutomationStatus('Chrome is blocking Loopback network access. Open Site settings for heyminin.vercel.app and allow Apps on device / Loopback network.')
      } else {
        setAutomationStatus('Click Test connection to let Chrome ask whether heyminin.vercel.app may connect to Minin on this PC.')
      }
    })
    return () => { active = false }
  }, [])

  // Load preferences from the backend database first; browser storage is the offline fallback.
  useEffect(() => {
    let active = true
    const loadPersonalPreferences = async () => {
      try {
        const response = await apiFetch('/api/settings/preferences')
        if (!response.ok) throw new Error('Backend preference read failed')
        const saved = await readJson<{ rows?: { id: string; category: string; value: string }[] }>(response)
        if (active && Array.isArray(saved?.rows) && saved.rows.length) {
          setPreferences(saved.rows)
          try { localStorage.setItem('visionary-preferences', JSON.stringify({ rows: saved.rows })) } catch { /* backend remains authoritative */ }
        }
      } catch { /* Keep browser-cached preferences when the backend is offline. */ }
    }
    void loadPersonalPreferences()
    return () => { active = false }
  }, [])

  // Save to the backend database, then mirror locally for fast startup/offline use.
  const savePersonalPreferences = async () => {
    const cleaned = preferences
      .map(row => ({ ...row, category: row.category.trim(), value: row.value.trim() }))
      .filter(row => row.category && row.value)
    const musicPreference = cleaned.find(row => normalizePreference(row.category, 'category') === 'Music')
    if (musicPreference && !isSupportedMusicProvider(musicPreference.value)) {
      setPreferenceSaveStatus('Enter a music provider such as Spotify, YouTube Music, Apple Music, or SoundCloud. A general website like neal.fun is not a music provider.')
      return
    }
    if (musicPreference) musicPreference.value = normalizePreference(musicPreference.value, 'value')
    setPreferenceSaveStatus('Saving…')
    const payload = JSON.stringify({ rows: cleaned })
    try {
      const response = await apiFetch('/api/settings/preferences', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: payload,
      })
      if (!response.ok) throw new Error('Backend rejected the preferences')
      const saved = await readJson<{ rows?: typeof cleaned; saved?: boolean }>(response)
      if (!saved?.saved || JSON.stringify(saved.rows || []) !== JSON.stringify(cleaned)) {
        throw new Error('Backend did not confirm the exact saved rows')
      }
      const universalRaw = localStorage.getItem('visionary-universal-app-control-v1')
      const universal = universalRaw ? JSON.parse(universalRaw) : { version: 1, preferences: {}, apps: {} }
      const appPreferences = { ...(universal.preferences || {}) }
      for (const row of cleaned) {
        const category = row.category.toLowerCase()
        if (['music', 'video', 'browser', 'messaging', 'games', 'productivity'].includes(category)) appPreferences[category] = row.value
        if (category === 'navigation' || category === 'maps') appPreferences.maps = 'Google Maps'
      }
      localStorage.setItem('visionary-preferences', payload)
      localStorage.setItem('visionary-universal-app-control-v1', JSON.stringify({ ...universal, version: 1, preferences: appPreferences }))
      localStorage.setItem('visionary-player-destination', 'website')
      setPreferences(cleaned)
      window.dispatchEvent(new CustomEvent('visionary:preferences-updated', { detail: { rows: cleaned, destination: 'website' } }))
      window.dispatchEvent(new CustomEvent('visionary:universal-preferences-updated', { detail: { preferences: appPreferences } }))
      setPreferenceSaveStatus('Saved to Minin database and verified')
    } catch (error) {
      try {
        localStorage.setItem('visionary-preferences', payload)
        setPreferenceSaveStatus('Backend unavailable — saved on this browser only')
      } catch {
        setPreferenceSaveStatus('Save failed: backend and browser storage are unavailable')
      }
    }
  }

  const updatePreference = (id: string, field: 'category' | 'value', value: string) => {
    setPreferences(rows => rows.map(row => row.id === id ? { ...row, [field]: value } : row))
    setPreferenceSaveStatus('Unsaved changes')
  }
  // =========================
  // AI CONNECTION
  // =========================

  useEffect(() => {
    const loadWakeSettings = async () => {
      try {
        const response = await apiFetch('/api/settings')
        if (!response.ok) throw new Error('Could not load wake settings')
        const saved = await readJson<{ wake_word?: string; wake_word_sensitivity?: string; wake_word_source?: string }>(response)
        if (saved?.wake_word) setWakeWord(saved.wake_word)
        if (saved?.wake_word_sensitivity) setWakeSensitivity(saved.wake_word_sensitivity)
        if (saved?.wake_word_source) setWakeSource(saved.wake_word_source)
      } catch {
        try {
          const saved = JSON.parse(localStorage.getItem('visionary-wake-settings') || '{}')
          if (saved.wake_word) setWakeWord(saved.wake_word)
          if (saved.wake_word_sensitivity) setWakeSensitivity(saved.wake_word_sensitivity)
          if (saved.wake_word_source) setWakeSource(saved.wake_word_source)
        } catch { /* keep defaults */ }
      }
    }
    void loadWakeSettings()
  }, [])

  const saveWakeSettings = async () => {
    const phrase = wakeWord.trim().split(' ').filter(Boolean).join(' ')
    if (!phrase || phrase.length > 100) {
      setWakeSaveError('Enter a phrase between 1 and 100 characters.')
      return
    }
    const settings = { wake_word: phrase, wake_word_sensitivity: wakeSensitivity, wake_word_source: wakeSource }
    setWakeSaveError('')
    try {
      const response = await apiFetch('/api/settings', { method: 'PUT', body: JSON.stringify(settings) })
      if (!response.ok) throw new Error('Could not save wake settings')
      const saved = (await readJson<typeof settings>(response)) || settings
      localStorage.setItem('visionary-wake-settings', JSON.stringify(saved))
      setWakeWord(saved.wake_word)
      window.dispatchEvent(new CustomEvent('visionary:wake-settings-updated', { detail: saved }))
      setWakeSaved(true)
      window.setTimeout(() => setWakeSaved(false), 2200)
    } catch {
      localStorage.setItem('visionary-wake-settings', JSON.stringify(settings))
      window.dispatchEvent(new CustomEvent('visionary:wake-settings-updated', { detail: settings }))
      setWakeSaveError('Saved on this browser only; backend sync is unavailable.')
    }
  }

  const handleConnectAI = () => {
    if (aiProvider === 'Groq') {
      alert('Groq is ready to use.')
      return
    }

    alert(
      `${aiProvider} account connection will be configured next.`
    )
  }

  const saveGeneralSettings = () => {
    const value = { aiProvider, aiModel, aiTemp, aiContext, streamResponse, voiceResponse, autoAnalyze,
      camResolution, camFps, camHDR, camNight, camBrightness, camContrast, micGain, micNoise, micEcho,
      speakerVolume, tts, speakerEQ, autoConnect, cloudSync, apiEndpoint, theme, accentColor, animations, hud, blur }
    try { localStorage.setItem('visionary-ui-settings', JSON.stringify(value)) } catch { /* storage unavailable */ }
  }

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('visionary-ui-settings') || '{}')
      if (saved.aiProvider) setAiProvider(saved.aiProvider)
      if (saved.aiModel) setAiModel(saved.aiModel)
      if (typeof saved.aiTemp === 'number') setAiTemp(saved.aiTemp)
      if (typeof saved.aiContext === 'number') setAiContext(saved.aiContext)
      if (typeof saved.streamResponse === 'boolean') setStreamResponse(saved.streamResponse)
      if (typeof saved.voiceResponse === 'boolean') setVoiceResponse(saved.voiceResponse)
      if (typeof saved.autoAnalyze === 'boolean') setAutoAnalyze(saved.autoAnalyze)
      if (saved.camResolution) setCamResolution(saved.camResolution)
      if (saved.camFps) setCamFps(saved.camFps)
      if (typeof saved.camHDR === 'boolean') setCamHDR(saved.camHDR)
      if (typeof saved.camNight === 'boolean') setCamNight(saved.camNight)
      if (typeof saved.camBrightness === 'number') setCamBrightness(saved.camBrightness)
      if (typeof saved.camContrast === 'number') setCamContrast(saved.camContrast)
      if (typeof saved.micGain === 'number') setMicGain(saved.micGain)
      if (typeof saved.micNoise === 'boolean') setMicNoise(saved.micNoise)
      if (typeof saved.micEcho === 'boolean') setMicEcho(saved.micEcho)
      if (typeof saved.speakerVolume === 'number') setSpeakerVolume(saved.speakerVolume)
      if (saved.tts) setTts(saved.tts)
      if (typeof saved.speakerEQ === 'boolean') setSpeakerEQ(saved.speakerEQ)
      if (typeof saved.autoConnect === 'boolean') setAutoConnect(saved.autoConnect)
      if (typeof saved.cloudSync === 'boolean') setCloudSync(saved.cloudSync)
      if (saved.apiEndpoint) setApiEndpoint(saved.apiEndpoint)
      if (saved.theme) setTheme(saved.theme)
      if (saved.accentColor) setAccentColor(['Soft Mint', 'Emerald', 'Sage', 'Ice Green'].includes(saved.accentColor) ? saved.accentColor : 'Soft Mint')
      if (typeof saved.animations === 'boolean') setAnimations(saved.animations)
      if (typeof saved.hud === 'boolean') setHud(saved.hud)
      if (typeof saved.blur === 'boolean') setBlur(saved.blur)
    } catch { /* keep defaults */ }
  }, [])

  useEffect(() => {
    const palette: Record<string, { color: string; rgb: string }> = {
      'Soft Mint': { color: '#8be8c2', rgb: '139, 232, 194' },
      Emerald: { color: '#65d9a9', rgb: '101, 217, 169' },
      Sage: { color: '#a0d9b8', rgb: '160, 217, 184' },
      'Ice Green': { color: '#9ce9dc', rgb: '156, 233, 220' },
    }
    const selected = palette[accentColor] || palette['Soft Mint']
    document.documentElement.style.setProperty('--minin-accent', selected.color)
    document.documentElement.style.setProperty('--minin-accent-rgb', selected.rgb)
  }, [accentColor])

  useEffect(() => {
    const light = theme.toLowerCase().includes('light')
    document.documentElement.classList.toggle('vn-light-theme', light)
    document.documentElement.style.colorScheme = light ? 'light' : 'dark'
    try { localStorage.setItem('visionary-theme', light ? 'light' : 'dark') } catch { /* storage unavailable */ }
  }, [theme])

  const handleFactoryReset = () => {
    if (!window.confirm('Reset Minin app preferences and appearance to their defaults? Your account, conversations, contacts, device registration and backend data will not be deleted.')) return
    setAiProvider('Groq'); setAiModel('Llama'); setAiTemp(72); setAiContext(4096)
    setStreamResponse(true); setVoiceResponse(true); setAutoAnalyze(false)
    setCamResolution('1920×1080'); setCamFps('30fps'); setCamHDR(true); setCamNight(false)
    setCamBrightness(55); setCamContrast(60)
    setMicGain(70); setMicNoise(true); setMicEcho(true)
    setWakeWord('Vision'); setWakeSensitivity('high'); setWakeSource('auto')
    setSpeakerVolume(72); setTts('Neural-en-US'); setSpeakerEQ(false)
    setAutoConnect(true); setCloudSync(true); setApiEndpoint('http://192.168.1.100:8000')
    setTheme('Orion Dark'); setAccentColor('Soft Mint'); setAnimations(true); setHud(true); setBlur(true)
    setPreferences([{ id: 'calling-default', category: 'Calling', value: 'Phone + WhatsApp' }])
    try {
      localStorage.removeItem('visionary-ui-settings')
      localStorage.removeItem('visionary-wake-settings')
      localStorage.removeItem('visionary-preferences')
      localStorage.removeItem('visionary-player-destination')
      localStorage.setItem('visionary-theme', 'dark')
    } catch { /* storage unavailable */ }
    document.documentElement.classList.remove('vn-light-theme')
    document.documentElement.style.colorScheme = 'dark'
    window.dispatchEvent(new CustomEvent('visionary:wake-settings-updated', { detail: { wake_word: 'Vision', wake_word_sensitivity: 'high', wake_word_source: 'auto' } }))
  }

  return (
    <div className="p-4 md:p-6 space-y-5 max-w-5xl mx-auto vn-settings-reference">
      <Section title="Personal Preferences">
        <p className="font-mono text-[10px] leading-relaxed text-white/40">
          Set app choices for functions that need them. Music is controlled by your preferred music app, weather is answered by the AI assistant, Google Maps is the default navigation app, and Calling combines Phone + WhatsApp.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
          <span className="font-mono text-[10px] uppercase tracking-widest text-white/45">Function</span>
          <span className="font-mono text-[10px] uppercase tracking-widest text-white/45">App</span>
          <span className="hidden sm:block" />
        </div>
        {preferences.map(row => (
          <div key={row.id} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-center">
            <label className="min-w-0">
              <span className="sr-only">Function</span>
              <input aria-label="Function" value={row.category}
                onChange={event => updatePreference(row.id, 'category', event.target.value)}
                placeholder="Function, e.g. Calling"
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-xs text-white outline-none focus:border-white/40" />
            </label>
            <label className="min-w-0">
              <span className="sr-only">App</span>
              <input aria-label="App" value={row.value}
                onChange={event => updatePreference(row.id, 'value', event.target.value)}
                placeholder="App, e.g. Phone + WhatsApp"
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-xs text-white outline-none focus:border-white/40" />
            </label>
            <button type="button" aria-label="Remove preference"
              onClick={() => {
                setPreferences(rows => rows.filter(item => item.id !== row.id))
                setPreferenceSaveStatus('Unsaved changes')
              }}
              className="rounded-lg border border-white/10 px-3 py-2 font-mono text-xs text-white/50 hover:text-white">Remove</button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button"
            onClick={() => {
              setPreferences(rows => [...rows, { id: 'preference-' + Date.now(), category: '', value: '' }])
              setPreferenceSaveStatus('Unsaved changes')
            }}
            className="rounded-lg border border-white/20 px-4 py-2 font-mono text-xs text-white hover:bg-white/10">+ Add preference</button>
          <button type="button" onClick={savePersonalPreferences}
            className="rounded-lg bg-white px-4 py-2 font-mono text-xs font-semibold text-black hover:bg-white/90">Save preferences</button>
          {preferenceSaveStatus && <span role="status" className="font-mono text-[10px] text-white/60">{preferenceSaveStatus}</span>}
        </div>
        {preferences.some(row => normalizePreference(row.value, 'value') === 'YouTube') && (
          <p className="font-mono text-[10px] text-white/40">YouTube and YT always open the YouTube website. The built-in player is not used.</p>
        )}
      </Section>

      <CapabilityHub />

      <Section title="Minin Desktop Automation">
        <p className="font-mono text-[10px] leading-relaxed text-white/40">
          Minin Desktop Automation runs locally in the Minin Windows app. This website connects to that service to use your saved Chrome profile and Windows app controls. Playwright starts its managed browser session on demand; Windows UI Automation can inspect and control supported desktop windows.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
            <div className="font-mono text-[10px] uppercase tracking-widest text-white/45">Playwright · Browser</div>
            <div className="mt-2 font-mono text-xs text-white/80">
              {automationHealth?.browser?.connected ? 'Connected' : automationHealth?.browser?.installed ? 'Ready · starts on demand' : 'Unavailable'}
            </div>
            <div className="mt-1 font-mono text-[10px] text-white/35">{automationHealth?.browser?.browser || 'Chromium browser'} · managed Playwright session</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
            <div className="font-mono text-[10px] uppercase tracking-widest text-white/45">PyWinAuto · Windows UIA</div>
            <div className="mt-2 font-mono text-xs text-white/80">
              {automationHealth?.desktop_uia_available ? 'Available' : 'Unavailable'}
            </div>
            <div className="mt-1 font-mono text-[10px] text-white/35">Native Windows app controls via PyWinAuto</div>
          </div>
        </div>
        <SettingRow label="Chrome profile" description="Choose the default profile for sites Minin opens. Sign in yourself; Minin does not read passwords.">
          {automationHealth?.browser_setup?.profiles?.length ? (
            <select
              id="minin-chrome-profile"
              value={chromeProfileDirectory || automationHealth.browser_setup.preferred_profile_directory || ''}
              onChange={event => { void saveChromeProfile(event.target.value) }}
              disabled={automationBusy}
              className="vn-setting-select outline-none font-mono text-xs max-w-56"
              style={{ background: '#10291b', color: '#d8f0e1' }}
            >
              {automationHealth.browser_setup.profiles.map(profile => (
                <option key={profile.directory} value={profile.directory}>{profile.name}</option>
              ))}
            </select>
          ) : (
            <span className="font-mono text-[10px] text-amber-200/70">Connect this PC to load profiles</span>
          )}
        </SettingRow>
        <div className="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-3">
            <div className="font-mono text-[10px] uppercase tracking-widest text-white/55">Website profile exceptions</div>
            <p className="font-mono text-[10px] text-white/40">Choose a different Chrome profile for a specific website. Subdomains use the same exception.</p>
            {automationHealth?.browser_setup?.profiles?.length ? <>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              <input
                aria-label="Website domain"
                placeholder="youtube.com"
                value={chromeExceptionDomain}
                onChange={event => setChromeExceptionDomain(event.target.value)}
                className="min-w-0 rounded-lg border border-white/15 bg-transparent px-3 py-2 font-mono text-xs text-white outline-none"
              />
              <select
                aria-label="Chrome profile for website"
                value={chromeExceptionProfile}
                onChange={event => setChromeExceptionProfile(event.target.value)}
                className="min-w-0 rounded-lg border border-white/15 px-3 py-2 font-mono text-xs text-white outline-none"
                style={{ background: '#10291b' }}
              >
                {automationHealth.browser_setup.profiles.map(profile => (
                  <option key={profile.directory} value={profile.directory} style={{ background: '#0a1b12', color: '#d8f0e1' }}>{profile.name}</option>
                ))}
              </select>
              <button type="button" disabled={automationBusy || !chromeExceptionDomain.trim()} onClick={() => { void saveChromeProfileException() }}
                className="rounded-lg border border-emerald-300/30 px-3 py-2 font-mono text-xs text-emerald-200 hover:bg-emerald-300/10 disabled:opacity-40">
                Add exception
              </button>
            </div>
            {(automationHealth?.browser_setup?.site_exceptions || []).map(exception => (
              <div key={exception.domain} className="flex items-center justify-between gap-3 border-t border-white/10 pt-2">
                <div className="min-w-0">
                  <div className="font-mono text-xs text-white/80">{exception.domain}</div>
                  <div className="font-mono text-[10px] text-white/40">Opens in {exception.profile_name}</div>
                </div>
                <button type="button" disabled={automationBusy} onClick={() => { void deleteChromeProfileException(exception.domain) }}
                  className="rounded-lg border border-white/15 px-2 py-1 font-mono text-[10px] text-white/65 hover:bg-white/10 disabled:opacity-40">
                  Remove
                </button>
              </div>
            ))}
            </> : <p className="font-mono text-[10px] text-amber-200/70">{automationHealth ? 'The local automation service is connected, but it did not return any Chrome profiles. Check that Chrome is installed and try Test connection again.' : 'Chrome profiles are unavailable until the Minin automation service on this PC connects. Open Minin on this PC, then select Test connection.'}</p>}
          </div>
        {chromeProfileStatus && <p role="status" className="font-mono text-[10px] text-white/45">{chromeProfileStatus}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={automationBusy} onClick={() => { void refreshAutomationHealth() }}
            className="rounded-lg border border-white/20 px-4 py-2 font-mono text-xs text-white hover:bg-white/10 disabled:opacity-40">
            {automationBusy ? 'Checking…' : 'Test connection'}
          </button>
          <button type="button" disabled={automationBusy || !automationHealth?.success}
            onClick={() => { void inspectAutomationBrowser() }}
            className="rounded-lg border border-white/20 px-4 py-2 font-mono text-xs text-white hover:bg-white/10 disabled:opacity-40">
            Inspect active browser
          </button>
        </div>
        <p role="status" aria-live="polite" className="font-mono text-[10px] text-white/50">{automationStatus}</p>
        {browserInspection && <p role="status" className="font-mono text-[10px] text-white/40">{browserInspection}</p>}
      </Section>

      <Section title="AI Assistant">
        <SettingRow label="AI provider"><Select options={['Groq', 'OpenAI', 'Anthropic', 'Google']} value={aiProvider} onChange={setAiProvider} /></SettingRow>
        <SettingRow label="AI model"><Select options={['Llama', 'GPT', 'Claude', 'Gemini']} value={aiModel} onChange={setAiModel} /></SettingRow>
        <SettingRow label="Response creativity" description="Controls response variation"><Slider value={aiTemp} min={0} max={100} onChange={setAiTemp} color="#a3a3a3" /></SettingRow>
        <SettingRow label="Context length"><Select options={['2048', '4096', '8192', '16384', '32768']} value={String(aiContext)} onChange={value => setAiContext(Number(value))} /></SettingRow>
        <SettingRow label="Stream responses"><Toggle value={streamResponse} onChange={setStreamResponse} color="#a3a3a3" /></SettingRow>
        <SettingRow label="Voice responses"><Toggle value={voiceResponse} onChange={setVoiceResponse} color="#a3a3a3" /></SettingRow>
        <SettingRow label="Automatic vision analysis"><Toggle value={autoAnalyze} onChange={setAutoAnalyze} color="#a3a3a3" /></SettingRow>
        <button onClick={handleConnectAI} className="rounded-lg border border-white/15 px-4 py-2 font-mono text-xs text-white">Connect provider</button>
      </Section>

      <Section title="Camera">
        <SettingRow label="Resolution"><Select options={['1280×720', '1920×1080', '2560×1440']} value={camResolution} onChange={setCamResolution} /></SettingRow>
        <SettingRow label="Frame rate"><Select options={['24fps', '30fps', '60fps']} value={camFps} onChange={setCamFps} /></SettingRow>
        <SettingRow label="HDR"><Toggle value={camHDR} onChange={setCamHDR} color="#a3a3a3" /></SettingRow>
        <SettingRow label="Night mode"><Toggle value={camNight} onChange={setCamNight} color="#a3a3a3" /></SettingRow>
        <SettingRow label="Brightness"><Slider value={camBrightness} onChange={setCamBrightness} color="#a3a3a3" /></SettingRow>
        <SettingRow label="Contrast"><Slider value={camContrast} onChange={setCamContrast} color="#a3a3a3" /></SettingRow>
      </Section>

      <Section title="Microphone & Wake Word">
        <SettingRow label="Microphone gain"><Slider value={micGain} onChange={setMicGain} color="#a3a3a3" /></SettingRow>
        <SettingRow label="Noise reduction"><Toggle value={micNoise} onChange={setMicNoise} color="#a3a3a3" /></SettingRow>
        <SettingRow label="Echo cancellation"><Toggle value={micEcho} onChange={setMicEcho} color="#a3a3a3" /></SettingRow>
        <SettingRow label="Custom wake-up call" description="Change the phrase that activates Minin">
          <input value={wakeWord} onChange={event => setWakeWord(event.target.value)} maxLength={100}
            className="w-44 rounded-lg border border-white/15 bg-black/40 px-3 py-2 font-mono text-xs text-white outline-none" placeholder="e.g. Hey Vision" />
        </SettingRow>
        <SettingRow label="Wake sensitivity"><Select options={['low', 'medium', 'high']} value={wakeSensitivity} onChange={setWakeSensitivity} /></SettingRow>
        <SettingRow label="Wake source"><Select options={['auto', 'microphone', 'companion']} value={wakeSource} onChange={setWakeSource} /></SettingRow>
        <div className="flex items-center gap-3 flex-wrap">
          <button onClick={saveWakeSettings} className="rounded-lg border border-white/20 px-4 py-2 font-mono text-xs text-white">Save wake settings</button>
          {wakeSaved && <span className="text-xs text-white/60">Saved</span>}
          {wakeSaveError && <span className="text-xs text-white/45">{wakeSaveError}</span>}
        </div>
      </Section>

      <Section title="Speaker & Voice">
        <SettingRow label="Speaker volume"><Slider value={speakerVolume} onChange={setSpeakerVolume} color="#a3a3a3" /></SettingRow>
        <SettingRow label="Text-to-speech voice"><Select options={['Neural-en-US', 'Neural-en-IN', 'Natural', 'System default']} value={tts} onChange={setTts} /></SettingRow>
        <SettingRow label="Equalizer"><Toggle value={speakerEQ} onChange={setSpeakerEQ} color="#a3a3a3" /></SettingRow>
      </Section>

      <Section title="Network">
        <SettingRow label="Wi-Fi network" description="Detected network"><span className="font-mono text-xs text-white/70">{wifiSSID}</span></SettingRow>
        <SettingRow label="Auto-connect"><Toggle value={autoConnect} onChange={setAutoConnect} color="#a3a3a3" /></SettingRow>
        <SettingRow label="Cloud sync"><Toggle value={cloudSync} onChange={setCloudSync} color="#a3a3a3" /></SettingRow>
        <SettingRow label="API endpoint"><input value={apiEndpoint} onChange={event => setApiEndpoint(event.target.value)} className="w-56 rounded-lg border border-white/15 bg-black/40 px-3 py-2 font-mono text-xs text-white outline-none" /></SettingRow>
      </Section>

      <Section title="Appearance">
        <SettingRow label="Theme" description="Switch between dark and light mode"><Select options={['Orion Dark', 'Orion Light']} value={theme} onChange={setTheme} /></SettingRow>
        <SettingRow label="Theme colour" description="Choose the mint accent used throughout Minin"><Select options={['Soft Mint', 'Emerald', 'Sage', 'Ice Green']} value={accentColor} onChange={setAccentColor} /></SettingRow>
        <SettingRow label="Animations"><Toggle value={animations} onChange={setAnimations} color="#a3a3a3" /></SettingRow>
        <SettingRow label="Heads-up display"><Toggle value={hud} onChange={setHud} color="#a3a3a3" /></SettingRow>
        <SettingRow label="Background blur"><Toggle value={blur} onChange={setBlur} color="#a3a3a3" /></SettingRow>
      </Section>

      <Section title="System">
        <SettingRow label="Save settings" description="Save your current local app settings">
          <button onClick={saveGeneralSettings} className="rounded-lg border border-white/20 px-4 py-2 font-mono text-xs text-white">Save settings</button>
        </SettingRow>
        <SettingRow label="Factory reset" description="Reset app preferences and appearance only; account and device data remain intact">
          <button onClick={handleFactoryReset} className="rounded-lg border border-white/20 px-4 py-2 font-mono text-xs text-white hover:bg-white/10">Factory reset</button>
        </SettingRow>
      </Section>

      <Section title="Account">
        <div className="space-y-2">
          <label htmlFor="minin-profile-name" className="block font-mono text-xs text-white/80">Display name</label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="minin-profile-name"
              type="text"
              value={profileName}
              onChange={event => { setProfileName(event.target.value); setProfileStatus('Unsaved changes') }}
              maxLength={80}
              placeholder="Your name"
              className="min-w-0 flex-1 rounded-lg border border-white/20 bg-transparent px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
            />
            <button
              type="button"
              onClick={saveProfileName}
              disabled={profileSaving}
              className="rounded-lg border border-emerald-400/40 px-4 py-2 font-mono text-xs font-semibold text-emerald-200 transition hover:bg-emerald-400/10 disabled:opacity-50"
            >
              {profileSaving ? 'Saving…' : 'Save name'}
            </button>
          </div>
          {profileStatus && <p role="status" className="font-mono text-[10px] text-white/55">{profileStatus}</p>}
        </div>
        <SettingRow label="Sign out" description="Sign out of this account on this browser">
          <button
            type="button"
            onClick={() => {
              setSession(null, null)
              onSignOut?.()
            }}
            className="rounded-lg border border-white/25 px-5 py-2 font-mono text-xs font-semibold text-white transition hover:bg-white hover:text-black"
          >
            SIGN OUT
          </button>
        </SettingRow>
      </Section>
    </div>
  )
}