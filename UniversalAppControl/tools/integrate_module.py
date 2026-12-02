from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

def replace_once(path: Path, old: str, new: str) -> None:
    source = path.read_text(encoding="utf-8-sig")
    count = source.count(old)
    if count != 1:
        raise SystemExit(f"Expected exactly one match in {path}, found {count}; no change made.")
    path.write_text(source.replace(old, new), encoding="utf-8")

def replace_if_needed(path: Path, old: str, new: str) -> None:
    source = path.read_text(encoding="utf-8-sig")
    if new in source:
        return
    replace_once(path, old, new)

app = ROOT / "Frontend" / "src" / "App.tsx"
replace_if_needed(app, "from './services/universalAppControl'", "from '../../UniversalAppControl/frontend'")
replace_if_needed(
    app,
    "executeUniversalAppCommand, executeWindowsUiCommand, executeWebsiteMusicCommand,",
    "executeAiWindowsAgent, executeUniversalAppCommand, executeWindowsUiCommand, executeWebsiteMusicCommand,",
)

assistant = ROOT / "Frontend" / "src" / "components" / "AIAssistant.tsx"
replace_if_needed(
    assistant,
    'from "../services/universalAppControl"',
    'from "../../../UniversalAppControl/frontend"',
)

ui = ROOT / "UniversalAppControl" / "windows-companion" / "ui_automation.py"
replace_if_needed(
    ui,
    'def list_windows():\n    result = []\n    for w in _windows():',
    'def list_windows():\n    result = []\n    foreground_handle = _foreground_root_handle()\n    for w in _windows():',
)
replace_if_needed(
    ui,
    '"process_id": int(w.element_info.process_id)})',
    '"process_id": int(w.element_info.process_id), "is_foreground": int(w.handle) == foreground_handle})',
)

service = ROOT / "UniversalAppControl" / "frontend" / "universalAppControl.ts"
replace_if_needed(service, "import { apiFetch } from './api'\n", "import { apiFetch } from './api'\nimport { resolveWebsiteTarget } from './websiteResolver'\n")
replace_if_needed(
    service,
    '  let url = normalizeWebsiteTarget(rawTarget)',
    '''  const websiteResolution = resolveWebsiteTarget(rawTarget)
  if (websiteResolution.needsClarification) {
    return { handled: true, message: 'I found multiple likely websites: ' + (websiteResolution.suggestions || []).join(', ') + '. Which one did you mean?' }
  }
  let url = websiteResolution.ok ? (websiteResolution.url || normalizeWebsiteTarget(rawTarget)) : normalizeWebsiteTarget(rawTarget)''',
)
replace_if_needed(service, "    const candidates = ['.com', '.in', '.org', '.net', '.io', '.co']", "    const candidates = ['.com', '.in', '.org', '.net', '.io', '.co', '.fun']")
replace_if_needed(service, "    let correctedFrom = ''", "    let correctedFrom = websiteResolution.correctedFrom || ''")
replace_if_needed(
    service,
    '  if (!domain && !appName) return { handled: false }\n\n  try {',
    '''  if (!domain && !appName) {
    try {
      const windowList = await companionJson('/windows')
      const foreground = (Array.isArray(windowList?.windows) ? windowList.windows : [])
        .filter((item: any) => item.is_foreground && !/visionary\\s*nexus/i.test(String(item.title || '')))
      if (foreground.length === 1) appName = String(foreground[0].title || '')
      else if (foreground.length > 1) {
        return { handled: true, message: 'I found more than one foreground application. Open the exact app you want me to control, then try again.' }
      }
    } catch {
      return { handled: true, message: 'Windows Companion is unavailable. Start the UniversalAppControl Windows Companion before asking me to control an app.' }
    }
  }
  if (!domain && !appName) return { handled: false }

  try {''',
)

# Route voice requests through the same AI planner used by typed chat.
replace_if_needed(
    app,
    "          const windowsAction = await executeWindowsUiCommand(spoken)",
    """          const aiWindowsAction = await executeAiWindowsAgent(spoken)
          if (aiWindowsAction.handled) {
            speakText(aiWindowsAction.message || 'The AI Windows agent handled the request.')
            return
          }
          const windowsAction = await executeWindowsUiCommand(spoken)""",
)
# Website-specific spoken activity should use the visual-language agent after opening the requested site.
replace_if_needed(
    app,
    "            const selected = await executeWindowsUiCommand('play ' + activity)",
    """            const aiSelected = await executeAiWindowsAgent('play ' + activity)
            if (aiSelected.handled) {
              speakText((root.message || ('Opened ' + website + '.')) + ' ' + (aiSelected.message || 'The AI Windows agent handled the request.'))
              return
            }
            const selected = await executeWindowsUiCommand('play ' + activity)""",
)

print("UniversalAppControl is integrated for typed and voice commands. Auth files remain untouched.")
