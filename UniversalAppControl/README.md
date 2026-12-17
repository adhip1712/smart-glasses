# Universal App Control 3.0

Independent development module for natural-language control of websites and Windows applications. It is separate from `SignInSystem/` and is now connected to the main app through its frontend module.

## Architecture

- **AI decision-maker:** `frontend/universalAppControl.ts` routes natural-language requests, app preferences, website commands, active-window actions, and the iterative AI agent.
- **Website resolution:** `frontend/websiteResolver.ts` handles joined words (such as `openchess.com`), common voice transcription mistakes (such as `neaal.fun`), known-site TLD inference (such as `neal` -> `neal.fun`), safe URL parsing, and conservative typo correction.
- **API adapter:** `frontend/api.ts` talks to the existing FastAPI AI planner and visual matcher while reusing the current JWT storage contract. It does not implement or alter sign-in.
- **Embedded Windows runtime:** desktop-companion/ is bundled into the Minin desktop installer. It inspects selected browser windows, captures screenshots, launches apps and websites, performs UI Automation, and verifies observable outcomes. POST /website/inspect refreshes the exact window_id selected by the agent; POST /website/activate also honours that window_id. GET /website/inspect remains available for foreground-page inspection. The planner supports non-clicking hover actions through either an exact accessible control or screenshot-normalized pointer coordinates; it re-inspects before clicking a revealed menu item.
- **Backend planner:** the existing backend exposes `POST /api/desktop/agent/plan` and `POST /api/desktop/website/visual-match`. See `backend/README.md`.

## Integrated entry points

- `Frontend/src/App.tsx` routes voice commands through this module.
- `Frontend/src/features/ai-assistant/AIAssistant.tsx` routes typed chat commands through this module.
- Both imports point to `UniversalAppControl/frontend`; the old service file remains as an untouched fallback/reference.
- The sign-in screens, OAuth callback flow, session storage, and auth backend routes are not imported or edited by this module.

## Supported behavior

- Function/App preferences (music, video, maps, messaging, games, productivity, browser).
- Website opening, direct URLs, common typo correction, joined voice commands, and explicit page inspection.
- Windows app discovery and launch, including installed-app preference.
- Active foreground app discovery when there is no remembered target (excluding the Visionary Nexus window itself).
- Website and desktop UI inspection, screenshots, accessible control actions, visual target matching, drag/click/type/scroll.
- Iterative AI planning: inspect -> plan one action -> execute -> refresh the screen -> reassess -> verify.
- Spotify desktop search/play/control adapters.
- Notepad / Word text saving into Documents/Visionary Nexus by default; Sticky Notes integration.
- Confirmation gates for consequential actions and protection for password/security-code fields.
- Successful action memory and target context for follow-up commands.

## Natural-language AI behavior

The AI receives the actual target window/page context and the user's goal. For example, “play the English Opening” while Chess.com is the selected target is interpreted from the current board state, not by searching for a button named “English Opening”. The same planning loop applies to other websites and desktop applications.

The planner asks the user to complete sign-in, consent, age checks, CAPTCHA, or security verification themselves. Sending, publishing, deleting, purchasing, paying, transferring, sharing, and similar consequential actions require explicit confirmation. It does not automate live ranked/competitive multiplayer gameplay; it can provide guidance instead.

## Embedded Windows runtime

The production Minin desktop app starts and supervises desktop-companion/ automatically. Users do not install or start a separate Companion process. Build and test the embedded runtime from the repository's desktop-companion/ folder with build-embedded.ps1; the desktop installer includes the resulting runtime.

## Validation

- Run npm test in this folder for website resolver tests.
- Run python -m unittest test_task_engine test_browser_engine test_agent_artifacts test_companion_routes from desktop-companion/.
- Run python -m py_compile .\companion.py .\ui_automation.py from desktop-companion/.
- Run npm run build from Frontend/.
- Check companion health at http://127.0.0.1:8765/health with an allowed Origin header.

## Integration boundary

Do not modify `SignInSystem/`. Keep existing app/API entry points and response contracts stable. The module is integrated through frontend imports only; backend AI endpoints remain in the existing FastAPI application.
