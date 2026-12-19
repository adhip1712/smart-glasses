import { apiFetch } from './api'
import { companionRequest } from './companion'

type WorkflowStep = {
  type: 'open_app' | 'open_website' | 'interact' | 'research' | 'create_document' | 'create_presentation' | 'ask'
  target?: string
  url?: string
  goal?: string
  query?: string
  title?: string
  filename?: string
}

type ResearchSource = { number?: number; title: string; url: string; domain?: string; text?: string }
type InteractionRunner = (goal: string) => Promise<{ handled: boolean; message?: string }>
type ProgressHandler = (message: string) => void
type ReadinessRunner = () => Promise<{ handled: boolean; message?: string }>

async function postApi(path: string, body: unknown) {
  const response = await apiFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result?.success) {
    throw new Error(result?.error || result?.detail || ('Request failed (' + response.status + ')'))
  }
  return result
}

export async function runUniversalAgentWorkflow(
  message: string,
  runInteraction: InteractionRunner,
  onProgress?: ProgressHandler,
  runReadiness?: ReadinessRunner,
): Promise<{ success: boolean; message: string; sources?: Array<{ title: string; url: string }> }> {
  const plan = await postApi('/api/agent/workflow/plan', { message })
  const steps = (Array.isArray(plan.steps) ? plan.steps : []) as WorkflowStep[]
  const researchSources: ResearchSource[] = []
  const researchNotes: string[] = []
  const completed: string[] = []

  for (const [index, step] of steps.entries()) {
    if (step.type === 'ask') {
      return { success: false, message: step.goal || plan.summary || 'I need one clarification before continuing.' }
    }

    if (step.type === 'open_app') {
      const app = String(step.target || '').trim()
      if (!app) throw new Error('The workflow did not identify an application to open.')
      onProgress?.('Step ' + (index + 1) + '/' + steps.length + ': opening ' + app)
      const result = await companionRequest<any>('/launch', 'POST', { app })
      if (!result?.success) throw new Error(result?.error || ('Could not open ' + app + '.'))
      try {
        localStorage.setItem('visionary-target-app-name-v1', String(result.app || app))
        localStorage.removeItem('visionary-target-website-domain-v1')
      } catch { /* the launched app remains open */ }
      completed.push('Opened ' + (result.app || app))
      continue
    }

    if (step.type === 'open_website') {
      const url = String(step.url || '').trim()
      if (!/^https?:\/\//i.test(url)) throw new Error('The workflow did not provide a valid website URL.')
      onProgress?.('Step ' + (index + 1) + '/' + steps.length + ': opening ' + url)
      // Standalone web mode: open the requested site directly from the user's
      // browser. This path deliberately does not call the Minin Desktop loopback
      // service. Browser popup settings may block this after the AI planner runs.
      const openedWindow = window.open(url, '_blank')
      if (!openedWindow) {
        throw new Error('Your browser blocked the new tab. Allow pop-ups for heyminin.vercel.app and try again. This standalone website mode does not require Minin Desktop.')
      }
      try {
        openedWindow.opener = null
        localStorage.setItem('visionary-target-website-domain-v1', new URL(url).hostname)
        localStorage.setItem('visionary-target-website-profile-directory-v1', '')
        localStorage.setItem('visionary-target-website-window-id-v1', '')
        localStorage.removeItem('visionary-target-app-name-v1')
      } catch { /* the website remains open */ }
      const readiness = runReadiness ? await runReadiness().catch(() => ({ handled: false })) : { handled: false }
      const readinessMessage = String(readiness.message || '')
      const pageIsReady = /\bpage is ready\b|found no blocking sign-in/i.test(readinessMessage)
      if (readiness.handled && readinessMessage && !pageIsReady &&
          /sign\s*in|log\s*in|account|verification|captcha|consent|still loading/i.test(readinessMessage)) {
        return { success: false, message: readinessMessage + ' I paused the workflow here; tell me when you are ready to continue.' }
      }
      completed.push('Opened ' + url)
      continue
    }

    if (step.type === 'interact') {
      const goal = String(step.goal || '').trim()
      if (!goal) throw new Error('The workflow did not specify the requested app interaction.')
      onProgress?.('Step ' + (index + 1) + '/' + steps.length + ': working in the active app')
      const result = await runInteraction(goal)
      if (!result.handled) throw new Error(result.message || 'The active application could not be identified for this step.')
      completed.push(result.message || 'Completed an application interaction')
      continue
    }

    if (step.type === 'research') {
      const query = String(step.query || '').trim()
      if (!query) throw new Error('The research step has no search question.')
      onProgress?.('Step ' + (index + 1) + '/' + steps.length + ': researching "' + query + '" across public websites')
      const found = await companionRequest<any>('/research/search', 'POST', { query, max_sources: 5 }, 90000)
      if (!found?.success || !Array.isArray(found.sources) || found.sources.length === 0) {
        throw new Error(found?.message || 'The browser could not collect readable public sources.')
      }
      const summarized = await postApi('/api/agent/research/summarize', { query, sources: found.sources })
      researchSources.push(...(summarized.sources || found.sources).map((source: ResearchSource) => ({ ...source })))
      researchNotes.push(String(summarized.summary || ''))
      completed.push('Researched ' + query + ' using ' + found.sources.length + ' public website(s)')
      continue
    }

    if (step.type === 'create_document' || step.type === 'create_presentation') {
      const artifactType = step.type === 'create_document' ? 'document' : 'presentation'
      onProgress?.('Step ' + (index + 1) + '/' + steps.length + ': drafting the ' + artifactType)
      const draft = await postApi('/api/agent/artifact/draft', {
        request: message,
        artifact_type: artifactType,
        research_summary: researchNotes.join('\n\n'),
        sources: researchSources,
      })
      const task = artifactType === 'document' ? 'create_document' : 'create_presentation'
      const payload = artifactType === 'document'
        ? { task, title: draft.title, filename: draft.filename, sections: draft.sections }
        : { task, title: draft.title, filename: draft.filename, slides: draft.slides }
      const saved = await companionRequest<any>('/task/execute', 'POST', payload)
      if (saved?.requires_confirmation) {
        return { success: false, message: saved.message || ('The file already exists at ' + saved.target + '. Confirm before overwriting it.') }
      }
      if (!saved?.success || !saved?.verified || !saved?.path) {
        throw new Error(saved?.error || saved?.message || ('The ' + artifactType + ' was not verified after creation.'))
      }
      completed.push((artifactType === 'document' ? 'Created Word document: ' : 'Created ' + saved.slides + '-slide PowerPoint: ') + saved.path)
      continue
    }
  }

  const sourceLines = researchSources.length
    ? '\n\nSources:\n' + researchSources.map((source, index) => '[' + (index + 1) + '] ' + source.title + ' — ' + source.url).join('\n')
    : ''
  const detail = completed.length ? '\n' + completed.map(item => '• ' + item).join('\n') : ''
  return {
    success: true,
    message: (plan.summary || 'Workflow completed.') + detail + sourceLines,
    sources: researchSources.map(({ title, url }) => ({ title, url })),
  }
}
