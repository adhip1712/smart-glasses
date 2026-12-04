# Visionary Nexus Windows Companion 3.9.1

## User experience

End users should not be asked to open PowerShell, Command Prompt, or run scripts. The Windows Companion starts in the background at sign-in after installation, then automatically starts browser automation when it launches.

The companion binds only to 127.0.0.1:8765. It does not require a cloud service, paid API, phone, or browser extension.

## Startup preference

- The app's Settings → Windows Companion section has one ON/OFF switch: ON starts the companion automatically when the Windows user signs in; OFF disables automatic startup so the user launches it manually.
- The choice is saved in the local Visionary Nexus settings file and the current user's Windows Run key. Changes take effect immediately without reinstalling.
- A separate Start Menu → Visionary Nexus → Windows Companion shortcut remains available in both modes for manual launch.
- GET /startup reads the setting; POST /startup accepts a JSON enabled boolean.
- First install defaults to ON. Re-running the installer preserves the saved choice.

## End-user installation

Windows users install the self-contained release by opening **VisionaryNexusCompanion-Setup.exe** and following the setup wizard. The installer places the companion under the current user's Local AppData Programs folder, adds a Start Menu shortcut, and starts the companion without requiring Python, PowerShell, or a browser extension. Chrome is preferred; Edge is the fallback.

The first installation enables automatic Windows sign-in startup. The Settings switch can turn this off; the saved choice is retained across companion updates. The Start Menu shortcut remains available for manual launch.

## Companion updates

- Settings → Windows Companion Updates → Check for updates checks GitHub Releases for tags beginning **companion-v**.
- Install update downloads the matching setup executable and its **.sha256** sidecar, verifies SHA-256, then starts the installer.
- Updates are opt-in. No update is installed merely because a new release exists.
- Update release assets must be named **VisionaryNexusCompanion-Setup.exe** and **VisionaryNexusCompanion-Setup.exe.sha256**.
- The release tag format is **companion-vMAJOR.MINOR.PATCH**; drafts and prereleases are ignored.
- The current version is 3.9.1. An update will appear after a matching companion release is published; existing Visionary Nexus app releases are not treated as companion updates.

## Maintainer build

Run **build.ps1** from this folder on Windows. It runs the companion tests, packages the Python runtime and Playwright into a self-contained folder with PyInstaller, then creates **release\VisionaryNexusCompanion-Setup.exe** with Inno Setup 6. A SHA-256 sidecar is generated automatically.

To publish a companion update, create a GitHub release tagged **companion-v3.9.1** (and increment the version in updater.py and build.ps1 for subsequent releases), then attach both generated release assets. Publishing is a separate maintainer action; building locally does not push code or publish a release.

## Developer installation

For source-based development only, install.ps1 installs Python dependencies and validates modules. End users should use the self-contained Inno Setup installer described above.

For local development only, maintainers can run the companion with Python from this folder.

## Automatic browser setup

Browser automation starts automatically with the Windows Companion. Users do not need to open PowerShell, run a script, or install a browser extension.

- Google Chrome is detected and preferred automatically.
- Microsoft Edge is used only when Chrome is not installed.
- A dedicated Visionary Nexus browser profile is created automatically. Sign in to websites in that profile once if required.
- If the automation browser is closed, the next browser action reconnects or starts a fresh session automatically.
- The profile is separate from the user's everyday Chrome/Edge profile. Existing browser profiles and saved passwords are not read or taken over.
- Browser debugging is bound to localhost only. If another local CDP browser already occupies port 9222, Visionary Nexus selects another local port without interrupting it.

The companion installer registers the Windows Companion to start automatically when the user signs in. No separate browser-launch command is required.

## Capabilities

- Discover Start Menu shortcuts and registered Windows applications.
- Launch installed desktop apps through Windows.
- Use pywinauto UI Automation to inspect visible windows and controls, click uniquely matched controls, and enter text into supported fields with read-back verification.
- Use Playwright to inspect the active browser page, navigate to validated HTTP/HTTPS URLs, click uniquely matched visible controls, and fill supported non-sensitive fields.
- Existing POST /ui/action requests are automatically routed to Playwright when the selected window is Chrome/Edge/another supported browser; native Windows app actions continue through pywinauto. The frontend does not need a new request shape for browser clicks or text entry.
- Verify browser clicks by checking an expected URL, expected text, expected selector, or an observable URL/title change. A click without an observable result is reported as unverified.
- Read back browser field text after entry to verify it matches.
- Keep existing Spotify, Sticky Notes, verified text-save, audio-focus, website activation, and task-runner features.

## Browser API

- GET /updates/check — check for a published companion release.
- POST /updates/install — download, checksum-verify, and launch a newer setup installer.
- GET /browser/health — Playwright installation and CDP connection status.
- GET /browser/inspect — current page title, URL, and visible actionable controls. It does not return field values.
- POST /research/search — searches public pages and extracts bounded readable page text for AI synthesis; it does not sign in or submit forms.
- POST /browser/navigate — navigate the attached tab to a validated HTTP/HTTPS URL.
- POST /browser/click — click a unique visible control.
- POST /browser/fill — fill a supported non-sensitive field and verify read-back.
- GET /automation/health — combined desktop UI Automation and browser automation status.

Example click body:

    {
      "target": "Start game",
      "by": "role",
      "role": "button",
      "expected_text": "Choose a difficulty"
    }

Supported by values are role, text, label, placeholder, alt, testid, and css. Prefer accessible role/name or label locators over CSS selectors. If multiple visible controls match, the companion refuses to guess.

A click on controls named Send, Delete, Publish, Buy, Pay, Purchase, Checkout, Transfer, Submit, Confirm, Remove, Unsubscribe, or Post requires a separate confirmed=true request. This is a second confirmation gate, not a general permission to perform unrelated actions.

## Existing desktop API

Existing /health, /apps, /launch, /windows, /ui/inspect, /ui/screenshot, /ui/action, /task/plan, /task/execute, /task/sticky-notes, /website/inspect, /website/resolve, /website/activate, Spotify endpoints, audio-focus endpoints, /open-url, and disabled /alarm behavior are retained. /task/execute also supports verified create_document (.docx) and create_presentation (.pptx) workflows.

## Safety boundaries

- Browser control attaches only to an explicitly started local CDP browser; the companion does not silently launch a browser.
- Browser inspection returns visible control labels and link destinations, not page text dumps, passwords, or form values.
- Password, OTP, payment, secret, and token fields cannot be filled.
- Browser targets must match exactly one visible control.
- Important clicks report whether a postcondition was actually observed; the companion does not label an unverified click as verified.
- Send/delete/publish/purchase/submit-style actions require explicit confirmation.
- Website navigation accepts only HTTP and HTTPS URLs and rejects embedded credentials.
- The companion exposes no arbitrary shell, script, or unrestricted filesystem endpoint.
- pywinauto desktop actions continue to use the existing confirmation rules.
- WhatsApp messaging remains draft-first; the user must manually press Send.

## Tests

    python -m unittest test_task_engine.py test_browser_engine.py test_agent_artifacts.py
    python -m py_compile companion.py ui_automation.py task_engine.py agent_artifacts.py spotify_automation.py browser_engine.py verification.py

A Windows acceptance test still requires an active Windows session, an installed Edge/Chrome browser, and the companion running locally.
