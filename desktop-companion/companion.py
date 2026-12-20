import datetime as dt
import json, os, re, socket, subprocess, threading, uuid, winreg, traceback, sys
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
from task_engine import plan_task, execute_save_text
from agent_artifacts import create_document, create_presentation
from spotify_automation import play_spotify_query, search_spotify_query, control_spotify
from browser_launcher import (
    ensure_browser_session,
    browser_installation_status,
    browser_session_status,
    open_in_user_chrome,
    set_user_chrome_profile,
    set_chrome_profile_exception,
    remove_chrome_profile_exception,
)
from updater import CURRENT_VERSION, check_for_update, install_latest_update
from capability_runtime import runtime_health, import_review_queue, list_adapters, save_adapter, run_adapter, import_openapi, rollback_local_adapter, auto_monitor_status, set_auto_monitor, start_auto_monitor, list_api_credentials, save_api_credential, delete_api_credential
try:
    from ui_automation import list_windows, inspect_window, inspect_active_website, activate_browser_tab, perform_action as perform_desktop_action, capture_window, click_window_point, hover_window_point, drag_window_points, save_sticky_note, pause_foreground_audio, resume_foreground_audio, Desktop as UIA_DESKTOP, automation_health as ui_automation_health
except Exception as _uia_import_exc:
    _UIA_IMPORT_ERROR = f"{type(_uia_import_exc).__name__}: {_uia_import_exc}"
    def _ui_missing(*args, **kwargs):
        raise RuntimeError("UI automation module is unavailable. Restart or reinstall the Minin desktop app.")
    list_windows = inspect_window = inspect_active_website = activate_browser_tab = perform_desktop_action = capture_window = click_window_point = hover_window_point = drag_window_points = save_sticky_note = pause_foreground_audio = resume_foreground_audio = _ui_missing
    UIA_DESKTOP = None
    def ui_automation_health():
        return {"available": False, "backend": "uia", "error": _UIA_IMPORT_ERROR}

try:
    from browser_engine import (
        browser_health,
        inspect_browser_page,
        navigate_browser,
        click_browser_element,
        fill_browser_element,
        press_browser_key,
        scroll_browser_page,
        research_web,
    )
except ImportError:
    def _browser_missing(*args, **kwargs):
        raise RuntimeError("Playwright browser automation is unavailable in this Minin desktop installation.")
    browser_health = inspect_browser_page = navigate_browser = click_browser_element = fill_browser_element = press_browser_key = scroll_browser_page = research_web = _browser_missing


def perform_action(data):
    """Prefer Playwright for Minin-managed browser windows, with exact-window UIA fallback."""
    action = str(data.get("action") or "").casefold()
    control_type = str(data.get("control_type") or "")
    control_name = str(data.get("control_name") or "").strip()
    window_id = str(data.get("window_id") or "")
    if window_id and action in {"click", "type_text", "press_key"}:
        managed = browser_session_status()
        if managed.get("connected") and managed.get("pid"):
            window = next((item for item in list_windows() if item.get("window_id") == window_id), None)
            if window and window.get("process_id") == managed["pid"]:
                title = str(window.get("title") or "")
                if action == "click" and control_name:
                    roles = {
                        "Button": "button", "Hyperlink": "link", "Link": "link",
                        "TabItem": "tab", "MenuItem": "menuitem", "CheckBox": "checkbox",
                        "RadioButton": "radio", "ComboBox": "combobox",
                    }
                    role = roles.get(control_type)
                    if role:
                        return click_browser_element(
                            control_name, by="role", role=role,
                            important=True, confirmed=data.get("confirmed") is True,
                            expected_page_title=title,
                        )
                elif action == "type_text" and control_name and control_type == "Edit":
                    return fill_browser_element(
                        control_name, data.get("text"), by="label",
                        expected_page_title=title,
                    )
                elif action == "press_key":
                    return press_browser_key(data.get("key"), expected_page_title=title)
    return perform_desktop_action(data)


HOST, PORT = "127.0.0.1", int(os.environ.get("VN_COMPANION_PORT", "8765"))
APPDATA = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "VisionaryNexus"
ALARM_DIR = APPDATA / "alarms"
ALARM_DIR.mkdir(parents=True, exist_ok=True)

