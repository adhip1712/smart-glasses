import { useEffect, useState } from 'react'
import { apiFetch, readJson } from '../../services/api'
import { companionRequest } from '../../services/companion'

type Candidate = {
  id: string | number
  source: string
  external_id: string
  title: string
  url: string
  description: string
  kind: string
  metadata?: Record<string, unknown>
}
type SavedCapability = Candidate & { id: number; status: string }
type SavedAdapter = { id: number; capability_id: number; adapter_key: string; name: string; definition: Record<string, unknown>; version: number; status: string; health_status: string; rollback_available: boolean }
type CredentialSummary = { adapter_id: string; has_credential: boolean; auth_type?: string | null; header_name?: string | null }

const sourceNames: Record<string, string> = {
  github: 'GitHub', local_tools: 'Local Tools', npm: 'npm', huggingface: 'Hugging Face', mcp: 'MCP Registry',
  docker: 'Docker Hub', apis_io: 'APIs.io', postman: 'Postman', pypi: 'PyPI', openvsx: 'Open VSX',
  gitlab: 'GitLab', nuget: 'NuGet', crates: 'crates.io', maven: 'Maven Central', rubygems: 'RubyGems',
}

export default function CapabilityHub() {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Candidate[]>([])
  const [saved, setSaved] = useState<SavedCapability[]>([])
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [plan, setPlan] = useState<string[]>([])
  const [sourceFilter, setSourceFilter] = useState('all')
  const [packs, setPacks] = useState<{ id: string; name: string; description: string }[]>([])
  const [memory, setMemory] = useState<{ key: string; category: string; value: unknown }[]>([])
  const [memoryKey, setMemoryKey] = useState('')
  const [memoryValue, setMemoryValue] = useState('')
  const [installQueue, setInstallQueue] = useState<{ request_id: number; status: string; capability: Candidate }[]>([])
  const [runtimeInfo, setRuntimeInfo] = useState<{ runtime?: string; local_tools?: { id: string; description: string; available: boolean }[]; adapter_count?: number; pending_review_count?: number; adapter_health?: Record<string, number>; monitoring?: { enabled?: boolean; interval_hours?: number } } | null>(null)
  const [adapters, setAdapters] = useState<SavedAdapter[]>([])
  const [adapterTarget, setAdapterTarget] = useState('')
  const [adapterKey, setAdapterKey] = useState('')
  const [adapterName, setAdapterName] = useState('')
  const [adapterBaseUrl, setAdapterBaseUrl] = useState('')
  const [adapterPath, setAdapterPath] = useState('/')
  const [openApiUrl, setOpenApiUrl] = useState('')
  const [monitoringCounts, setMonitoringCounts] = useState<Record<string, number>>({})
  const [credentials, setCredentials] = useState<CredentialSummary[]>([])
  const [credentialAdapter, setCredentialAdapter] = useState('')
  const [credentialSecret, setCredentialSecret] = useState('')
  const [credentialType, setCredentialType] = useState<'bearer' | 'header'>('bearer')
  const [credentialHeader, setCredentialHeader] = useState('X-API-Key')

  const loadRegistry = async () => {
    try {
      const response = await apiFetch('/api/capabilities/registry')
      const data = await readJson<{ capabilities?: SavedCapability[] }>(response)
      if (response.ok) setSaved(data?.capabilities || [])
    } catch { /* Keep the capability panel usable while offline. */ }
  }

  const loadEcosystem = async () => {
    try {
      const [packResponse, memoryResponse, queueResponse, adapterResponse, monitorResponse] = await Promise.all([
        apiFetch('/api/capabilities/packs'),
        apiFetch('/api/capabilities/memory'),
        apiFetch('/api/capabilities/install-queue'),
        apiFetch('/api/capabilities/adapters'),
        apiFetch('/api/capabilities/monitoring'),
      ])
      const [packData, memoryData, queueData, adapterData, monitorData] = await Promise.all([
        readJson<{ packs?: { id: string; name: string; description: string }[] }>(packResponse),
        readJson<{ memory?: { key: string; category: string; value: unknown }[] }>(memoryResponse),
        readJson<{ requests?: { request_id: number; status: string; capability: Candidate }[] }>(queueResponse),
        readJson<{ adapters?: SavedAdapter[] }>(adapterResponse),
        readJson<{ counts?: Record<string, number> }>(monitorResponse),
      ])
      if (packResponse.ok) setPacks(packData?.packs || [])
      if (memoryResponse.ok) setMemory(memoryData?.memory || [])
      if (queueResponse.ok) setInstallQueue(queueData?.requests || [])
      if (adapterResponse.ok) setAdapters(adapterData?.adapters || [])
      if (monitorResponse.ok) setMonitoringCounts(monitorData?.counts || {})
    } catch { /* Optional ecosystem panels remain available when offline. */ }
  }

  const grantReadOnly = async (id: number) => {
    try {
      const response = await apiFetch('/api/capabilities/registry/' + id + '/permissions', {
        method: 'PUT', body: JSON.stringify({ scopes: ['read_public_data'] }),
      })
      const data = await readJson<{ detail?: string }>(response)
      if (!response.ok) throw new Error(data?.detail || 'Could not save permissions.')
      setStatus('Read-only public-data permission saved.')
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not save permissions.') }
  }

  const queueInstall = async (id: number) => {
    try {
      const response = await apiFetch('/api/capabilities/registry/' + id + '/install-request', { method: 'POST' })
      const data = await readJson<{ status?: string; detail?: string; note?: string }>(response)
      if (!response.ok) throw new Error(data?.detail || 'Could not queue local review.')
      setStatus(data?.note || 'Queued for local review. No code has been executed.')
      await loadEcosystem()
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not queue local review.') }
  }

  const importOpenApi = async () => {
    if (!openApiUrl.trim().startsWith('https://')) { setStatus('Enter an HTTPS OpenAPI JSON document URL.'); return }
    try {
      const data = await companionRequest<{ generated?: number; skipped?: number; note?: string }>('/capabilities/openapi/import', 'POST', { spec_url: openApiUrl.trim() }, 20000)
      setStatus((data.generated || 0) + ' GET-only adapters generated; ' + (data.skipped || 0) + ' operations skipped. Each adapter needs an explicit test.')
      await checkLocalRuntime()
    } catch (error) { setStatus(error instanceof Error ? error.message : 'OpenAPI import failed.') }
  }

  const configureAdapter = async () => {
    const target = saved.find(item => String(item.id) === adapterTarget)
    if (!target || target.status !== 'approved') { setStatus('Select an approved capability first.'); return }
    let host = ''
    try { host = new URL(adapterBaseUrl).hostname } catch { setStatus('Enter a valid HTTPS API base URL.'); return }
    if (!adapterKey.trim() || !adapterName.trim() || !adapterBaseUrl.startsWith('https://')) {
      setStatus('Enter an adapter ID, name and HTTPS API base URL.'); return
    }
    const definition = { id: adapterKey.trim().toLowerCase(), name: adapterName.trim(), method: 'GET',
      base_url: adapterBaseUrl.trim(), allowed_hosts: [host], path: adapterPath.trim() || '/', params: {}, response_format: 'json' }
    try {
      const response = await apiFetch('/api/capabilities/registry/' + target.id + '/adapter', {
        method: 'POST', body: JSON.stringify({ adapter_key: definition.id, name: definition.name,
          base_url: definition.base_url, allowed_hosts: definition.allowed_hosts, path: definition.path,
          params: {}, response_format: 'json', method: 'GET' }),
      })
      const data = await readJson<{ adapter?: SavedAdapter; detail?: string }>(response)
      if (!response.ok || !data?.adapter) throw new Error(data?.detail || 'Could not save adapter.')
      const localSynced = await companionRequest<{ success: boolean }>('/capabilities/adapters', 'POST', definition).then(() => true).catch(() => false)
      setStatus(localSynced ? 'Adapter saved and synced to Minin Desktop. Test it explicitly before relying on it.' : 'Adapter saved to your account. Check Minin Desktop and sync it again for local testing.')
      await loadEcosystem()
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not configure adapter.') }
  }

  const testAdapter = async (adapter: SavedAdapter) => {
    if (!window.confirm('Run this read-only HTTPS GET adapter now?')) return
    try {
      const result = await companionRequest<{ success: boolean; error?: string; status_code?: number }>('/capabilities/adapters/run', 'POST', { adapter_id: adapter.adapter_key, confirmed: true })
      const health = result.success ? 'healthy' : 'failed'
      await apiFetch('/api/capabilities/adapters/' + adapter.id + '/health', { method: 'POST', body: JSON.stringify({ status: health, message: result.error || '' }) })
      setStatus(result.success ? 'Adapter test succeeded (HTTP ' + result.status_code + ').' : 'Adapter test failed: ' + (result.error || 'unknown error'))
      await loadEcosystem()
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Adapter test failed.') }
  }

  const rollbackAdapter = async (adapter: SavedAdapter) => {
    if (!window.confirm('Restore the previous version of this adapter?')) return
    try {
      const response = await apiFetch('/api/capabilities/adapters/' + adapter.id + '/rollback', { method: 'POST' })
      const data = await readJson<{ adapter?: SavedAdapter; detail?: string }>(response)
      if (!response.ok || !data?.adapter) throw new Error(data?.detail || 'Rollback failed.')
      await companionRequest('/capabilities/adapters', 'POST', data.adapter.definition)
      setStatus('Previous adapter configuration restored and synced to Minin Desktop.')
      await loadEcosystem()
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Rollback failed.') }
  }

  const loadLocalCredentials = async () => {
    try {
      const data = await companionRequest<{ credentials?: CredentialSummary[] }>('/capabilities/credentials')
      setCredentials(data.credentials || [])
    } catch { setCredentials([]) }
  }

  const saveLocalCredential = async () => {
    if (!credentialAdapter || !credentialSecret.trim()) { setStatus('Choose an adapter and enter its API key.'); return }
    try {
      await companionRequest('/capabilities/credentials', 'POST', {
        adapter_id: credentialAdapter, secret: credentialSecret,
        auth_type: credentialType, header_name: credentialType === 'bearer' ? 'Authorization' : credentialHeader,
      })
      setCredentialSecret('')
      setStatus('API credential stored locally in Windows Credential Manager. It was not sent to Minin’s server.')
      await loadLocalCredentials()
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not save the local API credential.') }
  }

  const deleteLocalCredential = async (adapterId: string) => {
    if (!window.confirm('Delete this API credential from Windows Credential Manager?')) return
    try {
      await companionRequest('/capabilities/credentials/delete', 'POST', { adapter_id: adapterId })
      setStatus('Local API credential deleted.')
      await loadLocalCredentials()
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not delete the API credential.') }
  }

  const checkLocalRuntime = async () => {
    try {
      const data = await companionRequest<{ runtime?: string; local_tools?: { id: string; description: string; available: boolean }[]; adapter_count?: number; pending_review_count?: number }>('/capabilities/runtime')
      setRuntimeInfo(data)
      await loadLocalCredentials()
      setStatus('Minin local capability runtime connected.')
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not connect to Minin Desktop.') }
  }

  const toggleAutoMonitor = async () => {
    try {
      const enabled = !runtimeInfo?.monitoring?.enabled
      const data = await companionRequest<{ enabled?: boolean }>('/capabilities/monitoring', 'POST', { enabled })
      setRuntimeInfo(current => current ? { ...current, monitoring: { ...current.monitoring, enabled: Boolean(data.enabled), interval_hours: 6 } } : current)
      setStatus(enabled ? 'Automatic local health checks enabled. Minin will test configured GET adapters every six hours.' : 'Automatic local health checks disabled.')
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not update monitoring setting.') }
  }

  const syncLocalQueue = async () => {
    try {
      const data = await companionRequest<{ imported?: number; pending?: number; executed?: boolean }>('/capabilities/review-queue', 'POST', { requests: installQueue })
      setStatus((data.imported || 0) + ' review requests synced to Minin Desktop. No software was installed or executed.')
      await checkLocalRuntime()
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not sync the local review queue.') }
  }

  const saveMemory = async () => {
    const key = memoryKey.trim()
    if (!key || !memoryValue.trim()) { setStatus('Enter a memory key and value.'); return }
    try {
      const response = await apiFetch('/api/capabilities/memory', {
        method: 'PUT', body: JSON.stringify({ key, category: 'preference', value: memoryValue }),
      })
      const data = await readJson<{ detail?: string }>(response)
      if (!response.ok) throw new Error(data?.detail || 'Could not save capability memory.')
      setMemoryKey(''); setMemoryValue('')
      setStatus('Capability memory saved.')
      await loadEcosystem()
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not save capability memory.') }
  }

  useEffect(() => { void loadRegistry(); void loadEcosystem() }, [])

  const search = async () => {
    const clean = query.trim()
    if (clean.length < 2) { setStatus('Enter at least two characters to search.'); return }
    setBusy(true); setStatus('Searching capability sources…'); setPlan([])
    try {
      const response = await apiFetch('/api/capabilities/search?q=' + encodeURIComponent(clean) + '&sources=' + encodeURIComponent(sourceFilter))
      const data = await readJson<{ results?: Candidate[]; errors?: Record<string, string> }>(response)
      if (!response.ok) throw new Error((data as { detail?: string } | null)?.detail || 'Capability search failed.')
      setResults(data?.results || [])
      setErrors(data?.errors || {})
      setStatus((data?.results?.length || 0) + ' results found. Review each source before registering a tool.')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Capability search failed.')
    } finally { setBusy(false) }
  }

  const add = async (item: Candidate) => {
    setStatus('Adding candidate for review…')
    try {
      const response = await apiFetch('/api/capabilities/registry', {
        method: 'POST',
        body: JSON.stringify({ source: item.source, external_id: item.external_id || item.id,
          title: item.title, url: item.url, description: item.description, kind: item.kind,
          metadata: item.metadata || {} }),
      })
      const data = await readJson<{ capability?: SavedCapability; detail?: string }>(response)
      if (!response.ok || !data?.capability) throw new Error(data?.detail || 'Could not register this capability.')
      setStatus(data.capability.title + ' added to the review registry.')
      await loadRegistry()
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not add capability.') }
  }

  const setCapabilityStatus = async (id: number, next: 'approved' | 'rejected' | 'disabled') => {
    try {
      const response = await apiFetch('/api/capabilities/registry/' + id, { method: 'PATCH', body: JSON.stringify({ status: next }) })
      const data = await readJson<{ capability?: SavedCapability; detail?: string }>(response)
      if (!response.ok || !data?.capability) throw new Error(data?.detail || 'Could not update review status.')
      await loadRegistry()
      setStatus('Review status updated. This does not install or execute code.')
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not update review status.') }
  }

  const buildPlan = async (item: Candidate) => {
    try {
      const response = await apiFetch('/api/capabilities/builder/plan', {
        method: 'POST', body: JSON.stringify({ request: query, candidate: item }),
      })
      const data = await readJson<{ plan?: { step: number; name: string; detail: string }[]; detail?: string }>(response)
      if (!response.ok) throw new Error(data?.detail || 'Could not prepare an integration plan.')
      setPlan((data?.plan || []).map(step => step.step + '. ' + step.name + ': ' + step.detail))
      setStatus('Integration review plan prepared. No code has been installed or executed.')
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not prepare plan.') }
  }

  return (
    <section className="glass vn-settings-card rounded-2xl p-5 space-y-4">
      <div className="font-display text-xs tracking-widest uppercase text-emerald-200 border-b border-white/10 pb-3">
        Universal Capability Ecosystem
      </div>
      <p className="font-mono text-[10px] leading-relaxed text-white/45">
        Search public catalogues for APIs, local libraries, AI models, MCP servers, containers and developer tools. Results are untrusted until reviewed. Minin never executes discovered code automatically.
      </p>
      <div className="flex flex-col sm:flex-row gap-2">
        <input value={query} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !busy) void search() }}
          placeholder="Search a capability, e.g. Stockfish, OCR, speech-to-text"
          className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/25 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400" />
        <select value={sourceFilter} onChange={event => setSourceFilter(event.target.value)}
          className="rounded-lg border border-white/15 bg-[#10291b] px-3 py-2 font-mono text-xs text-white">
          <option value="all">All sources</option>
          <option value="github">GitHub</option>
          <option value="local_tools">Local Tools (no API key)</option>
          <option value="npm">npm</option>
          <option value="huggingface">Hugging Face</option>
          <option value="mcp">MCP Registry</option>
          <option value="docker">Docker Hub</option>
          <option value="gitlab">GitLab</option>
          <option value="nuget">NuGet</option>
          <option value="crates">crates.io</option>
          <option value="maven">Maven Central</option>
          <option value="rubygems">RubyGems</option>
          <option value="openvsx">Open VSX</option>
          <option value="apis_io">APIs.io</option>
          <option value="postman">Postman</option>
          <option value="pypi">PyPI</option>
        </select>
        <button type="button" onClick={() => void search()} disabled={busy}
          className="rounded-lg bg-emerald-300 px-4 py-2 font-mono text-xs font-semibold text-emerald-950 disabled:opacity-50">
          {busy ? 'Searching…' : 'Search'}
        </button>
      </div>
      {status && <p role="status" className="font-mono text-[10px] text-white/55">{status}</p>}
      {Object.keys(errors).length > 0 && <p className="font-mono text-[10px] text-amber-200/70">Some sources were unavailable: {Object.keys(errors).join(', ')}.</p>}
      {results.length > 0 && <div className="space-y-2">
        <div className="font-mono text-[10px] uppercase tracking-widest text-white/40">Discovery results</div>
        {results.map((item, index) => (
          <div key={item.id + ':' + index} className="rounded-xl border border-white/10 bg-black/15 p-3 space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-mono text-xs text-white/90 break-words">{item.title}</div>
                <div className="font-mono text-[10px] text-emerald-200/60">{sourceNames[item.source] || item.source} · {item.kind}</div>
              </div>
              <div className="flex gap-2">
                <a href={item.url} target="_blank" rel="noreferrer" className="font-mono text-[10px] text-emerald-200 underline">Open source</a>
                <button type="button" onClick={() => void add(item)} className="font-mono text-[10px] text-white underline">Add to registry</button>
              </div>
            </div>
            {item.description && <p className="font-mono text-[10px] leading-relaxed text-white/45">{item.description}</p>}
            {item.metadata && Object.keys(item.metadata).length > 0 && <p className="font-mono text-[9px] text-white/35">{Object.entries(item.metadata).filter(([,v]) => v !== null && v !== undefined && v !== '').slice(0,4).map(([k,v]) => k + ': ' + String(v)).join(' · ')}</p>}
            <button type="button" onClick={() => void buildPlan(item)} className="font-mono text-[10px] text-emerald-200/80 underline">Prepare integration review plan</button>
          </div>
        ))}
      </div>}
      {plan.length > 0 && <div className="rounded-xl border border-emerald-300/20 bg-emerald-300/[0.04] p-3 space-y-2">
        <div className="font-mono text-[10px] uppercase tracking-widest text-emerald-200">Integration plan</div>
        {plan.map(line => <p key={line} className="font-mono text-[10px] leading-relaxed text-white/60">{line}</p>)}
      </div>}
      <div className="space-y-2">
        <div className="font-mono text-[10px] uppercase tracking-widest text-white/40">Capability registry · {saved.length}</div>
        {saved.length === 0 && <p className="font-mono text-[10px] text-white/35">No capabilities registered yet.</p>}
        {saved.map(item => <div key={item.id} className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-white/10 p-3">
          <div className="min-w-0 flex-1">
            <div className="font-mono text-xs text-white/85">{item.title}</div>
            <div className="font-mono text-[10px] text-white/40">{sourceNames[item.source] || item.source} · {item.status}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            {item.status !== 'approved' && <button type="button" onClick={() => void setCapabilityStatus(item.id, 'approved')} className="font-mono text-[10px] text-emerald-200 underline">Approve</button>}
            {item.status !== 'rejected' && <button type="button" onClick={() => void setCapabilityStatus(item.id, 'rejected')} className="font-mono text-[10px] text-amber-200 underline">Reject</button>}
            {item.status === 'approved' && <><button type="button" onClick={() => void grantReadOnly(item.id)} className="font-mono text-[10px] text-sky-200 underline">Grant read-only</button><button type="button" onClick={() => void queueInstall(item.id)} className="font-mono text-[10px] text-emerald-200 underline">Queue local review</button><button type="button" onClick={() => void setCapabilityStatus(item.id, 'disabled')} className="font-mono text-[10px] text-white/50 underline">Disable</button></>}
            <a href={item.url} target="_blank" rel="noreferrer" className="font-mono text-[10px] text-white/60 underline">Source</a>
          </div>
        </div>)}
      </div>

      <div className="space-y-2 rounded-lg border border-white/10 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-mono text-[10px] uppercase tracking-widest text-white/40">Minin Desktop capability runtime</div>
          <button type="button" onClick={() => void checkLocalRuntime()} className="font-mono text-[10px] text-emerald-200 underline">Check desktop</button>
        </div>
        {runtimeInfo ? <>
          <p className="font-mono text-[10px] text-emerald-100/70">{runtimeInfo.runtime} · {runtimeInfo.adapter_count || 0} local adapters · {runtimeInfo.pending_review_count || 0} review items</p>
          <p className="font-mono text-[9px] text-white/45">Local adapter checks · {Object.entries(runtimeInfo.adapter_health || {}).map(([key, value]) => key + ": " + value).join(" · ")}</p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10px] text-white/45">Automatic health checks · {runtimeInfo.monitoring?.enabled ? 'On (every 6 hours)' : 'Off'}</span>
            <button type="button" onClick={() => void toggleAutoMonitor()} className="font-mono text-[10px] text-emerald-200 underline">{runtimeInfo.monitoring?.enabled ? 'Disable monitoring' : 'Enable 6-hour monitoring'}</button>
          </div>
          <div className="flex flex-wrap gap-2">{(runtimeInfo.local_tools || []).map(tool => <span key={tool.id} className="rounded border border-white/10 px-2 py-1 font-mono text-[9px] text-white/55">{tool.id}: {tool.available ? 'available' : 'not installed'}</span>)}</div>
        </> : <p className="font-mono text-[10px] text-white/35">Connect to Minin Desktop to inspect local tools and enable opt-in health monitoring.</p>}
      </div>
      <div className="space-y-3 rounded-lg border border-emerald-300/15 p-3">
        <div className="font-mono text-[10px] uppercase tracking-widest text-emerald-100/80">Local API credential vault</div>
        <p className="font-mono text-[9px] text-white/40">API keys are saved in Windows Credential Manager on this PC. Minin’s backend never receives the secret. Authenticated adapters are excluded from automatic health checks to avoid unexpected API usage.</p>
        <select value={credentialAdapter} onChange={event => setCredentialAdapter(event.target.value)} className="w-full rounded-lg border border-white/15 bg-[#10291b] px-3 py-2 font-mono text-xs text-white">
          <option value="">Choose an adapter</option>
          {adapters.map(adapter => <option key={adapter.adapter_key} value={adapter.adapter_key}>{adapter.name}</option>)}
        </select>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <select value={credentialType} onChange={event => setCredentialType(event.target.value as 'bearer' | 'header')} className="rounded-lg border border-white/15 bg-[#10291b] px-3 py-2 font-mono text-xs text-white">
            <option value="bearer">Bearer token</option><option value="header">Custom API-key header</option>
          </select>
          {credentialType === 'header' && <input value={credentialHeader} onChange={event => setCredentialHeader(event.target.value)} placeholder="X-API-Key" className="rounded-lg border border-white/15 bg-black/25 px-3 py-2 font-mono text-xs text-white" />}
        </div>
        <input type="password" autoComplete="off" value={credentialSecret} onChange={event => setCredentialSecret(event.target.value)} placeholder="Paste API key / token (stored locally only)" className="w-full rounded-lg border border-white/15 bg-black/25 px-3 py-2 font-mono text-xs text-white" />
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => void saveLocalCredential()} className="rounded-lg border border-emerald-300/25 px-3 py-2 font-mono text-[10px] text-emerald-100">Save credential locally</button>
          <button type="button" onClick={() => void loadLocalCredentials()} className="font-mono text-[10px] text-white/60 underline">Refresh vault</button>
        </div>
        {credentials.filter(item => item.has_credential).map(item => <div key={item.adapter_id} className="flex items-center justify-between gap-2 rounded border border-white/10 px-2 py-2">
          <span className="font-mono text-[10px] text-white/65">{item.adapter_id} · {item.auth_type === 'bearer' ? 'Bearer token' : item.header_name}</span>
          <button type="button" onClick={() => void deleteLocalCredential(item.adapter_id)} className="font-mono text-[10px] text-amber-200 underline">Delete key</button>
        </div>)}
      </div>
      <div className="space-y-2 rounded-lg border border-white/10 p-3">
        <div className="font-mono text-[10px] uppercase tracking-widest text-white/40">Automatic OpenAPI adapter builder</div>
        <p className="font-mono text-[9px] text-white/35">Import a public HTTPS OpenAPI JSON document. Minin generates declarative GET operations only; authenticated or write operations are skipped.</p>
        <div className="flex flex-col sm:flex-row gap-2">
          <input value={openApiUrl} onChange={event => setOpenApiUrl(event.target.value)} placeholder="https://api.example.com/openapi.json" className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/25 px-3 py-2 font-mono text-xs text-white" />
          <button type="button" onClick={() => void importOpenApi()} className="rounded-lg border border-emerald-300/25 px-3 py-2 font-mono text-[10px] text-emerald-100">Generate adapters</button>
        </div>
      </div>
      <div className="space-y-3 rounded-lg border border-white/10 p-3">
        <div className="font-mono text-[10px] uppercase tracking-widest text-white/40">Declarative API adapters · GET only</div>
        <p className="font-mono text-[9px] text-white/35">Public HTTPS read-only endpoints only. Private-network targets, redirects, write methods and arbitrary code are blocked.</p>
        <select value={adapterTarget} onChange={event => setAdapterTarget(event.target.value)} className="w-full rounded-lg border border-white/15 bg-[#10291b] px-3 py-2 font-mono text-xs text-white">
          <option value="">Select an approved capability</option>
          {saved.filter(item => item.status === 'approved').map(item => <option key={item.id} value={String(item.id)}>{item.title}</option>)}
        </select>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input value={adapterKey} onChange={event => setAdapterKey(event.target.value)} placeholder="Adapter ID (e.g. public-weather)" className="min-w-0 rounded-lg border border-white/15 bg-black/25 px-3 py-2 font-mono text-xs text-white" />
          <input value={adapterName} onChange={event => setAdapterName(event.target.value)} placeholder="Adapter name" className="min-w-0 rounded-lg border border-white/15 bg-black/25 px-3 py-2 font-mono text-xs text-white" />
          <input value={adapterBaseUrl} onChange={event => setAdapterBaseUrl(event.target.value)} placeholder="https://api.example.com" className="min-w-0 rounded-lg border border-white/15 bg-black/25 px-3 py-2 font-mono text-xs text-white" />
          <input value={adapterPath} onChange={event => setAdapterPath(event.target.value)} placeholder="/v1/endpoint" className="min-w-0 rounded-lg border border-white/15 bg-black/25 px-3 py-2 font-mono text-xs text-white" />
        </div>
        <button type="button" onClick={() => void configureAdapter()} className="rounded-lg border border-emerald-300/25 px-3 py-2 font-mono text-[10px] text-emerald-100">Save and sync adapter</button>
        <div className="font-mono text-[10px] text-white/45">Health · {Object.entries(monitoringCounts).map(([key, value]) => key + ': ' + value).join(' · ') || 'No monitoring data'}</div>
        {adapters.map(adapter => <div key={adapter.id} className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-white/10 p-2">
          <div className="min-w-0 flex-1 font-mono text-[10px] text-white/65">{adapter.name} · v{adapter.version} · {adapter.health_status} · {adapter.status}</div>
          <div className="flex flex-wrap gap-3">
            {adapter.status !== 'disabled' && <button type="button" onClick={() => void testAdapter(adapter)} className="font-mono text-[10px] text-emerald-200 underline">Test</button>}
            {adapter.rollback_available && <button type="button" onClick={() => void rollbackAdapter(adapter)} className="font-mono text-[10px] text-amber-200 underline">Rollback</button>}
          </div>
        </div>)}
      </div>
      <div className="space-y-2">
        <div className="font-mono text-[10px] uppercase tracking-widest text-white/40">Domain capability packs · {packs.length}</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {packs.map(pack => <div key={pack.id} className="rounded-lg border border-white/10 bg-black/10 p-3">
            <div className="font-mono text-xs text-emerald-100/90">{pack.name}</div>
            <p className="mt-1 font-mono text-[10px] leading-relaxed text-white/40">{pack.description}</p>
          </div>)}
        </div>
      </div>
      <div className="space-y-2">
        <div className="font-mono text-[10px] uppercase tracking-widest text-white/40">Capability memory · {memory.length}</div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input value={memoryKey} onChange={event => setMemoryKey(event.target.value)} placeholder="Memory key"
            className="min-w-0 rounded-lg border border-white/15 bg-black/25 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400" />
          <input value={memoryValue} onChange={event => setMemoryValue(event.target.value)} placeholder="Preference or integration note"
            className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/25 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400" />
          <button type="button" onClick={() => void saveMemory()} className="rounded-lg border border-emerald-300/30 px-3 py-2 font-mono text-[10px] text-emerald-100">Save memory</button>
        </div>
        {memory.map(item => <div key={item.key} className="rounded-lg border border-white/10 px-3 py-2 font-mono text-[10px] text-white/55">
          <span className="text-emerald-100/80">{item.key}</span> · {String(item.value)}
        </div>)}
      </div>
      <div className="space-y-2">
        <div className="font-mono text-[10px] uppercase tracking-widest text-white/40">Local install review queue · {installQueue.length}</div>
        {installQueue.length === 0 && <p className="font-mono text-[10px] text-white/35">No local install requests queued.</p>}
        {installQueue.length > 0 && <button type="button" onClick={() => void syncLocalQueue()} className="rounded-lg border border-emerald-300/25 px-3 py-2 font-mono text-[10px] text-emerald-100">Sync review queue to desktop</button>}
        {installQueue.map(item => <div key={item.request_id} className="rounded-lg border border-white/10 px-3 py-2 font-mono text-[10px] text-white/55">
          {item.capability.title} · {item.status}
        </div>)}
        <p className="font-mono text-[9px] text-white/30">Queueing does not install or run software. Minin Desktop must perform a separate isolated review.</p>
      </div>
      <p className="font-mono text-[9px] text-white/30">
        Approval is a review decision only. Installing or running third-party software requires a separate local, sandboxed installer with explicit permission.
      </p>
    </section>
  )
}
