import { useEffect, useState, type FormEvent } from 'react'
import { Capacitor } from '@capacitor/core'
import { API_URL, OAUTH_API_URL, apiFetch, readJson, setSession, type AuthUser } from '../services/api'

type Props = { onAuthenticated: () => void }
type Provider = { id: string; name: string; configured: boolean | null }

export default function AuthScreen({ onAuthenticated }: Props) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [backendUrl, setBackendUrl] = useState(() => {
    try { return window.localStorage.getItem('visionary.backend_url') || '' } catch { return '' }
  })
  const [providerError, setProviderError] = useState('')
  const [backendSaveError, setBackendSaveError] = useState('')
  const isNative = Capacitor.isNativePlatform()
  const [providers, setProviders] = useState<Provider[]>([
    { id: 'google', name: 'Google', configured: null },
    { id: 'facebook', name: 'Facebook', configured: null },
    { id: 'apple', name: 'Apple', configured: null },
    { id: 'microsoft', name: 'Microsoft', configured: null },
    { id: 'github', name: 'GitHub', configured: null },
  ])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [mode])

  useEffect(() => {
    let active = true
    const providersUrl = import.meta.env.DEV
      ? '/oauth-api/api/auth/providers'
      : OAUTH_API_URL + '/api/auth/providers'
    fetch(providersUrl, { headers: { Accept: 'application/json' } })
      .then(r => { if (!r.ok) throw new Error('Provider status unavailable'); return r.json() })
      .then(data => {
        if (active && Array.isArray(data.providers)) {
          const status = new Map<string, boolean>()
          for (const provider of data.providers as { id?: unknown; configured?: unknown }[]) {
            if (typeof provider.id === 'string' && typeof provider.configured === 'boolean') {
              status.set(provider.id, provider.configured)
            }
          }
          if (status.size > 0) {
            setProviders(current => current.map(provider => ({
              ...provider,
              configured: status.has(provider.id) ? status.get(provider.id) ?? null : null,
            })))
            setProviderError('')
          } else {
            setProviderError('The backend returned an invalid provider status.')
          }
        } else if (active) {
          setProviderError('The backend returned an invalid provider status.')
        }
      })
      .catch(() => {
        if (active) {
          setProviders(current => current.map(provider => ({ ...provider, configured: null })))
          setProviderError(isNative
            ? 'The app cannot reach its Minin backend. Connect it below to load the real provider status.'
            : 'Provider status could not be verified. You can still try signing in.')
        }
      })
    const params = new URLSearchParams(window.location.search)
    if (params.get('oauth_error')) setError('Sign-in was cancelled or could not be completed. Please try again.')
    return () => { active = false }
  }, [isNative])

  async function connectBackend() {
    setBackendSaveError('')
    let candidate = backendUrl.trim()
    while (candidate.endsWith('/')) candidate = candidate.slice(0, -1)
    if (!(candidate.startsWith('http://') || candidate.startsWith('https://'))) {
      setBackendSaveError('Enter a complete API address beginning with http:// or https://.')
      return
    }
    try {
      const response = await fetch(candidate + '/api/auth/providers', {
        headers: { Accept: 'application/json' },
      })
      if (!response.ok) throw new Error('The backend returned HTTP ' + response.status + '.')
      const data = await response.json()
      if (!Array.isArray(data.providers)) throw new Error('This address did not return the Visionary Nexus provider endpoint.')
      window.localStorage.setItem('visionary.backend_url', candidate)
      window.location.reload()
    } catch (err) {
      setBackendSaveError(err instanceof Error
        ? err.message + ' Check the address, server status, and that your phone can reach it.'
        : 'Could not reach this backend address.')
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const response = await apiFetch(mode === 'login' ? '/api/auth/login' : '/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email, password, display_name: displayName }),
      })
      const data = await readJson<{ access_token?: string; user?: AuthUser; detail?: string }>(response)
      if (!response.ok || !data?.access_token || !data.user) {
        throw new Error(data?.detail || 'Authentication failed. Please try again.')
      }
      setSession(data.access_token, data.user)
      onAuthenticated()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not connect to Visionary Nexus.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="minin-signin-screen">
      <section className="minin-signin-card" aria-label="Sign in to Minin">
        <header className="minin-signin-header">
          <img className="minin-signin-logo" src="/minin-wordmark.png" alt="Minin" />
          <h1>{mode === 'login' ? 'Sign in to your hub' : 'Create your account'}</h1>
          <p>Control your Minin smart glasses and workspace</p>
        </header>

        {isNative && (providerError || !API_URL) && (
          <div className="minin-backend-setup">
            <div className="minin-signin-label">CONNECT TO BACKEND</div>
            <p>The mobile app needs your Minin backend address before it can check Google and GitHub sign-in.</p>
            <input
              type="url"
              value={backendUrl}
              onChange={e => setBackendUrl(e.target.value)}
              autoCapitalize="none"
              autoCorrect="off"
              placeholder="https://your-minin-api-domain"
            />
            <button type="button" onClick={connectBackend} className="minin-signin-secondary">
              TEST & SAVE BACKEND
            </button>
            {backendSaveError && <p role="alert" className="minin-signin-error">{backendSaveError}</p>}
            <p className="minin-backend-note">
              For temporary testing on the same Wi-Fi, enter your computer's LAN address with port 8001. For use away from your computer, use the deployed cloud API address.
            </p>
          </div>
        )}

        <section className="minin-provider-section" aria-label="Continue with a provider">
          <div className="minin-provider-grid">
            {providers.map(provider => (
              <button key={provider.id} type="button"
                disabled={provider.configured === false || (provider.configured === null && !providerError)}
                onClick={() => {
                  const startUrl = new URL(OAUTH_API_URL + '/api/auth/oauth/' + provider.id + '/start')
                  const desktopBridge = (window as Window & { visionaryNexusDesktop?: { isDesktop?: boolean } }).visionaryNexusDesktop
                  startUrl.searchParams.set(
                    'frontend_origin',
                    desktopBridge?.isDesktop ? 'visionary-nexus://auth' : window.location.origin,
                  )
                  window.location.assign(startUrl.toString())
                }}
                title={provider.configured === false
                  ? provider.name + ' setup required'
                  : provider.configured === null
                    ? 'Provider status unavailable; sign-in may still be available'
                    : provider.name}
                className="minin-provider-button">
                <span className="minin-provider-name">{provider.name}</span>
                {provider.configured === false && <span className="minin-provider-status">SETUP REQUIRED</span>}
                {provider.configured === null && (
                  <span className="minin-provider-status">
                    {providerError ? 'STATUS UNKNOWN' : 'CHECKING'}
                  </span>
                )}
              </button>
            ))}
          </div>
          {providerError && !isNative && (
            <p className="minin-provider-note" role="status">{providerError}</p>
          )}
          <div className="minin-auth-divider">
            <span />
            <span>OR CONTINUE WITH EMAIL</span>
            <span />
          </div>
        </section>

        <form onSubmit={submit} className="minin-signin-form">
          {mode === 'register' && (
            <label className="minin-signin-field">Name
              <input value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={80}
                autoComplete="name" placeholder="Your name" />
            </label>
          )}
          <label className="minin-signin-field">Email address
            <input type="email" required value={email} onChange={e => setEmail(e.target.value)}
              autoComplete="email" placeholder="you@minin.com" />
          </label>
          <label className="minin-signin-field">Password
            <span className="minin-password-control">
              <input type={showPassword ? 'text' : 'password'} required minLength={mode === 'register' ? 10 : 1} maxLength={128}
                value={password} onChange={e => setPassword(e.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                placeholder={mode === 'register' ? 'At least 10 characters' : 'Enter your password'} />
              <button type="button" className="minin-password-toggle"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword(visible => !visible)}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  {showPassword
                    ? <><path d="M3 3l18 18" /><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" /><path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c5.4 0 9 5.1 9 7a8.8 8.8 0 0 1-2.2 3.2" /><path d="M6.2 6.2C3.9 7.7 3 10.1 3 12c0 1.9 3.6 7 9 7 1.1 0 2.1-.2 3-.6" /></>
                    : <><path d="M3 12s3.2-7 9-7 9 7 9 7-3.2 7-9 7-9-7-9-7Z" /><circle cx="12" cy="12" r="2.5" /></>}
                </svg>
              </button>
            </span>
          </label>
          {error && <p role="alert" className="minin-signin-error">{error}</p>}
          <button disabled={busy} className="minin-signin-primary">
            {busy ? 'PLEASE WAIT...' : mode === 'login' ? 'Sign in to Minin' : 'Create account'}
          </button>
        </form>

        <footer className="minin-signin-footer">
          <p>
            {mode === 'login' ? 'New to Minin?' : 'Already have an account?'}{' '}
            <button type="button" onClick={event => {
              event.currentTarget.blur()
              setMode(mode === 'login' ? 'register' : 'login')
              setError('')
              setShowPassword(false)
              window.scrollTo(0, 0)
            }}>
              {mode === 'login' ? 'Create account' : 'Sign in'}
            </button>
          </p>
          <p className="minin-account-note">Your account is stored by the Minin backend. Passwords are hashed before storage.</p>
          <p className="minin-download-note">
            Need the Windows desktop companion?{' '}
            <a href="/download">Download it here</a>
          </p>
        </footer>
      </section>
    </main>
  )
}