STARTUP_VALUE = "VisionaryNexusCompanion"
STARTUP_REG_PATH = r"Software\Microsoft\Windows\CurrentVersion\Run"
STARTUP_SETTINGS = APPDATA / "settings.json"


def _startup_enabled():
    try:
        saved = json.loads(STARTUP_SETTINGS.read_text(encoding="utf-8"))
        if isinstance(saved, dict) and isinstance(saved.get("launch_at_startup"), bool):
            return saved["launch_at_startup"]
    except (OSError, ValueError):
        pass
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, STARTUP_REG_PATH) as key:
            command, _ = winreg.QueryValueEx(key, STARTUP_VALUE)
        return bool(command)
    except OSError:
        legacy = Path(os.environ.get("APPDATA", str(Path.home()))) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup" / "Visionary Nexus Companion.lnk"
        return legacy.exists()


def _startup_command():
    executable = Path(sys.executable)
    pythonw = executable.with_name("pythonw.exe")
    if pythonw.is_file():
        executable = pythonw
    return f'"{executable}" "{Path(__file__).resolve()}"'


def set_startup_enabled(enabled):
    if os.environ.get("VN_EMBEDDED") == "1":
        enabled = False
    if not isinstance(enabled, bool):
        raise ValueError("enabled must be a boolean.")
    APPDATA.mkdir(parents=True, exist_ok=True)
    settings = {}
    try:
        settings = json.loads(STARTUP_SETTINGS.read_text(encoding="utf-8"))
        if not isinstance(settings, dict):
            settings = {}
    except (OSError, ValueError):
        pass
    settings["launch_at_startup"] = enabled
    temporary = STARTUP_SETTINGS.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(settings, indent=2), encoding="utf-8")
    temporary.replace(STARTUP_SETTINGS)
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, STARTUP_REG_PATH) as key:
        if enabled:
            winreg.SetValueEx(key, STARTUP_VALUE, 0, winreg.REG_SZ, _startup_command())
        else:
            try:
                winreg.DeleteValue(key, STARTUP_VALUE)
            except FileNotFoundError:
                pass
    legacy = Path(os.environ.get("APPDATA", str(Path.home()))) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup" / "Visionary Nexus Companion.lnk"
    try:
        legacy.unlink()
    except FileNotFoundError:
        pass
    return {"success": True, "enabled": enabled, "message": "Startup preference saved."}


def get_startup_settings():
    if os.environ.get("VN_EMBEDDED") == "1":
        return {"success": True, "enabled": False, "mode": "managed by Minin desktop app"}
    enabled = _startup_enabled()
    return {"success": True, "enabled": enabled, "mode": "automatic" if enabled else "manual"}


def apply_startup_preference():
    try:
        saved = json.loads(STARTUP_SETTINGS.read_text(encoding="utf-8"))
        enabled = saved.get("launch_at_startup") if isinstance(saved, dict) else None
    except (OSError, ValueError):
        enabled = None
    return set_startup_enabled(enabled if isinstance(enabled, bool) else True)


def log_companion_exception():
    try:
        APPDATA.mkdir(parents=True, exist_ok=True)
        with (APPDATA / "companion-errors.log").open("a", encoding="utf-8") as stream:
            stream.write("\n[" + datetime.now().astimezone().isoformat() + "]\n")
            stream.write(traceback.format_exc())
    except Exception:
        pass
