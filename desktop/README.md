# Minin Windows desktop app

The Windows desktop app bundles and supervises the automation runtime. It does not require a separate Windows Companion installer.

## Build

From this directory:

```powershell
npm install
npm run dist:win
```

`dist:win` builds the integrated Playwright + Windows UI Automation runtime from `../desktop-companion/build-embedded.ps1`, then packages it inside the Minin installer. The installer uses the Minin app name and icon. Existing app identity and the `visionary-nexus://` sign-in protocol are retained so upgrades and OAuth return handling remain compatible.

Set `VN_APP_URL=http://127.0.0.1:8443` only for local development. Packaged builds open `https://minin-smart.vercel.app` by default.

The first launch also retires the legacy Companion startup registration and installation while preserving its existing user data directory.
