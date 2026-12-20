import { useEffect, useState } from 'react'
import { apiFetch, readJson } from '../../services/api'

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

const sourceNames: Record<string, string> = {
  github: 'GitHub', npm: 'npm', huggingface: 'Hugging Face', mcp: 'MCP Registry',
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

  const loadRegistry = async () => {
    try {
      const response = await apiFetch('/api/capabilities/registry')
      const data = await readJson<{ capabilities?: SavedCapability[] }>(response)
      if (response.ok) setSaved(data?.capabilities || [])
    } catch { /* Keep the capability panel usable while offline. */ }
  }

  useEffect(() => { void loadRegistry() }, [])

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
          <option value="openvsx">Open VSX</option>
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
            {item.status === 'approved' && <button type="button" onClick={() => void setCapabilityStatus(item.id, 'disabled')} className="font-mono text-[10px] text-white/50 underline">Disable</button>}
            <a href={item.url} target="_blank" rel="noreferrer" className="font-mono text-[10px] text-white/60 underline">Source</a>
          </div>
        </div>)}
      </div>
      <p className="font-mono text-[9px] text-white/30">
        Approval is a review decision only. Installing or running third-party software requires a separate local, sandboxed installer with explicit permission.
      </p>
    </section>
  )
}