ORIGINS = {"https://heyminin.vercel.app", "https://visionary-vexus.vercel.app", "https://visionary-nexus-theta.vercel.app", "https://minin-smart.vercel.app", "http://localhost:8443", "http://127.0.0.1:8443", "http://localhost:5173", "http://127.0.0.1:5173"}
ORIGINS.update(x.strip() for x in os.environ.get("VN_ALLOWED_ORIGINS", "").split(",") if x.strip())
TIMERS = {}
def norm(s): return re.sub(r"[^a-z0-9]+", " ", s.casefold()).strip()
def discover_apps():
    roots = [Path(os.environ.get("APPDATA", "")) / "Microsoft/Windows/Start Menu/Programs", Path(os.environ.get("ProgramData", "C:/ProgramData")) / "Microsoft/Windows/Start Menu/Programs", Path.home() / "Desktop"]
    found = {}
    for root in roots:
        if root.exists():
            try:
                for p in root.rglob("*.lnk"): found.setdefault(norm(p.stem), {"name": p.stem, "kind": "shortcut", "target": str(p)})
            except OSError: pass
    for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
        try:
            with winreg.OpenKey(hive, r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths") as root:
                for i in range(winreg.QueryInfoKey(root)[0]):
                    try:
                        key = winreg.EnumKey(root, i)
                        with winreg.OpenKey(root, key) as sub: target, _ = winreg.QueryValueEx(sub, None)
                        name = Path(key).stem
                        found.setdefault(norm(name), {"name": name, "kind": "executable", "target": target.strip('"')})
                    except OSError: pass
        except OSError: pass
    return sorted(found.values(), key=lambda x: x["name"].casefold())
def launch_app(name):
    key, apps = norm(name), discover_apps()
    app = next((x for x in apps if norm(x["name"]) == key), None)
    # Spotify may be installed as an MSIX app without a Start Menu shortcut.
    # Prefer its registered Store app over similarly named helper executables.
    if app is None and key == "spotify":
        try:
            os.startfile(r"shell:AppsFolder\SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify")
            return {"success": True, "app": "Spotify", "kind": "windows_store_app"}
        except OSError:
            pass
    if app is None:
        app = next((x for x in apps if key and (key in norm(x["name"]) or norm(x["name"]) in key)
                    and not (key == "spotify" and "cli" in norm(x["name"]).split())), None)
    if app:
        os.startfile(app["target"]) if app["kind"] == "shortcut" else subprocess.Popen([app["target"]], close_fds=True)
        return {"success": True, "app": app["name"], "kind": app["kind"]}
    uri = {"clock": "ms-clock:", "windows clock": "ms-clock:", "calculator": "calculator:", "settings": "ms-settings:"}.get(key)
    if uri: os.startfile(uri); return {"success": True, "app": name, "kind": "windows_uri"}
    return {"success": False, "needs_connection": True, "error": f"{name} was not found in Start Menu shortcuts or registered App Paths."}

def open_website(url):
    value = str(url or "").strip()
    if not value or len(value) > 2048 or any(ord(char) < 32 for char in value):
        raise ValueError("Provide a valid website URL.")
    parsed = urlparse(value)
    if parsed.scheme.casefold() not in ("http", "https") or not parsed.hostname:
        raise ValueError("Only http and https website URLs can be opened.")
    if parsed.username is not None or parsed.password is not None:
        raise ValueError("Website URLs containing embedded credentials are not allowed.")
    try:
        parsed.port
    except ValueError:
        raise ValueError("The website URL contains an invalid port.")
    if any(char.isspace() for char in parsed.hostname):
        raise ValueError("The website URL contains an invalid hostname.")
    # Website navigation belongs in the user's everyday Chrome profile so
    # existing sign-ins, bookmarks, and cookies are available. The isolated
    # Playwright profile remains available for dedicated automation endpoints.
    return open_in_user_chrome(value)

def resolve_website_domain(raw):
    domain = str(raw or "").strip().rstrip(".").casefold()
    if not domain or len(domain) > 253 or any(ch.isspace() for ch in domain) or "/" in domain or ":" in domain or "@" in domain:
        raise ValueError("Provide a hostname only, such as example.com.")
    labels = domain.split(".")
    if len(labels) < 2 or any(not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label) for label in labels):
        raise ValueError("That hostname is not valid.")
    try:
        records = socket.getaddrinfo(domain, 443, type=socket.SOCK_STREAM)
    except socket.gaierror:
        return {"success": False, "domain": domain, "resolves": False, "error": "No DNS address record was found for that hostname."}
    addresses = sorted({item[4][0] for item in records})
    return {"success": bool(addresses), "domain": domain, "resolves": bool(addresses), "addresses": addresses[:8]}

def spotify_media_control(action):
    value = str(action or "").casefold()
    if value not in {"play_pause", "pause", "resume", "next", "previous", "stop"}:
        raise ValueError("Allowed Spotify actions are play_pause, pause, resume, next, previous, and stop.")
    return control_spotify(value)

