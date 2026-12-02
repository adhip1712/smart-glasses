// Standalone API adapter for Universal App Control.
// Uses the same backend origin and JWT storage contract as Visionary Nexus,
// without importing or modifying the sign-in system.
const configured = (import.meta.env.VITE_API_URL as string | undefined) || ''
export const API_URL = configured.replace(/\/+$/, '')
const TOKEN_KEY = 'visionary_token'

export function authHeaders(): Record<string, string> {
  try {
    const token = window.localStorage.getItem(TOKEN_KEY)
    return token ? { Authorization: `Bearer ${token}` } : {}
  } catch {
    return {}
  }
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {})
  if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json')
  }
  for (const [key, value] of Object.entries(authHeaders())) headers.set(key, value)
  return fetch(`${API_URL}${path}`, { ...init, headers })
}

export async function readJson<T>(response: Response): Promise<T | null> {
  try { return await response.json() as T } catch { return null }
}
