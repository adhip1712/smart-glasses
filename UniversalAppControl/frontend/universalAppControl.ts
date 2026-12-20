import { apiFetch } from './api'
import { companionRequest } from '../../Frontend/src/services/companion'
import { resolveWebsiteTarget } from './websiteResolver'

export type AppCategory = 'music' | 'video' | 'browser' | 'maps' | 'messaging' | 'games' | 'productivity' | 'other'
export type AppControlAction = 'open' | 'search' | 'play' | 'pause' | 'next' | 'previous'

type AppRecord = {
  name: string
  category: AppCategory
  aliases: string[]
  successfulActions: string[]
  launches: number
  lastSuccessAt: number
}
type AppMemory = {
  version: 1
  preferences: Partial<Record<AppCategory, string>>
  apps: Record<string, AppRecord>
  lastApp?: string
  lastCategory?: AppCategory
}
const STORAGE_KEY = 'visionary-universal-app-control-v1'
const DEFAULT_PREFERENCES: Partial<Record<AppCategory, string>> = {
  music: 'Spotify',
  video: 'YouTube',
  maps: 'Google Maps',
}
const CATALOG: Array<{ name: string; category: AppCategory; aliases: string[]; url?: string }> = [
  { name: 'Spotify', category: 'music', aliases: ['spotify', 'music'], url: 'https://open.spotify.com/' },
  { name: 'YouTube Music', category: 'music', aliases: ['youtube music', 'yt music'], url: 'https://music.youtube.com/' },
  { name: 'Apple Music', category: 'music', aliases: ['apple music'], url: 'https://music.apple.com/' },
  { name: 'SoundCloud', category: 'music', aliases: ['soundcloud'], url: 'https://soundcloud.com/' },
  { name: 'YouTube', category: 'video', aliases: ['youtube', 'yt', 'you tube', 'video'], url: 'https://www.youtube.com/' },
  { name: 'Browser', category: 'browser', aliases: ['browser', 'web browser'], url: 'https://www.google.com/' },
  { name: 'Google Maps', category: 'maps', aliases: ['maps', 'google maps'], url: 'https://maps.google.com/' },
  { name: 'Google Search', category: 'browser', aliases: ['google', 'google search'], url: 'https://www.google.com/' },
  { name: 'Wikipedia', category: 'browser', aliases: ['wikipedia', 'wiki'], url: 'https://www.wikipedia.org/' },
  { name: 'Reddit', category: 'browser', aliases: ['reddit'], url: 'https://www.reddit.com/' },
  { name: 'GitHub', category: 'productivity', aliases: ['github'], url: 'https://github.com/' },
  { name: 'Gmail', category: 'productivity', aliases: ['gmail', 'email'], url: 'https://mail.google.com/' },
  { name: 'Google Drive', category: 'productivity', aliases: ['drive', 'google drive'], url: 'https://drive.google.com/' },
  { name: 'Google Calendar', category: 'productivity', aliases: ['calendar', 'google calendar'], url: 'https://calendar.google.com/' },
  { name: 'WhatsApp', category: 'messaging', aliases: ['whatsapp', 'whats app', 'messaging'], url: 'https://web.whatsapp.com/' },
  { name: 'Discord', category: 'messaging', aliases: ['discord'], url: 'https://discord.com/app' },
  { name: 'X', category: 'messaging', aliases: ['x', 'twitter'], url: 'https://x.com/' },
  { name: 'Twitch', category: 'video', aliases: ['twitch'], url: 'https://www.twitch.tv/' },
  { name: 'Notion', category: 'productivity', aliases: ['notion'], url: 'https://www.notion.so/' },
  { name: 'Instagram', category: 'messaging', aliases: ['instagram', 'insta'], url: 'https://www.instagram.com/' },
  { name: 'Canva', category: 'productivity', aliases: ['canva'], url: 'https://www.canva.com/' },
  { name: 'GeoGuessr', category: 'games', aliases: ['geoguessr', 'geo guessr', 'geoguesser', 'geo guesser', 'geogusser', 'geogussr'], url: 'https://www.geoguessr.com/' },
  { name: 'Infinite Craft', category: 'games', aliases: ['infinite craft', 'infinitecraft'], url: 'https://neal.fun/infinite-craft/' },
  { name: 'The Password Game', category: 'games', aliases: ['the password game', 'password game'], url: 'https://neal.fun/password-game/' },
  { name: 'Spend Bill Gates’ Money', category: 'games', aliases: ['spend bill gates money', 'bill gates money'], url: 'https://neal.fun/spend/' },
  { name: 'The Deep Sea', category: 'games', aliases: ['the deep sea', 'deep sea'], url: 'https://neal.fun/deep-sea/' },
  { name: 'Chess.com', category: 'games', aliases: ['chess', 'chess.com', 'chess website'], url: 'https://www.chess.com/' },
  { name: 'Clock', category: 'other', aliases: ['clock', 'windows clock', 'alarm', 'alarms'] },
]
const readMemory = (): AppMemory => {
  const empty: AppMemory = { version: 1, preferences: { ...DEFAULT_PREFERENCES }, apps: {} }
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null') as Partial<AppMemory> | null
    if (!saved || saved.version !== 1) return empty
    return {
      ...empty, ...saved,
      preferences: { ...DEFAULT_PREFERENCES, ...(saved.preferences || {}), maps: 'Google Maps' },
      apps: saved.apps && typeof saved.apps === 'object' ? saved.apps : {},
    }
  } catch { return empty }
}
const writeMemory = (memory: AppMemory) => {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(memory)) } catch { /* storage may be disabled */ }
}
export function getPreferredApp(category: AppCategory): string | undefined {
  return readMemory().preferences[category] || DEFAULT_PREFERENCES[category]
}
export function setPreferredApp(category: AppCategory, app: string): { success: boolean; message?: string } {
  const value = app.trim()
  if (category === 'music') {
    const supported = ['spotify', 'youtube', 'youtube music', 'apple music', 'soundcloud', 'piped', 'invidious']
    if (!supported.includes(value.toLocaleLowerCase())) {
      return { success: false, message: 'Enter a music provider such as Spotify, YouTube Music, Apple Music, or SoundCloud. A general website like neal.fun is not a music provider.' }
    }
  }
  if (!value) return { success: false, message: 'Enter an app or provider name.' }
  const memory = readMemory()
  memory.preferences[category] = category === 'maps' ? 'Google Maps' : value
  writeMemory(memory)
  window.dispatchEvent(new CustomEvent('visionary:universal-preferences-updated', { detail: { preferences: memory.preferences } }))
  return { success: true }
}
export function rememberSuccessfulAppAction(name: string, category: AppCategory, action: string, aliases: string[] = []): void {
  const memory = readMemory()
  const key = name.toLocaleLowerCase()
  const previous = memory.apps[key]
  memory.apps[key] = {
    name, category, aliases: Array.from(new Set([...(previous?.aliases || []), ...aliases])),
    successfulActions: Array.from(new Set([...(previous?.successfulActions || []), action])),
    launches: (previous?.launches || 0) + (action === 'open' ? 1 : 0),
    lastSuccessAt: Date.now(),
  }
  memory.lastApp = name
  memory.lastCategory = category
  writeMemory(memory)
  if (action === 'open') {
    try {
      localStorage.setItem('visionary-target-app-name-v1', name)
      localStorage.removeItem('visionary-target-website-domain-v1')
      localStorage.removeItem('visionary-target-website-profile-directory-v1')
      localStorage.removeItem('visionary-target-website-window-id-v1')
      localStorage.removeItem(ACTIVE_ACTIVITY_CONTEXT_KEY)
      localStorage.removeItem('visionary-opened-website-context-v1')
    } catch { /* retain in-memory app context */ }
  }
}
export function getLastOpenedApp(): string | undefined {
  return readMemory().lastApp
}
export function getUniversalAppContext(): string {
  const memory = readMemory()
  const preferences = Object.entries(memory.preferences).map(([category, app]) => `${category}: ${app}`).join('; ')
  const learned = Object.values(memory.apps).map(app => `${app.name}: successful actions ${app.successfulActions.join(', ')}`).join('; ')
  return [preferences && `Preferred apps: ${preferences}`, learned && `Verified app capabilities: ${learned}`, memory.lastApp && `Last app: ${memory.lastApp}`].filter(Boolean).join('. ')
}
export function findCatalogApp(query: string) {
  const key = query.toLocaleLowerCase().trim()
  const exact = CATALOG.find(app => app.name.toLocaleLowerCase() === key || app.aliases.some(alias => alias === key))
  if (exact) return exact
  const partial = CATALOG.find(app => app.aliases.some(alias => key && (key.includes(alias) || alias.includes(key))))
  if (partial) return partial

  // Correct small spelling errors in known app/site names (e.g. "geogusser").
  // Compare normalized aliases and accept only one uniquely closest result.
  const normalized = key.replace(/[^a-z0-9]/g, '')
  if (normalized.length < 4) return undefined
  const ranked = CATALOG.flatMap(app => [app.name, ...app.aliases].map(alias => ({
    app,
    distance: domainDistance(normalized, alias.toLocaleLowerCase().replace(/[^a-z0-9]/g, '')),
  }))).filter(item => item.distance > 0 && item.distance <= (normalized.length >= 8 ? 2 : 1))
    .sort((a, b) => a.distance - b.distance)
  if (!ranked.length || (ranked[1] && ranked[1].distance === ranked[0].distance && ranked[1].app.name !== ranked[0].app.name)) return undefined
  return ranked[0].app
}
export function parseUniversalAppCommand(input: string): { action: 'open' | 'search' | 'play'; target: string; category?: AppCategory } | null {
  const text = input.trim().replace(/^(?:(?:hey|okay|ok)\s+)?vision(?:ary nexus)?[\s,:.!?-]*/i, '').replace(/[.!?]+$/u, '').trim()
  if (!text) return null
  // Treat a bare hostname as an explicit request to open that website.
  if (/^(?:https?:\/\/)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?:\/[^\s]*)?$/i.test(text)) {
    return { action: 'open', target: text, category: 'browser' }
  }
  const match = text.match(/^(?:(?:please|can you|could you|would you|will you|open|launch|start|go to|visit|show me|take me to)\s+)*(?:the\s+)?(.+?)(?:\s+(?:app|website|site|web site))?$/i)
  if (!match) return null
  const phrase = match[1].trim()
  if (/^(?:play|listen to)\s+/i.test(text)) return null
  const explicit = text.match(/^(?:please\s+)?(?:open|ope|opeen|opn|opne|launch|start|go to|visit|show me|take me to)\s+(.+)$/i)
  if (!explicit) return null
  const target = explicit[1].replace(/\s+(?:app|website|site|web site)$/i, '').trim()
  if (!target) return null
  const categoryAliases: Record<string, AppCategory> = { music: 'music', video: 'video', browser: 'browser', 'web browser': 'browser', maps: 'maps', messaging: 'messaging', games: 'games', productivity: 'productivity' }
  const category = categoryAliases[target.toLowerCase()]
  const resolvedTarget = category ? (getPreferredApp(category) || target) : target
  const app = findCatalogApp(resolvedTarget)
  return { action: 'open', target: resolvedTarget, category: category || app?.category }
}
const COMMON_DOMAINS = [
  'google.com', 'youtube.com', 'neal.fun', 'github.com', 'reddit.com', 'wikipedia.org',
  'spotify.com', 'discord.com', 'x.com', 'instagram.com', 'whatsapp.com', 'twitch.tv',
  'gmail.com', 'notion.so', 'canva.com', 'maps.google.com', 'chess.com', 'geoguessr.com',
]
function normalizedControlDistance(a: string, b: string): number {
  const left = a.toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const right = b.toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  if (!left || !right) return 99
  const rows = Array.from({ length: right.length + 1 }, (_, i) => i)
  for (let i = 1; i <= left.length; i++) {
    let diagonal = rows[0]
    rows[0] = i
    for (let j = 1; j <= right.length; j++) {
      const above = rows[j]
      rows[j] = Math.min(rows[j] + 1, rows[j - 1] + 1, diagonal + (left[i - 1] === right[j - 1] ? 0 : 1))
      diagonal = above
    }
  }
  return rows[right.length]
}

function domainDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]; row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1))
      diagonal = above
    }
  }
  return row[b.length]
}
export function suggestKnownDomain(domain: string): string | null {
  const key = domain.toLocaleLowerCase().replace(/^www\./, '')
  const ranked = COMMON_DOMAINS.map(candidate => ({ candidate, distance: domainDistance(key, candidate) }))
    .filter(item => item.distance > 0 && item.distance <= (key.length > 9 ? 2 : 1))
    .sort((a, b) => a.distance - b.distance)
  if (!ranked.length || (ranked[1] && ranked[1].distance === ranked[0].distance)) return null
  return ranked[0].candidate
}
export function normalizeWebsiteTarget(raw: string): string | null {
  const value = raw.trim().replace(/[.,!?]+$/u, '')
  if (!value || value.length > 253 || /\s/.test(value)) return null
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`
  try {
    const url = new URL(candidate)
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.') || url.username || url.password) return null
    return url.toString()
  } catch { return null }
}
export type WebsiteInspection = { window_id: string; title: string; process_name: string; visible_text: string[]; controls: Array<{ name: string; control_type: string; automation_id?: string; enabled: boolean }> }
type ActivityContextSnapshot = Partial<WebsiteInspection> & {
  app_name?: string
  website?: string
  page_title?: string
  rules?: string
  activity_status?: string
}
const ACTIVE_ACTIVITY_CONTEXT_KEY = 'visionary-active-app-context-v1'

export function getCurrentActivityContext(snapshot?: ActivityContextSnapshot): Record<string, unknown> | undefined {
  let appName = ''
  let website = ''
  let storedContext: ActivityContextSnapshot = {}
  let storedInspection: Partial<WebsiteInspection> = {}
  try {
    appName = localStorage.getItem('visionary-target-app-name-v1') || getLastOpenedApp() || ''
    website = localStorage.getItem('visionary-target-website-domain-v1') || ''
    storedContext = JSON.parse(localStorage.getItem(ACTIVE_ACTIVITY_CONTEXT_KEY) || '{}') as ActivityContextSnapshot
    storedInspection = JSON.parse(localStorage.getItem('visionary-opened-website-context-v1') || '{}') as Partial<WebsiteInspection>
  } catch { /* use the in-memory app context when storage is unavailable */ }

  const page: ActivityContextSnapshot = snapshot || (Object.keys(storedContext).length ? storedContext : storedInspection)
  const pageTitle = String(page.page_title || page.title || '')
  const visibleText = Array.isArray(page.visible_text) ? page.visible_text.map(String).slice(0, 200) : []
  const controls = Array.isArray(page.controls) ? page.controls.slice(0, 400) : []
  const evidence = [pageTitle, ...visibleText, ...controls.map(control => String(control?.name || ''))].join(' ')
  const explicitActivityState = /\b(?:in progress|ongoing|underway|time remaining|remaining time|question\s+\d+\s+of\s+\d+|(?:live|timed|proctored)\s+(?:\w+\s+){0,2}(?:assessment|test|exam|competition|contest|match|round|challenge|quiz|task|activity|attempt))\b/i.test(evidence)
  const rules = [
    String(page.rules || storedContext.rules || ''),
    ...visibleText.filter(line => /\b(?:ai|artificial intelligence|outside assistance|independent work|unaided|closed book|not allowed|prohibited|permitted|allowed)\b/i.test(line)),
  ].filter(Boolean).join('\n').slice(0, 2400)
  if (!appName && !website && !pageTitle && visibleText.length === 0 && controls.length === 0) return undefined

  return {
    app_name: String(page.app_name || appName || ''),
    website: String(page.website || website || ''),
    page_title: pageTitle,
    visible_text: visibleText.join(' ').slice(0, 6000),
    accessible_controls: controls.map(control => String(control?.name || '')).filter(Boolean).join(' ').slice(0, 3000),
    activity_status: explicitActivityState ? String(page.activity_status || storedContext.activity_status || 'in_progress') : 'unknown',
    rules,
  }
}

function rememberActivityContext(snapshot: ActivityContextSnapshot): Record<string, unknown> {
  const context = getCurrentActivityContext(snapshot) || {}
  try { localStorage.setItem(ACTIVE_ACTIVITY_CONTEXT_KEY, JSON.stringify(context)) } catch { /* context remains available for this request */ }
  return context
}

async function integrityMessage(
  message: string,
  activityContext: Record<string, unknown> | undefined,
): Promise<string> {
  const response = await apiFetch('/api/integrity/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, activity_context: activityContext }),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result?.success) {
    throw new Error(String(result?.error || result?.detail || 'The activity integrity check failed.'))
  }
  if (result.allowed) return ''
  return String(result.response || 'I need to clarify whether AI assistance is allowed for this activity.')
}

export async function executeUniversalAppCommand(input: string, activity?: string): Promise<{ handled: boolean; message?: string; websiteInspection?: WebsiteInspection }> {
  const text = input.trim()
  if (/^(?:please\s+)?(?:inspect|analyze|describe|explain)\s+(?:(?:this|the|current)\s+)?(?:website|site|page)(?:\s+(?:again|for me))?[.!?]*$/i.test(text)) {
    try {
      const inspection = await companionJson('/website/inspect')
      if (!inspection?.success || !inspection.window_id) {
        return { handled: true, message: inspection?.error || 'Universal App Control could not inspect the active website. Bring the site to the foreground in your browser and try again.' }
      }
      const websiteInspection: WebsiteInspection = {
        window_id: String(inspection.window_id),
        title: String(inspection.title || 'Website'),
        process_name: String(inspection.process_name || ''),
        visible_text: Array.isArray(inspection.visible_text) ? inspection.visible_text.slice(0, 100) : [],
        controls: Array.isArray(inspection.controls) ? inspection.controls.slice(0, 100) : [],
      }
      try { localStorage.setItem('visionary-opened-website-context-v1', JSON.stringify(websiteInspection)) } catch { /* keep inspection for this response */ }
      return { handled: true, message: 'Inspected the active browser page through Universal App Control.', websiteInspection }
    } catch (error) {
      return { handled: true, message: 'I could not inspect the active website. ' + (error instanceof Error ? error.message : 'Check the Universal App Control.') }
    }
  }
  const search = text.match(/^(?:please\s+)?(?:search|find|look up)\s+(?:(youtube|google|reddit|maps|x|twitter|spotify)\s+for\s+(.+)|(.+?)\s+(?:on|in)\s+(youtube|google|reddit|maps|x|twitter|spotify))[.!?]*$/i)
  if (search) {
    const provider = (search[1] || search[4] || 'google').toLowerCase()
    const query = (search[2] || search[3] || '').trim()
    if (!query) return { handled: true, message: 'Tell me what you want to search for.' }
    if (provider === 'spotify') {
      try {
        const result = await companionJson('/spotify/search', 'POST', { query })
        if (!result?.success || !result?.verified) throw new Error(result?.error || 'Spotify did not confirm the search.')
        rememberSuccessfulAppAction('Spotify', 'music', 'search')
        return { handled: true, message: 'Searched Spotify for “' + query + '” in its search field.' }
      } catch (error) {
        return { handled: true, message: 'I could not search Spotify. ' + (error instanceof Error ? error.message : 'Check the desktop automation engine.') }
      }
    }
    const urls: Record<string, string> = {
      youtube: 'https://www.youtube.com/results?search_query=',
      google: 'https://www.google.com/search?q=',
      reddit: 'https://www.reddit.com/search/?q=',
      maps: 'https://www.google.com/maps/search/?api=1&query=',
      x: 'https://x.com/search?q=',
      twitter: 'https://x.com/search?q=',
    }
    try {
      const result = await companionJson('/open-url', 'POST', { url: urls[provider] + encodeURIComponent(query) })
      if (!result?.success) throw new Error(result?.error || 'The desktop automation engine could not open the search.')
      const display = provider === 'x' || provider === 'twitter' ? 'X' : provider === 'maps' ? 'Google Maps' : provider[0].toUpperCase() + provider.slice(1)
      rememberSuccessfulAppAction(display, provider === 'youtube' ? 'video' : provider === 'maps' ? 'maps' : 'browser', 'search')
      return { handled: true, message: 'Opened ' + display + ' search results for “' + query + '”.' }
    } catch (error) {
      return { handled: true, message: 'I could not open that search. ' + (error instanceof Error ? error.message : 'Check the desktop automation engine.') }
    }
  }
  const contextual = text.match(/^(?:open|reopen|switch to|go back to)\s+(?:it|that app|the last app)(?:\s+again)?[.!?]*$/i)
  const command = contextual && getLastOpenedApp()
    ? { action: 'open' as const, target: getLastOpenedApp()!, category: 'other' as AppCategory }
    : parseUniversalAppCommand(text)
  if (!command) return { handled: false }
  const app = findCatalogApp(command.target)
  if (app) {
    const normalizedTarget = command.target.toLocaleLowerCase().replace(/[^a-z0-9]/g, '')
    const recognizedAlias = [app.name, ...app.aliases].some(alias => alias.toLocaleLowerCase().replace(/[^a-z0-9]/g, '') === normalizedTarget)
    const correctionNote = recognizedAlias ? '' : ' I corrected “' + command.target + '” to “' + app.name + '”.'
    const forceWebsite = /\b(?:website|web site|site)\b/i.test(text)
    // Prefer the installed Windows app. Only fall back to the website when
    // no native app is available or the user explicitly asked for the site.
    if (!forceWebsite) {
      try {
        const nativeResult = await companionJson('/launch', 'POST', { app: app.name }).catch(() => null)
        if (nativeResult?.success) {
          rememberSuccessfulAppAction(app.name, app.category, 'open', app.aliases)
          return { handled: true, message: `Opened ${nativeResult.app || app.name} in its Windows app.${correctionNote}` }
        }
      } catch {
        // Continue to the web fallback below.
      }
    }
    if (app.url) {
      try {
        const result = await companionJson('/open-url', 'POST', { url: app.url })
        if (!result?.success) throw new Error(result?.error || 'The desktop automation engine could not open the website.')
        rememberSuccessfulAppAction(app.name, app.category, 'open', app.aliases)
        // The app was opened as a website, so remember its domain as the active
        // target. Do not leave an older website (for example chess.com) selected.
        try {
          localStorage.setItem('visionary-target-website-domain-v1', new URL(app.url).hostname)
          localStorage.setItem('visionary-target-website-profile-directory-v1', String(result.profile_directory || ''))
          localStorage.setItem('visionary-target-website-window-id-v1', String(result.window_id || ''))
          localStorage.removeItem('visionary-target-app-name-v1')
          localStorage.removeItem(ACTIVE_ACTIVITY_CONTEXT_KEY)
          localStorage.removeItem('visionary-opened-website-context-v1')
        } catch { /* the successful open remains valid without persisted targeting */ }
        const readiness = await executeAiWindowsAgent('', true).catch(() => ({ handled: false }))
        const readinessNote = readiness.handled && readiness.message ? ' ' + readiness.message : ''
        return { handled: true, message: 'Opened ' + app.name + ' in your selected Chrome profile.' + correctionNote + readinessNote }
      } catch (error) {
        return { handled: true, message: `I couldn't open ${app.name}. ${error instanceof Error ? error.message : 'Check the desktop automation engine.'}` }
      }
    }
    return { handled: true, message: `I couldn't find an installed Windows app for ${app.name}.` }
  }
  const rawTarget = command.target
  const websiteResolution = resolveWebsiteTarget(rawTarget)
  if (websiteResolution.needsClarification) {
    return { handled: true, message: 'I found multiple likely websites: ' + (websiteResolution.suggestions || []).join(', ') + '. Which one did you mean?' }
  }
  let url = websiteResolution.ok ? (websiteResolution.url || normalizeWebsiteTarget(rawTarget)) : normalizeWebsiteTarget(rawTarget)

  // If the user says a single, unambiguous site name without a TLD,
  // probe common endings and use one only when DNS identifies exactly one.
  // Never guess between multiple live domains.
  if (!url && /^[a-z0-9][a-z0-9-]{1,60}$/i.test(rawTarget)) {
    const candidates = ['.com', '.in', '.org', '.net', '.io', '.co', '.fun']
    const checks = await Promise.all(candidates.map(async suffix => {
      const domain = rawTarget.toLocaleLowerCase() + suffix
      const result = await companionJson('/website/resolve', 'POST', { domain }).catch(() => null)
      return result?.success ? domain : null
    }))
    const matches = checks.filter((domain): domain is string => Boolean(domain))
    if (matches.length === 1) {
      url = 'https://' + matches[0] + '/'
    } else if (matches.length > 1) {
      return { handled: true, message: 'I found more than one possible website for “' + rawTarget + '”: ' + matches.join(', ') + '. Which one did you mean?' }
    }
  }

  if (url && /\.[a-z]{2,}(?:\/|$)/i.test(new URL(url).host + new URL(url).pathname)) {
    let domain = new URL(url).hostname
    let correctedFrom = websiteResolution.correctedFrom || ''
    // Voice dictation can join the spoken command "open chess.com" into
    // "openchess.com". Strip that command prefix only when the remainder is
    // a known domain; never rewrite arbitrary hostnames.
    const joinedOpenDomain = domain.toLocaleLowerCase().startsWith('open') ? domain.slice(4) : ''
    if (joinedOpenDomain && COMMON_DOMAINS.includes(joinedOpenDomain.toLocaleLowerCase())) {
      correctedFrom = domain
      domain = joinedOpenDomain.toLocaleLowerCase()
      url = url.replace(new URL(url).hostname, domain)
    }
    const suggestion = correctedFrom ? null : suggestKnownDomain(domain)
    if (suggestion && suggestion !== domain) {
      const sameSuffix = domain.split('.').slice(-1)[0] === suggestion.split('.').slice(-1)[0]
      const highConfidence = (sameSuffix && domainDistance(domain, suggestion) === 1) || (domain.endsWith('.come') && suggestion === domain.slice(0, -1))
      if (highConfidence) {
        const corrected = await companionJson('/website/resolve', 'POST', { domain: suggestion }).catch(() => null)
        if (corrected?.success) {
          correctedFrom = domain
          url = url.replace(domain, suggestion)
          domain = suggestion
        } else {
          return { handled: true, message: `I couldn't verify ${domain}. I also couldn't verify the likely correction ${suggestion}, so I haven't opened either address.` }
        }
      } else {
        return { handled: true, message: `Did you mean ${suggestion} instead of ${domain}? I haven't opened either address.` }
      }
    }
    try {
      const result = await companionJson('/website/resolve', 'POST', { domain })
      if (!result?.success) {
        return { handled: true, message: `I couldn't verify that ${domain} resolves. I haven't redirected you to another website.` }
      }
      const openedResult = await companionJson('/open-url', 'POST', { url })
      if (!openedResult?.success) throw new Error(openedResult?.error || 'Open failed.')
      rememberSuccessfulAppAction(domain, 'browser', 'open')
      // Remember the intended website independently of whichever tab is focused
      // while the user types the next command into Visionary Nexus.
      try {
        localStorage.setItem('visionary-target-website-domain-v1', domain)
        localStorage.setItem('visionary-target-website-profile-directory-v1', String(openedResult.profile_directory || ''))
        localStorage.setItem('visionary-target-website-window-id-v1', String(openedResult.window_id || ''))
        localStorage.removeItem(ACTIVE_ACTIVITY_CONTEXT_KEY)
        localStorage.removeItem('visionary-opened-website-context-v1')
      } catch { /* target can still be opened */ }
      const correctionNote = correctedFrom ? (' I corrected ' + correctedFrom + ' to ' + domain + ' after the corrected domain resolved.') : ''
      // Check for a sign-in or verification gate immediately after the website opens.
      if (!activity) {
        const readiness = await executeAiWindowsAgent('', true).catch(() => ({ handled: false }))
        const readinessNote = readiness.handled && readiness.message ? ' ' + readiness.message : ''
        return { handled: true, message: 'Opened ' + domain + ' in your selected Chrome profile. ' + correctionNote + readinessNote }
      }
      await new Promise(resolve => window.setTimeout(resolve, 1400))
      // Opening a URL can leave Chrome focused on its previous tab. Activate
      // the newly opened tab by its domain before inspecting or clicking page controls.
      const activation = await companionJson('/website/activate', 'POST', { domain, activity, profile_directory: openedResult.profile_directory, window_id: openedResult.window_id }).catch(() => null)
      if (!activation?.success) {
        return { handled: true, message: 'Opened ' + domain + ', but I could not activate its browser tab. I did not inspect or click another website. ' + (activation?.error || 'Bring the requested tab to the foreground and try again.') }
      }
      const inspection = await companionJson('/website/inspect', 'POST', { window_id: String(activation.window_id || '') }).catch(() => null)
      if (inspection?.success && inspection.window_id) {
        const websiteInspection: WebsiteInspection = {
          window_id: String(inspection.window_id),
          title: String(inspection.title || domain),
          process_name: String(inspection.process_name || ''),
          visible_text: Array.isArray(inspection.visible_text) ? inspection.visible_text.slice(0, 100) : [],
          controls: Array.isArray(inspection.controls) ? inspection.controls.slice(0, 100) : [],
        }
        try { localStorage.setItem('visionary-opened-website-context-v1', JSON.stringify(websiteInspection)) } catch { /* website remains open */ }
        return {
          handled: true,
          message: `Opened ${domain}.${correctionNote} I inspected the active browser tab through Universal App Control. I’ll describe only the visible text and controls it exposed.`,
          websiteInspection,
        }
      }
      return { handled: true, message: `Opened ${domain}.${correctionNote} The page is open, but Universal App Control could not inspect its accessible controls. I won't guess what the website contains. Bring the page to the foreground and ask me to inspect it again.` }
    } catch (error) {
      return { handled: true, message: `I couldn't verify or open ${domain}. ${error instanceof Error ? error.message : 'The local companion is unavailable.'}` }
    }
  }
  try {
    const result = await companionJson('/launch', 'POST', { app: rawTarget })
    if (!result?.success) throw new Error(result?.error || `${rawTarget} was not found among installed applications.`)
    rememberSuccessfulAppAction(String(result.app || rawTarget), 'other', 'open')
    return { handled: true, message: `Opened ${result.app || rawTarget} on Windows.` }
  } catch (error) {
    return { handled: true, message: `I couldn't find or open ${rawTarget}. ${error instanceof Error ? error.message : 'Check the desktop automation engine.'}` }
  }
}