def parse_time(text):
    m = re.search(r"\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b", text, re.I)
    if m:
        h, minute, second, mer = int(m[1]), int(m[2] or 0), int(m[3] or 0), m[4].lower().replace(".", "")
        if not 1 <= h <= 12 or minute > 59 or second > 59: raise ValueError("That alarm time is invalid.")
        h = h % 12 + (12 if mer == "pm" else 0)
    else:
        m = re.search(r"\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?\b", text)
        if not m: raise ValueError("Tell me a time such as 4 PM or 4:44:02 PM.")
        h, minute, second = int(m[1]), int(m[2]), int(m[3] or 0)
    now = dt.datetime.now()
    when = now.replace(hour=h, minute=minute, second=second, microsecond=0)
    if when <= now: when += dt.timedelta(days=1)
    return when
def set_alarm(request):
    when, alarm_id = parse_time(request), uuid.uuid4().hex[:10]
    script = ALARM_DIR / (alarm_id + ".ps1")
    script.write_text("Add-Type -AssemblyName System.Windows.Forms\nwhile ($true) { [System.Media.SystemSounds]::Alarm.Play(); $null = [System.Windows.Forms.MessageBox]::Show('Your Minin alarm is ringing.', 'Minin alarm'); break }\n", encoding="utf-8")
    def ring():
        subprocess.Popen(["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(script)], creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    fallback = False
    if when.second == 0:
        try:
            subprocess.run(["schtasks", "/Create", "/SC", "ONCE", "/ST", when.strftime("%H:%M"), "/SD", when.strftime("%m/%d/%Y"), "/TN", "VisionaryNexus_Alarm_" + alarm_id, "/TR", f'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "{script}"', "/F", "/IT"], check=True, capture_output=True, timeout=15)
            fallback = True
        except (OSError, subprocess.SubprocessError): pass
    if not fallback:
        timer = threading.Timer(max(0.1, (when - dt.datetime.now()).total_seconds()), ring)
        timer.daemon = True; timer.start(); TIMERS[alarm_id] = timer
    precision = "Windows Task Scheduler (minute precision)" if fallback else "seconds while Minin remains running"
    return {"success": True, "alarm_id": alarm_id, "scheduled_for": when.isoformat(timespec="seconds"), "task_scheduler_fallback": fallback, "precision": precision, "note": "The laptop must be awake and the user signed in for the interactive alert. Keep Minin running for second-level precision."}
class Handler(BaseHTTPRequestHandler):
    def reply(self, status, data):
        origin = self.headers.get("Origin", "")
        self.send_response(status)
        if origin in ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin); self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS"); self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Content-Type", "application/json"); self.send_header("Cache-Control", "no-store"); self.end_headers()
        if status != 204: self.wfile.write(json.dumps(data).encode())
    def do_OPTIONS(self):
        self.reply(204, {}) if self.headers.get("Origin") in ORIGINS else self.reply(403, {"success": False, "error": "Origin not allowed"})
    def do_GET(self):
        if self.headers.get("Origin") not in ORIGINS: return self.reply(403, {"success": False, "error": "Origin not allowed"})
        path = urlparse(self.path).path
        if path == "/startup": return self.reply(200, get_startup_settings())
        if path == "/updates/check":
            if os.environ.get("VN_EMBEDDED") == "1":
                return self.reply(200, {"success": True, "update_available": False, "managed_by_desktop_app": True, "message": "Automation updates are delivered with Minin desktop updates."})
            return self.reply(200, check_for_update())
        if path == "/health": return self.reply(200, {"success": True, "name": "Minin Desktop Automation" if os.environ.get("VN_EMBEDDED") == "1" else "Minin Desktop Automation", "version": CURRENT_VERSION, "embedded": os.environ.get("VN_EMBEDDED") == "1", "pid": os.getpid()})
        if path == "/capabilities/runtime": return self.reply(200, runtime_health())
        if path == "/capabilities/adapters": return self.reply(200, list_adapters())
        if path == "/capabilities/credentials": return self.reply(200, list_api_credentials())
        if path == "/capabilities/monitoring": return self.reply(200, auto_monitor_status())
        if path == "/automation/health":
            inventory = browser_installation_status()
            managed = browser_session_status()
            browser = browser_health(connect=bool(managed.get("connected")))
            browser["browser"] = managed.get("browser") or inventory.get("browser") or "Chromium"
            setup = {
                **inventory,
                "success": bool(inventory.get("installed")),
                "connected": bool(managed.get("connected")),
                "profile": managed.get("profile") if managed.get("connected") else inventory.get("preferred_profile", ""),
                "mode": "managed_playwright" if managed.get("connected") else "on_demand",
            }
            if not setup["connected"]:
                setup["message"] = "Playwright starts its isolated Minin profile when needed. Your everyday Chrome profile remains untouched."
            return self.reply(200, {
                "success": True,
                "name": "Minin Desktop Automation",
                "version": CURRENT_VERSION,
                "embedded": os.environ.get("VN_EMBEDDED") == "1",
                "pid": os.getpid(),
                "desktop_uia_available": bool(ui_automation_health().get("available")),
                "desktop_uia": ui_automation_health(),
                "browser_setup": setup,
                "browser": browser,
            })
        if path == "/browser/health":
            inventory = browser_installation_status()
            managed = browser_session_status()
            result = browser_health(connect=bool(managed.get("connected")))
            result["browser"] = managed.get("browser") or inventory.get("browser") or "Chromium"
            connected = bool(managed.get("connected"))
            result["setup"] = {
                **inventory,
                "success": bool(inventory.get("installed")),
                "connected": connected,
                "profile": managed.get("profile") if connected else inventory.get("preferred_profile", ""),
                "mode": "managed_playwright" if connected else "on_demand",
            }
            return self.reply(200 if result.get("installed") else 503, result)
        if path == "/browser/inspect":
            try:
                # This route launches the isolated Playwright browser on demand.
                # Inspection is an explicit browser action: start Minin's
                # isolated Playwright session if it has not been launched yet.
                # The everyday Chrome profile remains untouched.
                managed = browser_session_status(allow_launch=True)
                if not managed.get("connected"):
                    return self.reply(503, {
                        "success": False,
                        "error": managed.get("error") or "Minin could not start its managed Playwright browser.",
                    })
                result = inspect_browser_page()
                result["automation_mode"] = "playwright"
                result["browser"] = managed.get("browser") or result.get("browser")
                result["message"] = "Connected to Minin's managed Playwright browser."
                return self.reply(200, result)
            except RuntimeError as e:
                return self.reply(503, {"success": False, "error": str(e)})
        if path == "/research/health":
            try:
                setup = ensure_browser_session(allow_launch=True)
                return self.reply(200 if setup.get("success") else 503, {"success": bool(setup.get("success")), "browser": setup.get("browser", ""), "profile": setup.get("profile", "")})
            except RuntimeError as e:
                return self.reply(503, {"success": False, "error": str(e)})
        if path == "/apps": return self.reply(200, {"success": True, "apps": [{"name": a["name"], "kind": a["kind"]} for a in discover_apps()]})
        if path == "/windows":
            try:
                return self.reply(200, {"success": True, "windows": list_windows()})
            except RuntimeError as e: return self.reply(503, {"success": False, "error": str(e)})
        if path == "/website/inspect":
            try:
                result = inspect_active_website()
                return self.reply(200 if result.get("success") else 409, result)
            except RuntimeError as e:
                return self.reply(503, {"success": False, "error": str(e)})
        self.reply(404, {"success": False, "error": "Not found"})
    def do_POST(self):
        if self.headers.get("Origin") not in ORIGINS: return self.reply(403, {"success": False, "error": "Origin not allowed"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length < 0 or length > 100000: return self.reply(413, {"success": False, "error": "Request body too large"})
            data = json.loads(self.rfile.read(length) or b"{}")
            path = urlparse(self.path).path
            if path == "/startup":
                result = set_startup_enabled(data.get("enabled"))
                return self.reply(200, result)
            if path == "/updates/install":
                if os.environ.get("VN_EMBEDDED") == "1":
                    return self.reply(410, {"success": False, "error": "Automation updates are included in Minin desktop updates."})
                result = install_latest_update()
                return self.reply(200 if result.get("success") else 409, result)
            if path == "/capabilities/review-queue":
                result = import_review_queue(data.get("requests") or [])
                return self.reply(200, result)
            if path == "/capabilities/adapters":
                result = save_adapter(data)
                return self.reply(200, result)
            if path == "/capabilities/credentials":
                result = save_api_credential(str(data.get("adapter_id") or ""), str(data.get("secret") or ""),
                                             str(data.get("auth_type") or "bearer"),
                                             str(data.get("header_name") or "Authorization"))
                return self.reply(200, result)
            if path == "/capabilities/credentials/delete":
                result = delete_api_credential(str(data.get("adapter_id") or ""))
                return self.reply(200, result)
            if path == "/capabilities/openapi/import":
                result = import_openapi(str(data.get("spec_url") or ""))
                return self.reply(200, result)
            if path == "/capabilities/adapters/run":
                result = run_adapter(str(data.get("adapter_id") or ""), data.get("confirmed") is True)
                return self.reply(200, result)
            if path == "/capabilities/adapters/rollback":
                result = rollback_local_adapter(str(data.get("adapter_id") or ""))
                return self.reply(200, result)
            if path == "/capabilities/monitoring":
                result = set_auto_monitor(data.get("enabled"))
                return self.reply(200, result)
            if path == "/open-url":
                result = open_website(data.get("url")); return self.reply(200, result)
            if path == "/browser/profile":
                result = set_user_chrome_profile(data.get("profile_directory"))
                return self.reply(200 if result.get("success") else 400, result)
            if path == "/browser/profile-exception":
                if data.get("remove") is True:
                    result = remove_chrome_profile_exception(data.get("domain"))
                else:
                    result = set_chrome_profile_exception(data.get("domain"), data.get("profile_directory"))
                return self.reply(200 if result.get("success") else 400, result)
            if path == "/browser/navigate":
                setup = ensure_browser_session(allow_launch=True)
                if not setup.get("success"): return self.reply(503, setup)
                result = navigate_browser(data.get("url")); return self.reply(200 if result.get("success") else 409, result)
            if path == "/research/search":
                setup = ensure_browser_session(allow_launch=True)
                if not setup.get("success"): return self.reply(503, setup)
                result = research_web(data.get("query"), data.get("max_sources", 5))
                return self.reply(200 if result.get("success") else 404, result)
            if path == "/browser/click":
                setup = ensure_browser_session()
                if not setup.get("success"): return self.reply(503, setup)
                result = click_browser_element(
                    data.get("target"), data.get("by", "auto"), data.get("role"),
                    data.get("expected_url"), data.get("expected_text"), data.get("expected_selector"),
                    data.get("important", True), data.get("confirmed", False),
                    data.get("expected_page_title"),
                )
                status = 409 if result.get("requires_confirmation") else 200 if result.get("success") else 400
                return self.reply(status, result)
            if path == "/browser/scroll":
                setup = ensure_browser_session()
                if not setup.get("success"): return self.reply(503, setup)
                result = scroll_browser_page(data.get("direction"), data.get("amount", 640), data.get("expected_page_title"))
                return self.reply(200 if result.get("success") else 409, result)
            if path == "/browser/fill":
                setup = ensure_browser_session()
                if not setup.get("success"): return self.reply(503, setup)
                result = fill_browser_element(data.get("target"), data.get("value"), data.get("by", "auto"), data.get("role"))
                return self.reply(200 if result.get("success") else 409, result)
            if path == "/website/inspect":
                try:
                    result = inspect_active_website(data.get("window_id"))
                    return self.reply(200 if result.get("success") else 409, result)
                except RuntimeError as e:
                    return self.reply(503, {"success": False, "error": str(e)})
            if path == "/website/resolve":
                result = resolve_website_domain(data.get("domain")); return self.reply(200 if result.get("success") else 404, result)
            if path == "/website/activate":
                result = activate_browser_tab(data.get("domain"), data.get("activity"), data.get("window_id"), data.get("profile_directory")); return self.reply(200 if result.get("success") else 409, result)
            if path == "/spotify/search":
                result = search_spotify_query(data.get("query")); return self.reply(200 if result.get("success") else 409, result)
            if path == "/spotify/play":
                result = play_spotify_query(data.get("query")); return self.reply(200 if result.get("success") else 409, result)
            if path == "/spotify/control":
                result = spotify_media_control(data.get("action")); return self.reply(200 if result.get("success") else 409, result)
            if path == "/launch":
                result = launch_app(str(data.get("app") or "")); return self.reply(200 if result["success"] else 404, result)
            if path == "/ui/inspect":
                result = inspect_window(data.get("window_id")); return self.reply(200, result)
            if path == "/ui/screenshot":
                result = capture_window(data.get("window_id")); return self.reply(200, result)
            if path == "/ui/click-point":
                result = click_window_point(data.get("window_id"), data.get("x"), data.get("y"))
                return self.reply(200, result)
            if path == "/ui/hover-point":
                result = hover_window_point(data.get("window_id"), data.get("x"), data.get("y"))
                return self.reply(200, result)
            if path == "/ui/drag-point":
                result = drag_window_points(data.get("window_id"), data.get("start_x"), data.get("start_y"), data.get("end_x"), data.get("end_y"))
                return self.reply(200, result)
            if path == "/task/plan":
                return self.reply(200, plan_task(data))
            if path == "/task/execute":
                task = str(data.get("task") or "").strip().casefold()
                if task == "save_text": return self.reply(200, execute_save_text(data))
                if task == "create_document": return self.reply(200, create_document(data))
                if task == "create_presentation": return self.reply(200, create_presentation(data))
                if task == "launch_app":
                    planned = plan_task(data)
                    if not planned.get("ready"): return self.reply(200, planned)
                    result = launch_app(planned["app"]); return self.reply(200 if result["success"] else 404, result)
                return self.reply(400, {"success": False, "error": "Supported execution tasks are save_text, create_document, create_presentation, and launch_app."})
            if path == "/ui/action":
                result = perform_action(data)
                return self.reply(200 if result.get("success") else 409 if result.get("requires_confirmation") else 400, result)
            if path == "/audio/focus/pause":
                result = pause_foreground_audio()
                return self.reply(200 if result.get("success") else 409, result)
            if path == "/audio/focus/resume":
                result = resume_foreground_audio()
                return self.reply(200 if result.get("success") else 409, result)
            if path == "/task/sticky-notes":
                result = save_sticky_note(data.get("text"))
                return self.reply(200 if result.get("success") else 400, result)
            if path == "/alarm": return self.reply(410, {"success": False, "error": "Built-in alarms have been removed. Use the browser alarm website."})
            self.reply(404, {"success": False, "error": "Not found"})
        except ValueError as e: self.reply(400, {"success": False, "error": str(e)})
        except RuntimeError as e: self.reply(503, {"success": False, "error": str(e)})
        except Exception as e:
            log_companion_exception()
            self.reply(500, {"success": False, "error": type(e).__name__})
    def log_message(self, *args): pass
def log_runtime_startup(message):
    try:
        APPDATA.mkdir(parents=True, exist_ok=True)
        with (APPDATA / "desktop-automation-startup.log").open("a", encoding="utf-8") as stream:
            stream.write("\n[" + datetime.now().astimezone().isoformat() + "] " + str(message) + "\n")
    except Exception:
        pass


if __name__ == "__main__":
    try:
        if "--self-test" in sys.argv:
            report = {
                "success": True,
                "pywinauto": ui_automation_health(),
                "playwright": browser_health(connect=False),
            }
            report["success"] = bool(report["pywinauto"].get("available") and report["playwright"].get("installed"))
            print(json.dumps(report))
            raise SystemExit(0 if report["success"] else 2)
        if os.environ.get("VN_EMBEDDED") == "1":
            set_startup_enabled(False)
        else:
            apply_startup_preference()
        start_auto_monitor()
        log_runtime_startup("Python runtime entered main; embedded=" + str(os.environ.get("VN_EMBEDDED") == "1") + "; pid=" + str(os.getpid()))
        server = ThreadingHTTPServer((HOST, PORT), Handler)
        log_runtime_startup("HTTP server listening on " + HOST + ":" + str(PORT) + "; browser setup is lazy")
        server.serve_forever()
    except Exception:
        log_companion_exception()
        log_runtime_startup(traceback.format_exc())
        raise
