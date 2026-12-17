# Minin desktop automation runtime

This folder contains the Python automation runtime embedded inside the Minin Windows desktop app. It is built by `build-embedded.ps1` and bundled under the app's `resources/automation` directory.

The separate Windows Companion installer is retired for new installations. The desktop app starts, supervises, and updates this runtime; users do not install or update it separately. Existing Companion startup entries are migrated by the desktop app while preserving the existing user data directory.

The runtime uses Playwright for managed browser sessions and Windows UI Automation for supported desktop controls. The Minin desktop installer is built from `../desktop` with `npm run dist:win`.

## Website inspection contract

- GET /website/inspect inspects the currently foreground browser window for explicit page inspection.
- POST /website/inspect accepts { "window_id": "<id from /windows>" } and refreshes inspection for that exact browser window. It does not switch to or inspect a different foreground window.
- POST /website/activate accepts a domain and optional window_id. When window_id is supplied, it only activates a matching tab inside that exact browser window.
- Both forms return the same page title, visible text, and accessible controls. The POST form is used by the iterative Universal App Control loop after each action.

## Safe pointer hover

POST /ui/action supports click, hover, type_text, and press_key. Hover moves the pointer over one uniquely matched, visible, enabled control without clicking it. Universal App Control then captures and inspects the page again before choosing a follow-up action.

## Screenshot-based hover

POST /ui/hover-point accepts a window_id and normalized x/y coordinates. It moves the pointer inside that exact window without pressing the mouse button. The agent must capture and inspect a fresh screenshot before any subsequent click.