type PendingWindowsAction = {
  window_id: string
  action: 'click' | 'type_text'
  control_name: string
  control_type: string
  automation_id?: string
  text?: string
  app: string
}
const PENDING_ACTION_KEY = 'visionary-pending-windows-action-v1'
async function companionJson(path: string, method: 'GET' | 'POST' = 'GET', body?: unknown) {
  return companionRequest<any>(path, method, body)
}

// Activate the requested site in its selected Chrome profile. A saved HWND can
// become stale when Chrome creates/reuses a window; retry within the same
// profile before declaring the site unavailable. Never fall back to another
// profile or to the Minin assistant window.
async function activateTargetWebsiteTab(domain: string, profileDirectory: string, preferredWindowId: string) {
  const request = (windowId: string) => companionJson('/website/activate', 'POST', {
    domain,
    profile_directory: profileDirectory,
    ...(windowId ? { window_id: windowId } : {}),
  })
  let result: any = null
  if (preferredWindowId) {
    result = await request(preferredWindowId).catch(() => null)
    if (result?.success && result.window_id) return result
  }
  // Without a known profile, do not broaden the search across Chrome profiles.
  if (!profileDirectory) return result || {
    success: false,
    error: 'The selected Chrome profile could not be verified, so Minin did not switch profiles.',
  }
  result = await request('').catch(() => null)
  return result?.success && result.window_id ? result : (result || {
    success: false,
    error: 'The requested site tab was not found in the selected Chrome profile.',
  })
}

