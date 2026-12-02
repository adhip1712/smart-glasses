# Backend integration

Universal App Control uses the existing FastAPI backend; it does not create a second server or duplicate authentication.

Required existing routes:
- `POST /api/desktop/agent/plan` — multimodal AI planner. Receives the user's goal, target-window title, visible text, accessible controls, screenshot, and action history. Returns one next action with a confidence score.
- `POST /api/desktop/website/visual-match` — screenshot-grounded visual target matching and post-action verification.
- `POST /api/intent/classify` — existing intent classification/polishing used by Visionary Nexus.

These routes currently live in `backend/api.py`. The AI planner requires the configured Groq vision model. The local backend health endpoint reported Groq configured during this implementation.

The planner has safety gates for authentication/consent/CAPTCHA/age/security checks, sensitive fields, consequential actions requiring confirmation, and live ranked/competitive multiplayer gameplay. Do not remove these gates when refactoring the backend into this module.
