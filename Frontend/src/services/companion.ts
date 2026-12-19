const COMPANION_URL = 'http://127.0.0.1:8765'

export type CompanionAutomationHealth = {
  success: boolean
  name?: string
  version?: string
  desktop_uia_available?: boolean
  desktop_uia?: { available?: boolean; backend?: string; visible_windows?: number; error?: string }
  browser_setup?: {
    success?: boolean
    connected?: boolean
    browser?: string
    error?: string
    preferred_profile?: string
    preferred_profile_directory?: string
    profile_count?: number
    profiles?: { directory: string; name: string; preferred?: boolean; selected?: boolean }[]
    site_exceptions?: { domain: string; profile_directory: string; profile_name: string }[]
  }
  browser?: { installed?: boolean; connected?: boolean; browser?: string; error?: string }
}

export class CompanionConnectionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CompanionConnectionError'
  }
}

/** Browser-to-local desktop automation bridge. The runtime is bundled and managed by the Minin Windows app. */
export async function companionRequest<T = any>(
  path: string,
  method: 'GET' | 'POST' = 'GET',
  body?: unknown,
  timeoutMs = 12000,
): Promise<T> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(COMPANION_URL + path, {
      method,
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
      body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
      signal: controller.signal,
    })
    const data = await response.json().catch(() => null)
    if (!response.ok && !data?.requires_confirmation) {
      throw new CompanionConnectionError(method + ' ' + path + ' returned HTTP ' + response.status + ': ' + (data?.error || 'Unknown error.'))
    }
    return data as T
  } catch (error) {
    if (error instanceof CompanionConnectionError) throw error
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new CompanionConnectionError('Minin Desktop Automation did not respond in time.')
    }
    throw new CompanionConnectionError('Cannot reach Minin Desktop Automation. Start the Minin Windows app and allow local-network access if Windows asks.')
  } finally {
    window.clearTimeout(timeout)
  }
}

export async function getCompanionAutomationHealth(): Promise<CompanionAutomationHealth> {
  return companionRequest<CompanionAutomationHealth>('/automation/health')
}

export async function inspectCompanionBrowserPage() {
  return companionRequest<any>('/browser/inspect')
}

export async function setCompanionChromeProfile(profileDirectory: string) {
  return companionRequest<{ success: boolean; profile_directory?: string; profile_name?: string; error?: string }>(
    '/browser/profile',
    'POST',
    { profile_directory: profileDirectory },
  )
}
export async function setCompanionChromeProfileException(domain: string, profileDirectory: string) {
  return companionRequest<{ success: boolean; domain?: string; profile_directory?: string; profile_name?: string; error?: string }>(
    '/browser/profile-exception',
    'POST',
    { domain, profile_directory: profileDirectory },
  )
}

export async function removeCompanionChromeProfileException(domain: string) {
  return companionRequest<{ success: boolean; domain?: string; removed?: boolean; error?: string }>(
    '/browser/profile-exception',
    'POST',
    { domain, remove: true },
  )
}