export async function executeAiWindowsAgent(input: string, readinessOnly = false): Promise<{ handled: boolean; message?: string }> {
  const goal = readinessOnly
    ? 'Inspect this currently open website for page readiness. Identify login/sign-in, account creation, consent, age checks, CAPTCHA/security verification, loading states, and blocking advertisement overlays. If a blocking advertisement has one unmistakable close/dismiss control, close only that control and inspect again. Do not start an activity or interact with any other page control. When the page is ready for the user, report that it is ready.'
    : input.trim()
  if (!goal) return { handled: false }
  // Explicit app/site launches are resolved by the existing launcher unless this is the automatic post-open readiness pass.
  const launchRequest = parseUniversalAppCommand(goal)
  const refersToPageElement = /\b(?:first|second|third|next|previous)\s+(?:result|button|link|tab|option|page|field)\b|\b(?:this|that|current)\s+(?:page|site|website|app|window|screen|result|button|link|field)\b/i.test(goal)
  const isPageInteraction = refersToPageElement && /\b(?:open|navigate|go|click|tap|press|select|choose|find|search|scroll|type|enter|fill|inspect|describe|summarize|explain|continue)\b/i.test(goal)
  if (!readinessOnly && launchRequest && !isPageInteraction) return { handled: false }
  // Let the existing confirmation handler process a previously staged action.
  if (/^(?:confirm|yes|do it|proceed|cancel|never mind|don't do it|do not do it)$/i.test(goal)) {
    try { if (localStorage.getItem(PENDING_ACTION_KEY)) return { handled: false } } catch { /* continue safely */ }
  }
  // Explicit navigation belongs to the app launcher, not the action agent.
  if (!readinessOnly && /^(?:please\s+)?(?:open|launch|visit|go to|take me to)\s+(?:https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s]*)?[.!?]*$/i.test(goal)) return { handled: false }
  if (!readinessOnly && /^(?:please\s+)?(?:inspect|analyze|describe|explain)\s+(?:(?:this|the|current)\s+)?(?:website|site|page)[.!?]*$/i.test(goal)) return { handled: false }

  let domain = ''
  let appName = ''
  let profileDirectory = ''
  let targetWindowId = ''
  try {
    domain = localStorage.getItem('visionary-target-website-domain-v1') || ''
    profileDirectory = localStorage.getItem('visionary-target-website-profile-directory-v1') || ''
    targetWindowId = localStorage.getItem('visionary-target-website-window-id-v1') || ''
    appName = localStorage.getItem('visionary-target-app-name-v1') || getLastOpenedApp() || ''
  } catch { appName = getLastOpenedApp() || '' }
  if (!domain && !appName) {
    try {
      const windowList = await companionJson('/windows')
      const foreground = (Array.isArray(windowList?.windows) ? windowList.windows : [])
        .filter((item: any) => item.is_foreground && !/visionary\s*nexus/i.test(String(item.title || '')))
      if (foreground.length === 1) appName = String(foreground[0].title || '')
      else if (foreground.length > 1) {
        return { handled: true, message: 'I found more than one foreground application. Open the exact app you want me to control, then try again.' }
      }
    } catch {
      return { handled: true, message: 'Universal App Control is unavailable. Start the UniversalAppControl Universal App Control before asking me to control an app.' }
    }
  }
  if (!domain && !appName) return { handled: true, message: 'I could not identify an active website or desktop app to control. Open the target first, or tell me which app or website to use.' }

  let stage = 'initializing the Windows agent'
  try {
    stage = 'preparing the target window'
    let windowId = ''
    let pageTitle = ''
    let visibleText: string[] = []
    let controls: any[] = []
    const isWebsite = Boolean(domain)
    if (isWebsite) {
      // Opening a URL is asynchronous: Chrome may not expose the new tab title
      // to UI Automation immediately. Poll briefly instead of failing on the
      // first stale title (for example, the previous YouTube tab).
      stage = 'activating ' + domain
      let activated: any = null
      let activationError = ''
      for (let attempt = 0; attempt < 12; attempt++) {
        try {
          activated = await activateTargetWebsiteTab(domain, profileDirectory, targetWindowId)
          if (activated?.success) break
          activationError = String(activated?.error || 'The target tab is not visible yet.')
        } catch (error) {
          activationError = error instanceof Error ? error.message : 'The browser tab is not ready yet.'
        }
        if (attempt < 11) await new Promise(resolve => window.setTimeout(resolve, 700))
      }
      if (!activated?.success) return { handled: true, message: 'I could not activate your last target website (' + domain + ') after waiting for the browser tab to appear. I did not inspect or interact with the Visionary Nexus tab. ' + activationError }
      stage = 'inspecting ' + domain
      const inspection = await companionJson('/website/inspect', 'POST', { window_id: String(activated.window_id || '') })
      if (!inspection?.success || !inspection.window_id || String(inspection.window_id) !== String(activated.window_id)) return { handled: true, message: 'Universal App Control could not inspect the exact Chrome window it activated. It stopped without switching to another browser window or the Minin assistant.' }
      windowId = String(activated.window_id)
      pageTitle = String(inspection.title || domain)
      visibleText = Array.isArray(inspection.visible_text) ? inspection.visible_text.slice(0, 100) : []
      controls = Array.isArray(inspection.controls) ? inspection.controls.slice(0, 120) : []
    } else {
      const windows = await companionJson('/windows')
      const entries = Array.isArray(windows?.windows) ? windows.windows : []
      const key = appName.toLocaleLowerCase()
      const matches = entries.filter((item: any) => String(item.title || '').toLocaleLowerCase().includes(key))
      if (matches.length !== 1) {
        if (!matches.length) return { handled: false }
        return { handled: true, message: 'I found multiple windows for ' + appName + '. Keep one target window open or specify which one to control.' }
      }
      windowId = String(matches[0].window_id)
      const inspection = await companionJson('/ui/inspect', 'POST', { window_id: windowId })
      if (!inspection?.success) return { handled: true, message: 'Universal App Control could not inspect ' + appName + '. ' + String(inspection?.error || '') }
      pageTitle = String(inspection.title || appName)
      controls = Array.isArray(inspection.controls) ? inspection.controls.slice(0, 120) : []
    }

    const history: Array<{ action: string; summary: string }> = []
    let executed = 0
    for (let step = 0; step < 16; step++) {
      // Refresh the target state before every AI decision.
      if (isWebsite) {
        // Re-select the requested domain inside the exact browser window captured
        // at task start. Never follow a different window or silently switch targets.
        stage = 're-selecting ' + domain
        const targetTab = await activateTargetWebsiteTab(domain, profileDirectory, windowId)
        if (!targetTab?.success || !targetTab.window_id) {
          return { handled: true, message: 'I could not find ' + domain + ' in the selected Chrome profile. I stopped without interacting with another tab. ' + String(targetTab?.error || '') }
        }
        // Chrome may replace a top-level HWND while keeping the same profile
        // and tab. Follow only the HWND returned by the domain-matched tab
        // activation, then inspect that exact window before every action.
        windowId = String(targetTab.window_id)
        try { localStorage.setItem('visionary-target-website-window-id-v1', windowId) } catch { /* in-memory target remains valid */ }
        stage = 'refreshing the website inspection'
        const current = await companionJson('/website/inspect', 'POST', { window_id: windowId })
        if (!current?.success || String(current.window_id) !== windowId) return { handled: true, message: 'I could not inspect the exact Chrome window containing ' + domain + '. I stopped without interacting with another tab.' }
        if (!/^(chrome|msedge|firefox|brave|opera|vivaldi)\.exe$/i.test(String(current.process_name || ''))) {
          return { handled: true, message: 'The selected window is not a supported browser window. I stopped without interacting with another app.' }
        }
        pageTitle = String(current.title || targetTab.tab_title || pageTitle)
        visibleText = Array.isArray(current.visible_text) ? current.visible_text.slice(0, 100) : []
        controls = Array.isArray(current.controls) ? current.controls.slice(0, 120) : []
      } else {
        const current = await companionJson('/ui/inspect', 'POST', { window_id: windowId })
        if (!current?.success) return { handled: true, message: 'The target app is no longer available. I stopped without switching to another window.' }
        pageTitle = String(current.title || pageTitle)
        controls = Array.isArray(current.controls) ? current.controls.slice(0, 120) : []
      }
      if (readinessOnly && isWebsite) {
        const pageEvidence = [pageTitle, ...visibleText, ...controls.map((item: any) => String(item.name || ''))].join(' ').toLocaleLowerCase()
        const hasSignInControl = controls.some((item: any) => /^(?:sign\s*in|log\s*in|login|sign\s*up|create account|register)$/i.test(String(item.name || '').trim()))
        const signInGate = hasSignInControl || /\b(?:sign\s*in|log\s*in)\s+(?:to|before)\s+(?:play|start|continue|access)\b|\b(?:you must|please|you need to)\s+(?:sign\s*in|log\s*in)\b|\bcreate (?:an? )?account to continue\b|\baccount required\b|\bnot logged in\b/i.test(pageEvidence)
        if (signInGate) return { handled: true, message: 'This website is asking you to sign in before continuing. Sign in on the website, then tell me to continue. I will inspect the page again before taking the next action.' }
        const verificationGate = /\b(?:captcha|verify you are human|confirm your age|age verification|human verification|accept (?:the )?cookies to continue)\b/i.test(pageEvidence)
        if (verificationGate) return { handled: true, message: 'The website is showing a verification or consent step. Complete it yourself on the page, then tell me to continue. I will inspect the page again.' }
      }
      stage = 'capturing the target window'
      const screenshot = await companionJson('/ui/screenshot', 'POST', { window_id: windowId })
      if (!screenshot?.success || !screenshot?.image_base64) return { handled: true, message: 'Universal App Control could not capture the target app for AI inspection.' }
      const activityContext = rememberActivityContext({
        app_name: appName || pageTitle,
        website: domain,
        title: pageTitle,
        visible_text: visibleText,
        controls,
      })

      // Deterministic, exact-label path for ordinary game-menu navigation.
      // This avoids depending on a vision-model response for a clearly exposed
      // Start Game button, while keeping login/consent/age/CAPTCHA gates intact.
      const startGameRequest = /^(?:please\s+)?click\s+(?:on\s+)?(?:the\s+)?start\s+game(?:\s+button)?[.!?]*$/i.test(goal)
      if (startGameRequest) {
        const pageEvidence = [pageTitle, ...visibleText, ...controls.map((item: any) => String(item.name || ''))].join(' ').toLocaleLowerCase()
        const blockedByGate = /\b(sign\s*in|log\s*in|login|create\s+(?:an?\s+)?account|register|account\s+required|must\s+be\s+logged\s+in)\b|verify\s+you\s+are\s+human|captcha|confirm\s+your\s+age|age\s+verification|accept\s+(?:the\s+)?cookies\s+to\s+continue/i.test(pageEvidence)
        if (blockedByGate) return { handled: true, message: 'Sign-in is required to start this game. Please sign in to GeoGuessr, then tell me to continue. I will inspect the page again before clicking Start Game.' }
        const startButtons = controls.filter((item: any) => item.enabled && String(item.name || '').trim().toLocaleLowerCase() === 'start game' && String(item.control_type || '').toLocaleLowerCase() === 'button')
        if (startButtons.length === 1) {
          stage = 'checking the action policy'
          const policyMessage = await integrityMessage(goal, activityContext)
          if (policyMessage) return { handled: true, message: policyMessage }
          const target = startButtons[0]
          const clicked = await companionJson('/ui/action', 'POST', {
            window_id: windowId, action: 'click', control_name: String(target.name),
            control_type: String(target.control_type), automation_id: String(target.automation_id || ''), app: pageTitle,
          })
          if (clicked?.requires_confirmation) return { handled: true, message: String(clicked.message || 'The Start Game action needs your confirmation.') }
          if (!clicked?.success) return { handled: true, message: 'I found the exact Start Game button, but Universal App Control could not activate it. ' + String(clicked?.error || '') }
          await new Promise(resolve => window.setTimeout(resolve, 1200))
          const after = isWebsite
            ? await companionJson('/website/inspect', 'POST', { window_id: windowId }).catch(() => null)
            : await companionJson('/ui/inspect', 'POST', { window_id: windowId }).catch(() => null)
          const afterControls = Array.isArray(after?.controls) ? after.controls : []
          const afterEvidence = [after?.title || '', ...(Array.isArray(after?.visible_text) ? after.visible_text : []),
            ...afterControls.map((item: any) => String(item.name || ''))].join(' ').toLocaleLowerCase()
          const afterSignIn = afterControls.some((item: any) => /^(?:sign\s*in|log\s*in|login|sign\s*up|create account|register)$/i.test(String(item.name || '').trim()))
            || /sign\s*in to continue|log\s*in to continue|account required|captcha|verify you are human|confirm your age/i.test(afterEvidence)
          if (afterSignIn) return { handled: true, message: 'The website now requires sign-in or verification before continuing. Complete that step yourself in the selected Chrome profile, then tell me to continue. I will inspect the page again.' }
          const changed = Boolean(after?.success && (
            String(after.title || '') !== pageTitle ||
            !afterControls.some((item: any) => String(item.name || '').trim().toLocaleLowerCase() === 'start game') ||
            (Array.isArray(after.visible_text) && after.visible_text.join(' ') !== visibleText.join(' '))
          ))
          return { handled: true, message: changed
            ? 'Clicked the exact Start Game button. The page changed, so the action is verified.'
            : 'Clicked the exact Start Game button, but the page did not visibly change. I cannot confirm that the game started.' }
        }
        if (startButtons.length > 1) return { handled: true, message: 'I found multiple Start Game buttons and cannot safely choose between them.' }
        // No exact accessible button: retain the vision planner rather than guessing coordinates.
      }

      const hasSignInControl = controls.some((item: any) => /^(?:sign\s*in|log\s*in|login|sign\s*up|create account|register)$/i.test(String(item.name || '').trim()))
      const clickMatch = goal.match(/^(?:please\s+)?click\s+(?:on\s+)?(?:the\s+)?(.+?)[.!?]*$/i)
      const directClickTarget = String(clickMatch?.[1] || '')
        .replace(/\s+button$/i, '')
        .replace(/^["'“”]+|["'“”]+$/g, '')
        .trim()
      if (directClickTarget && !startGameRequest && directClickTarget.length <= 80) {
        const clickableTypes = new Set(['button', 'hyperlink', 'link', 'menuitem', 'tabitem', 'splitbutton'])
        const exactTargets = controls.filter((item: any) =>
          item.enabled !== false &&
          String(item.name || '').trim().toLocaleLowerCase() === directClickTarget.toLocaleLowerCase() &&
          clickableTypes.has(String(item.control_type || '').toLocaleLowerCase())
        )
        const normalizedRequest = directClickTarget.replace(/[^a-z0-9]+/gi, ' ').trim()
        const fuzzyCandidates = exactTargets.length ? [] : controls
          .filter((item: any) => item.enabled !== false && clickableTypes.has(String(item.control_type || '').toLocaleLowerCase()))
          .map((item: any) => ({ item, distance: normalizedControlDistance(directClickTarget, String(item.name || '')) }))
          .filter((entry: any) => entry.distance === 1 && normalizedRequest.length >= 6)
          .sort((a: any, b: any) => a.distance - b.distance)
        const bestFuzzy = fuzzyCandidates.length === 1 ? [fuzzyCandidates[0].item] : []
        const selectedTargets = exactTargets.length ? exactTargets : bestFuzzy
        if (exactTargets.length > 1 || (!exactTargets.length && fuzzyCandidates.length > 1)) {
          return { handled: true, message: 'I found more than one possible control matching "' + directClickTarget + '". I will not guess which one you meant.' }
        }
        if (selectedTargets.length === 0 && isWebsite && hasSignInControl) {
          return { handled: true, message: 'I could not find "' + directClickTarget + '" on the current page. It shows sign-in controls; if this feature requires an account, sign in yourself in the selected Chrome profile and try again.' }
        }
        if (selectedTargets.length === 1) {
          stage = 'checking the action policy'
          const policyMessage = await integrityMessage(goal, activityContext)
          if (policyMessage) return { handled: true, message: policyMessage }
          const target = selectedTargets[0]
          stage = 'clicking "' + directClickTarget + '"'
          const clicked = await companionJson('/ui/action', 'POST', {
            window_id: windowId,
            action: 'click',
            control_name: String(target.name),
            control_type: String(target.control_type),
            automation_id: String(target.automation_id || ''),
            app: pageTitle,
          })
          if (clicked?.requires_confirmation) return { handled: true, message: String(clicked.message || 'This action needs your confirmation.') }
          if (!clicked?.success) {
            return { handled: true, message: 'I found "' + directClickTarget + '" but could not activate it. ' + String(clicked?.error || 'The click was not completed.') }
          }
          await new Promise(resolve => window.setTimeout(resolve, 900))
          stage = 'verifying "' + directClickTarget + '"'
          const after = isWebsite
            ? await companionJson('/website/inspect', 'POST', { window_id: windowId }).catch(() => null)
            : await companionJson('/ui/inspect', 'POST', { window_id: windowId }).catch(() => null)
          const afterControls = Array.isArray(after?.controls) ? after.controls : []
          const afterText = Array.isArray(after?.visible_text) ? after.visible_text.join(' ') : ''
          const afterEvidence = [after?.title || '', afterText, ...afterControls.map((item: any) => String(item.name || ''))].join(' ').toLocaleLowerCase()
          const afterSignInControl = afterControls.some((item: any) => /^(?:sign\s*in|log\s*in|login|sign\s*up|create account|register)$/i.test(String(item.name || '').trim()))
          const afterGateText = /sign\s*in to continue|log\s*in to continue|account required|captcha|verify you are human|confirm your age|accept cookies to continue/i.test(afterEvidence)
          if (isWebsite && ((!hasSignInControl && afterSignInControl) || afterGateText)) {
            return { handled: true, message: 'The website now requires sign-in or verification before continuing. Complete that step yourself in the selected Chrome profile, then tell me to continue. I will inspect the page again.' }
          }
          const changed = Boolean(after?.success && (
            String(after.title || '') !== pageTitle ||
            !afterControls.some((item: any) => String(item.name || '').trim().toLocaleLowerCase() === directClickTarget.toLocaleLowerCase()) ||
            (isWebsite && afterText !== visibleText.join(' '))
          ))
          return {
            handled: true,
            message: changed
              ? 'Clicked the exact "' + directClickTarget + '" control and verified that the page changed.'
              : 'Clicked the exact "' + directClickTarget + '" control, but the page did not visibly change. I cannot confirm the result.',
          }
        }
      }

      stage = 'requesting the AI action plan'
      const response = await apiFetch('/api/desktop/agent/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal, page_title: pageTitle, visible_text: visibleText, accessible_controls: controls,
          activity_context: activityContext,
          image_data_url: 'data:image/jpeg;base64,' + screenshot.image_base64,
          action_history: history, phase: readinessOnly ? 'automatic page readiness inspection' : (step === 0 ? 'understand and act' : 'reassess the updated screen'),
        }),
      })
      const plan = await response.json().catch(() => null)
      if (!response.ok || !plan?.success) return { handled: true, message: 'AI could not safely plan the next action. ' + String(plan?.error || 'No action was taken.') }
      const action = String(plan.action || 'ask')
      const summary = String(plan.summary || plan.reason || 'Next action')
      if (action === 'not_ui') return { handled: false }
      const consequential = /\b(send|submit|publish|delete|remove|purchase|buy|checkout|pay|transfer|share|invite|forward|upload)\b/i.test(String(plan.target_control || '') + ' ' + summary)
      if (consequential && action !== 'confirm') {
        if (plan.target_control && action === 'click') {
          try { localStorage.setItem(PENDING_ACTION_KEY, JSON.stringify({
            window_id: windowId, action: 'click', control_name: String(plan.target_control),
            control_type: String(plan.control_type || ''), automation_id: String(plan.automation_id || ''), app: pageTitle,
          })) } catch { /* no pending confirmation storage */ }
          return { handled: true, message: 'This action may have an external effect: ' + summary + '. Say “confirm” to proceed or “cancel” to stop.' }
        }
        return { handled: true, message: 'This action may have an external effect: ' + summary + '. I have not performed it.' }
      }
      if (action === 'complete') {
        if (readinessOnly) return { handled: true, message: String(plan.summary || 'The website page is ready. I inspected the current screen and found no blocking sign-in, verification, or advertisement overlay.') }
        if (!executed) return { handled: false }
        return { handled: true, message: 'Completed: ' + (summary || 'the requested task') + '. Universal App Control refreshed the target screen after each action.' }
      }
      if (action === 'ask') {
        if (directClickTarget && isWebsite && hasSignInControl) {
          return { handled: true, message: 'I could not find "' + directClickTarget + '" on the current page. It also shows sign-in controls; if this feature requires an account, sign in yourself in the selected Chrome profile and try again.' }
        }
        return { handled: true, message: String(plan.summary || plan.reason || 'I need one clarification before acting.') }
      }
      if (action === 'confirm') {
        if (plan.target_control) {
          const pending = {
            window_id: windowId, action: 'click', control_name: String(plan.target_control),
            control_type: String(plan.control_type || ''), automation_id: String(plan.automation_id || ''),
            app: pageTitle,
          }
          try { localStorage.setItem(PENDING_ACTION_KEY, JSON.stringify(pending)) } catch { /* no pending confirmation storage */ }
          return { handled: true, message: String(plan.summary || 'This action needs your confirmation.') + ' Say “confirm” to proceed or “cancel” to stop.' }
        }
        return { handled: true, message: String(plan.summary || 'This action needs your confirmation.') + ' I have not performed it.' }
      }

      let result: any = null
      if (action === 'click' || action === 'hover' || action === 'type_text' || action === 'press_key') {
        stage = 'performing the ' + action + ' action'
        result = await companionJson('/ui/action', 'POST', {
          window_id: windowId, action, control_name: String(plan.target_control || ''),
          control_type: String(plan.control_type || ''), automation_id: String(plan.automation_id || ''),
          text: String(plan.text || ''), key: String(plan.key || ''), app: pageTitle,
        })
        if (result?.requires_confirmation) {
          const pending = {
            window_id: windowId, action: 'click', control_name: String(plan.target_control || ''),
            control_type: String(plan.control_type || ''), automation_id: String(plan.automation_id || ''), app: pageTitle,
          }
          try { localStorage.setItem(PENDING_ACTION_KEY, JSON.stringify(pending)) } catch { /* no pending confirmation storage */ }
          return { handled: true, message: String(result.message || 'This action needs your confirmation.') + ' Say “confirm” to proceed or “cancel” to stop.' }
        }
      } else if (action === 'hover_point') {
        stage = 'hovering over the planned target'
        result = await companionJson('/ui/hover-point', 'POST', { window_id: windowId, x: plan.x, y: plan.y })
      } else if (action === 'click_point') {
        stage = 'clicking the planned visual target'
        result = await companionJson('/ui/click-point', 'POST', { window_id: windowId, x: plan.x, y: plan.y })
      } else if (action === 'drag') {
        result = await companionJson('/ui/drag-point', 'POST', {
          window_id: windowId, start_x: plan.start_x, start_y: plan.start_y,
          end_x: plan.end_x, end_y: plan.end_y,
        })
      } else if (action === 'scroll') {
        const key = String(plan.direction).toLowerCase() === 'up' ? 'PAGEUP' : 'PAGEDOWN'
        result = await companionJson('/ui/action', 'POST', { window_id: windowId, action: 'press_key', key })
      }
      if (!result?.success) return { handled: true, message: 'Universal App Control could not complete the planned action. ' + String(result?.error || result?.message || 'The action failed.') }
      executed++
      history.push({ action, summary })
      await new Promise(resolve => window.setTimeout(resolve, (action === 'hover' || action === 'hover_point') ? 950 : 650))
    }
    return { handled: true, message: 'I performed ' + executed + ' action(s), but the AI did not yet verify the final result. I stopped rather than claiming completion.' }
  } catch (error) {
    return { handled: true, message: 'The AI Windows agent stopped safely while ' + stage + '. ' + (error instanceof Error ? error.message : 'Check that Universal App Control is running.') }
  }
}

