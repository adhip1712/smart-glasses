# Minin desktop automation runtime

This folder contains the Python automation runtime embedded inside the Minin Windows desktop app. It is built by `build-embedded.ps1` and bundled under the app's `resources/automation` directory.

The separate Windows Companion installer is retired for new installations. The desktop app starts, supervises, and updates this runtime; users do not install or update it separately. Existing Companion startup entries are migrated by the desktop app while preserving the existing user data directory.

The runtime uses Playwright for managed browser sessions and Windows UI Automation for supported desktop controls. The Minin desktop installer is built from `../desktop` with `npm run dist:win`.