export async function executeWebsiteMusicCommand(
  provider: string,
  action: 'open' | 'search' | 'play' | 'pause' | 'stop' | 'resume' | 'next' | 'previous',
  query = '',
): Promise<{ success: boolean; opened: boolean; playbackStarted: boolean; verified: boolean; message: string }> {
  const key = provider.trim().toLocaleLowerCase()
  const bases: Record<string, string> = {
    youtube: 'https://www.youtube.com/results?search_query=',
    'youtube music': 'https://music.youtube.com/search?q=',
    'apple music': 'https://music.apple.com/us/search?term=',
    soundcloud: 'https://soundcloud.com/search/sounds?q=',
  }
  const homes: Record<string, string> = {
    youtube: 'https://www.youtube.com/',
    'youtube music': 'https://music.youtube.com/',
    'apple music': 'https://music.apple.com/',
    soundcloud: 'https://soundcloud.com/',
  }
  if (['pause', 'stop', 'resume', 'next', 'previous'].includes(action)) {
    return { success: false, opened: false, playbackStarted: false, verified: false, message: provider + ' playback controls are not integrated yet.' }
  }
  const base = bases[key]
  if (!base) return { success: false, opened: false, playbackStarted: false, verified: false, message: provider + ' does not have a Universal App Control music adapter yet.' }
  const url = action === 'open' || !query ? homes[key] : base + encodeURIComponent(query)
  try {
    const opened = await companionJson('/open-url', 'POST', { url })
    if (!opened?.success) throw new Error(opened?.error || 'The Universal App Control did not confirm the website opening.')
    if (action !== 'play') {
      return { success: true, opened: true, playbackStarted: false, verified: true, message: 'Opened ' + provider + (query ? ' search for “' + query + '”.' : '.') }
    }
    await new Promise(resolve => window.setTimeout(resolve, 1300))
    const host = new URL(url).hostname.replace(/^www\./, '').toLocaleLowerCase()
    const windowsData = await companionJson('/windows')
    const candidates = (Array.isArray(windowsData?.windows) ? windowsData.windows : [])
      .filter((item: any) => String(item.title || '').toLocaleLowerCase().includes(host.split('.')[0]))
    if (candidates.length !== 1) {
      return { success: false, opened: true, playbackStarted: false, verified: false, message: 'Opened ' + provider + ' search for “' + query + '”, but Universal App Control could not identify one browser window to control.' }
    }
    const inspected = await companionJson('/ui/inspect', 'POST', { window_id: candidates[0].window_id })
    const playControls = (Array.isArray(inspected?.controls) ? inspected.controls : [])
      .filter((control: any) => control.enabled && control.control_type === 'Button' &&
        /^(?:play|play all|listen|listen now|shuffle play)$/i.test(String(control.name || '').trim()))
    if (playControls.length !== 1) {
      return { success: false, opened: true, playbackStarted: false, verified: false, message: 'Opened ' + provider + ' search for “' + query + '”, but I could not identify one unambiguous Play control. Playback was not started.' }
    }
    const clicked = await companionJson('/ui/action', 'POST', {
      window_id: candidates[0].window_id,
      action: 'click',
      control_name: playControls[0].name,
      control_type: playControls[0].control_type,
      automation_id: playControls[0].automation_id,
    })
    if (!clicked?.success) {
      return { success: false, opened: true, playbackStarted: false, verified: false, message: 'Opened ' + provider + ' search, but the Play action failed: ' + (clicked?.error || clicked?.message || 'The control did not complete.') }
    }
    await new Promise(resolve => window.setTimeout(resolve, 900))
    const after = await companionJson('/ui/inspect', 'POST', { window_id: candidates[0].window_id }).catch(() => null)
    const pauseControls = (Array.isArray(after?.controls) ? after.controls : [])
      .filter((control: any) => control.enabled && control.control_type === 'Button' &&
        /^(?:pause|pause playback|pause video|pause music)(?:\b|\s|$)/i.test(String(control.name || '').trim()))
    const verified = pauseControls.length === 1
    return verified
      ? { success: true, opened: true, playbackStarted: true, verified: true, message: 'Playback verified on ' + provider + ' for “' + query + '”. Universal App Control sees the active Pause control.' }
      : { success: false, opened: true, playbackStarted: false, verified: false, message: 'The companion clicked Play on ' + provider + ', but it could not verify an active Pause state. Playback may not have started, so I will not claim it is playing.' }
  } catch (error) {
    return { success: false, opened: false, playbackStarted: false, verified: false, message: 'I could not control ' + provider + '. ' + (error instanceof Error ? error.message : 'Check the Universal App Control.') }
  }
}
export async function executeWindowsUiCommand(input: string): Promise<{ handled: boolean; message?: string }> {
  const text = input.trim()
  let pending: PendingWindowsAction | null = null
  try { pending = JSON.parse(localStorage.getItem(PENDING_ACTION_KEY) || 'null') as PendingWindowsAction | null } catch { pending = null }
  if (pending && /^(?:cancel|never mind|don't do it|do not do it)$/i.test(text)) {
    localStorage.removeItem(PENDING_ACTION_KEY)
    return { handled: true, message: 'Cancelled the pending Windows action.' }
  }
  if (pending && /^(?:confirm|yes|do it|proceed)$/i.test(text)) {
    try {
      const result = await companionJson('/ui/action', 'POST', { ...pending, confirmed: true })
      localStorage.removeItem(PENDING_ACTION_KEY)
      if (!result?.success) return { handled: true, message: result?.message || 'The Windows action did not complete.' }
      rememberSuccessfulAppAction(pending.app, 'other', pending.action)
      const detail = pending.action === 'type_text'
        ? (result.verified ? 'Text entered and verified in ' : 'Text entry completed but not verified in ') + pending.control_name + ' in ' + pending.app + '.'
        : 'Confirmed and clicked ' + pending.control_name + ' in ' + pending.app + '.'
      return { handled: true, message: detail }
    } catch (error) {
      return { handled: true, message: 'The confirmed action failed. ' + (error instanceof Error ? error.message : 'Companion error.') }
    }
  }
  // Bounded website-design loop: inspect, independently locate targets, act, then verify.
  const addComponent = text.match(/^(?:please\s+)?(?:add|place)\s+(?:the\s+)?(.+?)(?:\s+(?:to|onto)\s+(?:the\s+)?phone)?[.!?]*$/i)
  const presentPhone = /^(?:please\s+)?(?:present|show)\s+(?:the\s+)?(?:phone|iphone|design|it)[.!?]*$/i.test(text)
  if ((addComponent && /pro\s*max\s*(?:cam|camera)/i.test(addComponent[1])) || presentPhone) {
    try {
      const site = await companionJson('/website/inspect')
      if (!site?.success || !site.window_id) return { handled: true, message: 'I could not inspect the active website. Open the design page in the foreground and try again.' }
      const currentContext = getCurrentActivityContext({
        title: String(site.title || 'Website'),
        visible_text: Array.isArray(site.visible_text) ? site.visible_text.slice(0, 100) : [],
        controls: Array.isArray(site.controls) ? site.controls.slice(0, 120) : [],
      })
      const policyMessage = await integrityMessage(text, currentContext)
      if (policyMessage) return { handled: true, message: policyMessage }
      const locate = async (target: string, mode: 'activity' | 'draggable_item' | 'drop_target' = 'activity') => {
        const shot = await companionJson('/ui/screenshot', 'POST', { window_id: site.window_id })
        if (!shot?.success || !shot.image_base64) throw new Error('The website screenshot was unavailable.')
        const response = await apiFetch('/api/desktop/website/visual-match', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requested_activity: target, locate_mode: mode, page_title: site.title,
            visible_text: Array.isArray(site.visible_text) ? site.visible_text.slice(0, 100) : [],
            activity_context: currentContext,
            accessible_controls: Array.isArray(site.controls) ? site.controls.slice(0, 80) : [],
            image_data_url: 'data:image/jpeg;base64,' + shot.image_base64 }),
        })
        const match = await response.json().catch(() => null)
        if (!response.ok || !match?.success || match.confidence < 0.80) throw new Error(String(match?.reason || match?.error || 'AI could not identify a unique visual target with enough confidence.'))
        return match
      }
      if (presentPhone) {
        const target = await locate('the Present button for presenting the finished iPhone design')
        const clicked = await companionJson('/ui/click-point', 'POST', { window_id: site.window_id, x: target.x, y: target.y })
        if (!clicked?.success) throw new Error('Universal App Control could not click the Present control.')
        await new Promise(resolve => window.setTimeout(resolve, 900))
        const after = await companionJson('/website/inspect').catch(() => null)
        const shot = await companionJson('/ui/screenshot', 'POST', { window_id: String(after?.window_id || site.window_id) })
        const verifyResponse = await apiFetch('/api/desktop/website/visual-match', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requested_activity: 'Present the iPhone design', verification_goal: 'The website has entered a presentation or preview state for the designed phone, rather than still showing the editable design canvas.', verify_after_click: true, page_title: String(after?.title || site.title), visible_text: after?.visible_text || site.visible_text || [], activity_context: getCurrentActivityContext({ title: String(after?.title || site.title), visible_text: after?.visible_text || site.visible_text || [], controls: after?.controls || site.controls || [] }), accessible_controls: after?.controls || [], image_data_url: 'data:image/jpeg;base64,' + shot.image_base64 }),
        })
        const verified = await verifyResponse.json().catch(() => null)
        if (!verifyResponse.ok || !verified?.opened || verified.confidence < 0.80) return { handled: true, message: 'I clicked Present, but the screenshot did not clearly confirm presentation mode. I cannot report it as completed.' }
        return { handled: true, message: 'The phone design is now in presentation mode. I verified the preview on screen.' }
      }
      const item = await locate('Pro Max Camera', 'draggable_item')
      const phone = await locate('phone mockup drop area', 'drop_target')
      if (Math.hypot(item.x - phone.x, item.y - phone.y) < 0.08) throw new Error('The camera item and phone drop area were not distinguishable.')
      const dragged = await companionJson('/ui/drag-point', 'POST', { window_id: site.window_id, start_x: item.x, start_y: item.y, end_x: phone.x, end_y: phone.y })
      if (!dragged?.success) throw new Error(dragged?.error || 'The drag action failed.')
      await new Promise(resolve => window.setTimeout(resolve, 1000))
      const after = await companionJson('/website/inspect').catch(() => null)
      const shot = await companionJson('/ui/screenshot', 'POST', { window_id: String(after?.window_id || site.window_id) })
      const verifyResponse = await apiFetch('/api/desktop/website/visual-match', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requested_activity: 'Add Pro Max Camera to the iPhone design', verification_goal: 'A Pro Max Camera component is visibly placed on or integrated into the central iPhone mockup, not merely highlighted in the palette.', verify_after_click: true, page_title: String(after?.title || site.title), visible_text: after?.visible_text || site.visible_text || [], activity_context: getCurrentActivityContext({ title: String(after?.title || site.title), visible_text: after?.visible_text || site.visible_text || [], controls: after?.controls || site.controls || [] }), accessible_controls: after?.controls || [], image_data_url: 'data:image/jpeg;base64,' + shot.image_base64 }),
      })
      const verified = await verifyResponse.json().catch(() => null)
      if (!verifyResponse.ok || !verified?.opened || verified.confidence < 0.80) return { handled: true, message: 'I performed the drag, but the screenshot did not confirm that Pro Max Camera was added to the phone. Please check the design; I will not claim it succeeded.' }
      return { handled: true, message: 'Pro Max Camera was added to the iPhone design. I verified that it appears on the phone mockup.' }
    } catch (error) {
      return { handled: true, message: 'I could not safely complete that website design action. ' + (error instanceof Error ? error.message : 'Visual control failed.') }
    }
  }

  const websiteSelection = text.match(/^(?:please\s+)?(?:click|tap|press|hit|select|choose|activate|start|play|add|place|use|present|show)\s+(?:(?:on|at)\s+)?(?:the\s+)?(.+?)(?:\s+(?:button|link|tab|control|option))?[.!?]*$/i)
  // A bare domain after "open" is navigation, not a page-control selection.
  const isBareWebsiteOpen = /^\s*(?:please\s+)?open\s+(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z]{2,})+(?:\/[^\s]*)?[.!?]*\s*$/i.test(text)
  if (websiteSelection && !isBareWebsiteOpen) {
    let site: WebsiteInspection | null = null
    try { site = JSON.parse(localStorage.getItem('visionary-opened-website-context-v1') || 'null') as WebsiteInspection | null } catch { site = null }
    {
      // Visionary Nexus is foreground while the user types. Reactivate the last explicitly opened website before inspecting.
      let targetDomain = ''
      let targetProfile = ''
      let targetWindow = ''
      try { targetDomain = localStorage.getItem('visionary-target-website-domain-v1') || ''; targetProfile = localStorage.getItem('visionary-target-website-profile-directory-v1') || ''; targetWindow = localStorage.getItem('visionary-target-website-window-id-v1') || '' } catch { targetDomain = '' }
      if (targetDomain) {
        const activation = await companionJson('/website/activate', 'POST', { domain: targetDomain, profile_directory: targetProfile, window_id: targetWindow }).catch(() => null)
        if (!activation?.success) return { handled: true, message: 'I could not switch to the website you last opened (' + targetDomain + '). I did not inspect or click the Visionary Nexus tab. ' + String(activation?.error || 'Open the target website and try again.') }
      }
      const freshInspection = await companionJson('/website/inspect').catch(() => null)
      if (freshInspection?.success && freshInspection.window_id && Array.isArray(freshInspection.controls)) {
        site = {
          window_id: String(freshInspection.window_id), title: String(freshInspection.title || site?.title || 'Website'),
          process_name: String(freshInspection.process_name || site?.process_name || ''),
          visible_text: Array.isArray(freshInspection.visible_text) ? freshInspection.visible_text.slice(0, 100) : [],
          controls: freshInspection.controls.slice(0, 100),
        }
        try { localStorage.setItem('visionary-opened-website-context-v1', JSON.stringify(site)) } catch { /* use fresh in-memory inspection */ }
      }
      if (site?.window_id && Array.isArray(site.controls)) {
      // Refresh the active page before using a stored handle; browser handles
      // can change when tabs or windows are replaced.
      const freshInspection = await companionJson('/website/inspect').catch(() => null)
      if (freshInspection?.success && freshInspection.window_id && Array.isArray(freshInspection.controls)) {
        site = {
          window_id: String(freshInspection.window_id),
          title: String(freshInspection.title || site.title),
          process_name: String(freshInspection.process_name || site.process_name),
          visible_text: Array.isArray(freshInspection.visible_text) ? freshInspection.visible_text.slice(0, 100) : [],
          controls: freshInspection.controls.slice(0, 100),
        }
        try { localStorage.setItem('visionary-opened-website-context-v1', JSON.stringify(site)) } catch { /* refreshed in-memory context remains usable */ }
      }
      const pageContext = getCurrentActivityContext({
        title: site.title,
        visible_text: site.visible_text || [],
        controls: site.controls || [],
      })
      const policyMessage = await integrityMessage(text, pageContext)
      if (policyMessage) return { handled: true, message: policyMessage }
      const requested = websiteSelection[1].trim().toLocaleLowerCase()
      const actionable = site.controls.filter(control =>
        control.enabled && ['Button', 'Hyperlink', 'Link', 'MenuItem', 'TabItem', 'SplitButton', 'CheckBox', 'RadioButton', 'ToggleButton', 'ListItem', 'TreeItem', 'ComboBox', 'DropDownButton'].includes(control.control_type)
      )
      const exact = actionable.filter(control => control.name.trim().toLocaleLowerCase() === requested)
      let selectedLabel = ''
      let clickResult: any = null
      let clickMethod: 'accessibility' | 'visual' = 'accessibility'

      // Stage 1: click only one exact accessible match. Similar labels are
      // deliberately not guessed here; they go through visual AI below.
      if (exact.length === 1) {
        const item = exact[0]
        const payload = {
          window_id: site.window_id, action: 'click', control_name: item.name,
          control_type: item.control_type, automation_id: item.automation_id || '',
          app: site.title,
        }
        clickResult = await companionJson('/ui/action', 'POST', payload)
        selectedLabel = item.name
        if (clickResult?.requires_confirmation) {
          localStorage.setItem(PENDING_ACTION_KEY, JSON.stringify(payload))
          return { handled: true, message: clickResult.message || 'This website action needs confirmation. Say “confirm” to proceed or “cancel” to stop.' }
        }
        if (!clickResult?.success) {
          // The accessibility tree can expose a browser-page control that UIA cannot invoke.
          // Fall through to the authenticated visual matcher instead of stopping here.
          clickResult = null
          selectedLabel = ''
        }
      }
      if (!clickResult?.success) {
        // Stage 2: use a screenshot and a vision model to locate an exact or
        // clearly similar activity. Never click when the model is uncertain.
        try {
          const screenshot = await companionJson('/ui/screenshot', 'POST', { window_id: site.window_id })
          if (!screenshot?.success || !screenshot?.image_base64) {
            return { handled: true, message: 'I could not identify “' + websiteSelection[1] + '” through accessibility, and Universal App Control could not capture the website for visual inspection. Please click the activity button yourself, then tell me when it is open.' }
          }
          const visualResponse = await apiFetch('/api/desktop/website/visual-match', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              requested_activity: websiteSelection[1],
              page_title: site.title,
              visible_text: site.visible_text || [],
              activity_context: pageContext,
              accessible_controls: actionable.slice(0, 80),
              image_data_url: 'data:image/jpeg;base64,' + screenshot.image_base64,
            }),
          })
          const visual = await visualResponse.json().catch(() => null)
          if (!visualResponse.ok || !visual?.success || visual.confidence < 0.80) {
            const reason = String(visual?.reason || visual?.error || 'The visual inspection could not identify one sufficiently clear match.')
            return { handled: true, message: 'I inspected the visible website, but I could not confidently identify “' + websiteSelection[1] + '”. ' + reason + ' Please click the activity button yourself, then tell me when it is open.' }
          }
          const clicked = await companionJson('/ui/click-point', 'POST', {
            window_id: site.window_id, x: visual.x, y: visual.y,
          })
          if (!clicked?.success) {
            return { handled: true, message: 'I found a likely match (“' + String(visual.label || websiteSelection[1]) + '”), but Universal App Control could not click it. Please click it yourself.' }
          }
          selectedLabel = String(visual.label || websiteSelection[1])
          clickResult = clicked
          clickMethod = 'visual'
        } catch (error) {
          return { handled: true, message: 'I could not confidently identify “' + websiteSelection[1] + '” using visual inspection. ' + (error instanceof Error ? error.message : 'The visual AI service is unavailable.') + ' Please click the activity button yourself, then tell me when it is open.' }
        }
      }

      await new Promise(resolve => window.setTimeout(resolve, 1100))
      const after = await companionJson('/website/inspect').catch(() => null)
      const beforeText = (site.visible_text || []).join(' ').toLocaleLowerCase()
      const afterText = (Array.isArray(after?.visible_text) ? after.visible_text : []).join(' ').toLocaleLowerCase()
      const titleChanged = Boolean(after?.success && String(after.title || '') !== site.title)
      const textChanged = Boolean(after?.success && afterText !== beforeText)
      const targetDisappeared = Boolean(after?.success && !(
        Array.isArray(after.controls) ? after.controls : []
      ).some((control: any) => String(control.name || '').toLocaleLowerCase() === selectedLabel.toLocaleLowerCase()))
      let visualVerified = false
      try {
        const afterScreenshot = await companionJson('/ui/screenshot', 'POST', { window_id: String(after?.window_id || site.window_id) })
        if (afterScreenshot?.success && afterScreenshot?.image_base64) {
          const verifyResponse = await apiFetch('/api/desktop/website/visual-match', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              requested_activity: websiteSelection[1],
              page_title: String(after?.title || site.title),
              visible_text: Array.isArray(after?.visible_text) ? after.visible_text.slice(0, 100) : site.visible_text || [],
              activity_context: getCurrentActivityContext({
                title: String(after?.title || site.title),
                visible_text: Array.isArray(after?.visible_text) ? after.visible_text.slice(0, 100) : site.visible_text || [],
                controls: Array.isArray(after?.controls) ? after.controls.slice(0, 120) : site.controls || [],
              }),
              accessible_controls: Array.isArray(after?.controls) ? after.controls.slice(0, 80) : [],
              image_data_url: 'data:image/jpeg;base64,' + afterScreenshot.image_base64,
              verify_after_click: true,
            }),
          })
          const verification = await verifyResponse.json().catch(() => null)
          visualVerified = Boolean(verifyResponse.ok && verification?.success && verification?.opened && verification.confidence >= 0.80)
        }
      } catch { /* retain conservative UIA verification result */ }
      const changed = Boolean((after?.success && (titleChanged || textChanged || targetDisappeared)) || visualVerified)
      if (changed) {
        try {
          localStorage.setItem('visionary-opened-website-context-v1', JSON.stringify({
            window_id: String(after?.window_id || site.window_id),
            title: String(after?.title || site.title),
            process_name: String(after?.process_name || site.process_name),
            visible_text: Array.isArray(after?.visible_text) ? after.visible_text : [],
            controls: Array.isArray(after?.controls) ? after.controls : [],
          }))
        } catch { /* retain previous inspection context */ }
        rememberSuccessfulAppAction(site.title, 'browser', 'website_control')
        return { handled: true, message: (clickMethod === 'visual' ? 'Visual inspection identified and selected “' : 'Selected “') + selectedLabel + '”. Universal App Control confirmed the website changed to “' + String(after?.title || 'the selected activity') + '”.' }
      }
      return { handled: true, message: (clickMethod === 'visual' ? 'I visually located “' : 'Universal App Control clicked “') + selectedLabel + '”, but I could not verify that the requested activity opened. I will not report it as successful. Please click the activity button yourself if it has not opened.' }
      }
    }
  }
  const click = text.match(/^(?:please\s+)?click\s+(?:the\s+)?(.+?)(?:\s+button)?\s+in\s+(.+?)[.!?]*$/i)
  const type = text.match(/^(?:please\s+)?type\s+["']([\s\S]{1,2000})["']\s+into\s+["']([^"']{1,120})["']\s+in\s+(.+?)[.!?]*$/i)
  if (!click && !type) return { handled: false }
  const app = (click?.[2] || type?.[3] || '').trim()
  const control = (click?.[1] || type?.[2] || '').trim()
  const action = click ? 'click' : 'type_text'
  const windowsData = await companionJson('/windows')
  const windows = Array.isArray(windowsData?.windows) ? windowsData.windows : []
  const candidates = windows.filter((item: any) => String(item.title || '').toLocaleLowerCase().includes(app.toLocaleLowerCase()) || String(item.process_name || '').toLocaleLowerCase().includes(app.toLocaleLowerCase()))
  if (candidates.length !== 1) {
    return { handled: true, message: candidates.length ? 'I found multiple ' + app + ' windows. Specify the exact window title.' : 'I could not find a visible window for ' + app + '. Open it first, then try again.' }
  }
  const windowId = String(candidates[0].window_id)
  const inspected = await companionJson('/ui/inspect', 'POST', { window_id: windowId })
  const controls = Array.isArray(inspected?.controls) ? inspected.controls : []
  const policyMessage = await integrityMessage(text, getCurrentActivityContext({
    app_name: app,
    title: String(inspected?.title || app),
    visible_text: Array.isArray(inspected?.visible_text) ? inspected.visible_text.slice(0, 100) : [],
    controls: controls.slice(0, 120),
  }))
  if (policyMessage) return { handled: true, message: policyMessage }
  const matches = controls.filter((item: any) => {
    const name = String(item.name || '').trim().toLocaleLowerCase()
    return name === control.toLocaleLowerCase() || name.includes(control.toLocaleLowerCase())
  })
  const exact = matches.filter((item: any) => String(item.name || '').trim().toLocaleLowerCase() === control.toLocaleLowerCase())
  const selected = exact.length ? exact : matches
  if (selected.length !== 1) {
    return { handled: true, message: selected.length ? 'I found more than one control matching “' + control + '” in ' + app + '. Use a more specific control name.' : 'I could not find a visible control named “' + control + '” in ' + app + '.' }
  }
  const item = selected[0]
  if (item.name === '[sensitive control]') return { handled: true, message: 'I will not interact with password or security-code fields.' }
  const payload: PendingWindowsAction = {
    window_id: windowId, action, control_name: String(item.name || control),
    control_type: String(item.control_type || ''), automation_id: String(item.automation_id || ''), app,
    ...(type ? { text: type[1] } : {}),
  }
  const result = await companionJson('/ui/action', 'POST', payload)
  if (result?.requires_confirmation) {
    localStorage.setItem(PENDING_ACTION_KEY, JSON.stringify(payload))
    return { handled: true, message: result.message || 'This action needs your confirmation. Say “confirm” to proceed or “cancel” to stop.' }
  }
  if (!result?.success) return { handled: true, message: result?.message || 'The Windows control action failed.' }
  rememberSuccessfulAppAction(app, 'other', action)
  if (action === 'type_text' && !result.verified) {
    return { handled: true, message: 'Text was entered in ' + app + ', but the target field did not confirm it. Check the app before retrying.' }
  }
  return { handled: true, message: action === 'type_text'
    ? 'Entered and verified text in “' + item.name + '” in ' + app + '.'
    : 'Clicked “' + item.name + '” in ' + app + '.' }
}
