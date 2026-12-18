"""Automatic local Chromium launcher for Visionary Nexus.

Prefers installed Google Chrome, falls back to Microsoft Edge, and keeps the
automation profile separate from the user's everyday browser profile.
"""
from __future__ import annotations

import json
import os
import re
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

import psutil

_LOCK = threading.RLock()
_PROCESS = None
_ACTIVE = None
_PROFILE = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "VisionaryNexus" / "ChromeAutomationProfile"
_SESSION_FILE = _PROFILE.parent / "ChromeAutomationSession.json"
_PROFILE_SETTINGS = _PROFILE.parent / "ChromeProfileSettings.json"
_BASE_PORT = int(os.environ.get("VN_BROWSER_CDP_PORT", "9222"))
_PORT_LIMIT = 12


def _candidates():
    roots = [
        (os.environ.get("ProgramFiles", r"C:\Program Files"), "Google/Chrome/Application/chrome.exe", "Google Chrome"),
        (os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"), "Google/Chrome/Application/chrome.exe", "Google Chrome"),
        (os.environ.get("LOCALAPPDATA", ""), "Google/Chrome/Application/chrome.exe", "Google Chrome"),
        (os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"), "Microsoft/Edge/Application/msedge.exe", "Microsoft Edge"),
        (os.environ.get("ProgramFiles", r"C:\Program Files"), "Microsoft/Edge/Application/msedge.exe", "Microsoft Edge"),
    ]
    seen = set()
    for base, relative, label in roots:
        if not base:
            continue
        path = Path(base) / relative
        key = str(path).casefold()
        if key not in seen and path.is_file():
            seen.add(key)
            yield str(path), label


def _chrome_user_data_dir():
    return Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "Google" / "Chrome" / "User Data"


def discover_chrome_profiles():
    """Return display-safe Chrome profiles and the explicitly selected profile."""
    user_data = _chrome_user_data_dir()
    state = {}
    try:
        loaded = json.loads((user_data / "Local State").read_text(encoding="utf-8"))
        if isinstance(loaded, dict):
            state = loaded
    except (OSError, ValueError):
        pass

    profile_state = state.get("profile")
    if not isinstance(profile_state, dict):
        profile_state = {}
    info_cache = profile_state.get("info_cache")
    if not isinstance(info_cache, dict):
        info_cache = {}
    last_used = profile_state.get("last_used")
    profiles = {}

    if user_data.is_dir():
        try:
            folders = list(user_data.iterdir())
        except OSError:
            folders = []
        for folder in folders:
            if not folder.is_dir() or not (folder.name == "Default" or folder.name.startswith("Profile ")):
                continue
            metadata = info_cache.get(folder.name, {})
            label = metadata.get("name") if isinstance(metadata, dict) else None
            label = " ".join(str(label or folder.name).split())[:80]
            profiles[folder.name] = label or folder.name

    last_used_profile = last_used if isinstance(last_used, str) and last_used in profiles else None
    if last_used_profile is None:
        last_used_profile = "Default" if "Default" in profiles else next(iter(profiles), None)

    selected = last_used_profile
    saved = {}
    try:
        loaded_settings = json.loads(_PROFILE_SETTINGS.read_text(encoding="utf-8"))
        saved = loaded_settings if isinstance(loaded_settings, dict) else {}
        candidate = saved.get("profile_directory")
        if isinstance(candidate, str) and candidate in profiles:
            selected = candidate
    except (OSError, ValueError):
        pass

    site_exceptions = []
    raw_exceptions = saved.get("site_exceptions", {})
    if isinstance(raw_exceptions, dict):
        for raw_domain, directory in raw_exceptions.items():
            domain = str(raw_domain or "").strip().casefold().removeprefix("www.")
            if (re.fullmatch(r"[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?", domain)
                    and "." in domain and ".." not in domain and directory in profiles):
                site_exceptions.append({
                    "domain": domain,
                    "profile_directory": directory,
                    "profile_name": profiles[directory],
                })
    site_exceptions.sort(key=lambda item: item["domain"])

    ordered = sorted(profiles, key=lambda value: (value != "Default", value.casefold()))
    return {
        "profiles": [
            {
                "directory": directory,
                "name": profiles[directory],
                "preferred": directory == last_used_profile,
                "selected": directory == selected,
            }
            for directory in ordered
        ],
        "profile_count": len(ordered),
        "preferred_profile": profiles.get(selected, ""),
        "preferred_profile_directory": selected or "",
        "last_used_profile_directory": last_used_profile or "",
        "site_exceptions": site_exceptions,
    }


def _read_profile_settings():
    try:
        value = json.loads(_PROFILE_SETTINGS.read_text(encoding="utf-8"))
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def _write_profile_settings(value):
    _PROFILE_SETTINGS.parent.mkdir(parents=True, exist_ok=True)
    temporary = _PROFILE_SETTINGS.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary.replace(_PROFILE_SETTINGS)


def _validated_site_domain(value):
    domain = str(value or "").strip().casefold().removeprefix("https://").removeprefix("http://").split("/", 1)[0].split(":", 1)[0].rstrip(".")
    if domain.startswith("www."):
        domain = domain[4:]
    if (len(domain) > 253 or "." not in domain or ".." in domain
            or not re.fullmatch(r"[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?", domain)):
        raise ValueError("Enter a valid website domain, such as youtube.com.")
    return domain


def set_chrome_profile_exception(domain, profile_directory):
    hostname = _validated_site_domain(domain)
    available = discover_chrome_profiles()
    names = {item["directory"]: item["name"] for item in available["profiles"]}
    requested = str(profile_directory or "").strip()
    if requested not in names:
        raise ValueError("Choose one of the available Chrome profiles.")
    saved = _read_profile_settings()
    exceptions = saved.get("site_exceptions")
    if not isinstance(exceptions, dict):
        exceptions = {}
    exceptions[hostname] = requested
    saved["site_exceptions"] = exceptions
    _write_profile_settings(saved)
    return {"success": True, "domain": hostname, "profile_directory": requested,
            "profile_name": names[requested], "message": hostname + " will open in " + names[requested] + "."}


def remove_chrome_profile_exception(domain):
    hostname = _validated_site_domain(domain)
    saved = _read_profile_settings()
    exceptions = saved.get("site_exceptions")
    if not isinstance(exceptions, dict) or hostname not in exceptions:
        return {"success": True, "domain": hostname, "removed": False}
    exceptions.pop(hostname, None)
    saved["site_exceptions"] = exceptions
    _write_profile_settings(saved)
    return {"success": True, "domain": hostname, "removed": True}


def set_user_chrome_profile(profile_directory):
    """Persist only a profile directory discovered from Chrome's own profile list."""
    requested = str(profile_directory or "").strip()
    available = discover_chrome_profiles()
    names = {
        item["directory"]: item["name"]
        for item in available["profiles"]
        if isinstance(item, dict) and item.get("directory")
    }
    if requested not in names:
        raise ValueError("Choose one of the available Chrome profiles.")

    saved = _read_profile_settings()
    saved["profile_directory"] = requested
    _write_profile_settings(saved)
    return {
        "success": True,
        "profile_directory": requested,
        "profile_name": names[requested],
        "message": "Chrome profile selection saved. New website launches will use this profile.",
    }


def _chrome_is_running():
    for process in psutil.process_iter(["name"]):
        try:
            if str(process.info.get("name") or "").casefold() == "chrome.exe":
                return True
        except (psutil.Error, OSError):
            continue
    return False


def browser_installation_status():
    installed = list(_candidates())
    chrome = next((item for item in installed if item[1] == "Google Chrome"), None)
    selected = chrome or next((item for item in installed if item[1] == "Microsoft Edge"), None)
    profiles = discover_chrome_profiles() if chrome else {
        "profiles": [], "profile_count": 0, "preferred_profile": "", "preferred_profile_directory": ""
    }
    return {
        "installed": bool(selected),
        "browser": selected[1] if selected else "",
        "chrome_installed": chrome is not None,
        "profiles": profiles["profiles"],
        "profile_count": profiles["profile_count"],
        "preferred_profile": profiles["preferred_profile"],
        "preferred_profile_directory": profiles["preferred_profile_directory"],
        "user_browser_running": _chrome_is_running(),
    }


def _version(port):
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/version", timeout=0.8) as response:
            data = json.loads(response.read().decode("utf-8"))
        return data if isinstance(data, dict) else None
    except (OSError, ValueError, urllib.error.URLError):
        return None


def _set_engine_endpoint(port):
    import browser_engine
    browser_engine.CDP_URL = f"http://127.0.0.1:{port}"
    return browser_engine.CDP_URL


def _load_managed_session():
    try:
        value = json.loads(_SESSION_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(value, dict):
        return None
    try:
        port = int(value.get("port"))
        pid = int(value.get("pid"))
    except (TypeError, ValueError):
        return None
    if not (_BASE_PORT <= port < _BASE_PORT + _PORT_LIMIT) or pid < 1:
        return None
    if os.path.normcase(os.path.abspath(str(value.get("profile") or ""))) != os.path.normcase(os.path.abspath(str(_PROFILE))):
        return None
    return {
        "browser": str(value.get("browser") or ""),
        "executable": str(value.get("executable") or ""),
        "pid": pid,
        "port": port,
        "profile": "Minin managed profile",
        "launched_by_companion": True,
    }


def _managed_process_is_alive(session):
    try:
        process = psutil.Process(session["pid"])
        if not process.is_running() or process.name().casefold() not in {"chrome.exe", "msedge.exe"}:
            return False
        expected_executable = os.path.normcase(os.path.abspath(session["executable"]))
        if os.path.normcase(os.path.abspath(process.exe())) != expected_executable:
            return False
        arguments = [argument.casefold() for argument in process.cmdline()]
        expected_profile = os.path.normcase(os.path.abspath(str(_PROFILE))).casefold()
        profile_matches = any(
            argument.startswith("--user-data-dir=")
            and os.path.normcase(os.path.abspath(argument.split("=", 1)[1])).casefold() == expected_profile
            for argument in arguments
        )
        return (
            profile_matches
            and f"--remote-debugging-port={session['port']}" in arguments
            and "--remote-debugging-address=127.0.0.1" in arguments
        )
    except (psutil.Error, OSError, TypeError, ValueError):
        return False


def _save_managed_session(session):
    _SESSION_FILE.parent.mkdir(parents=True, exist_ok=True)
    temporary = _SESSION_FILE.with_suffix(".json.tmp")
    temporary.write_text(json.dumps({
        "browser": session["browser"],
        "executable": session["executable"],
        "pid": session["pid"],
        "port": session["port"],
        "profile": str(_PROFILE),
    }), encoding="utf-8")
    temporary.replace(_SESSION_FILE)


def _clear_managed_session():
    try:
        _SESSION_FILE.unlink()
    except FileNotFoundError:
        pass


def _port_is_available(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        try:
            listener.bind(("127.0.0.1", port))
            return True
        except OSError:
            return False


def ensure_browser_session(allow_launch=False):
    """Reconnect only to Minin's managed profile, or launch it when explicitly needed."""
    global _PROCESS, _ACTIVE
    with _LOCK:
        installed = list(_candidates())
        chrome = next((item for item in installed if item[1] == "Google Chrome"), None)
        edge = next((item for item in installed if item[1] == "Microsoft Edge"), None)
        managed = _load_managed_session()
        if managed and _managed_process_is_alive(managed):
            if _version(managed["port"]):
                _ACTIVE = managed
                _set_engine_endpoint(managed["port"])
                return {"success": True, "connected": True, **managed}
            return {
                "success": False, "connected": False, "installed": True,
                "browser": managed["browser"], "profile": managed["profile"], "pid": managed["pid"],
                "error": "Minin's managed browser is running but its automation connection is not ready. Retry shortly; the browser will not be restarted while it is still running.",
            }
        if managed:
            _clear_managed_session()
        _ACTIVE = None

        selected = chrome or edge
        if not selected:
            return {"success": False, "connected": False, "installed": False,
                    "error": "Google Chrome and Microsoft Edge were not found. Install Chrome or Edge to enable browser automation."}
        if not allow_launch:
            return {"success": False, "connected": False, "installed": True, "browser": selected[1],
                    "profile": "Minin managed profile",
                    "error": "Playwright connects when a browser action needs it. Your everyday Chrome profile remains available through Windows UI Automation."}

        free_port = next((port for port in range(_BASE_PORT, _BASE_PORT + _PORT_LIMIT)
                          if _port_is_available(port)), None)
        if free_port is None:
            return {"success": False, "connected": False,
                    "error": "No free local browser automation port is available."}

        executable, label = selected
        _PROFILE.mkdir(parents=True, exist_ok=True)
        args = [
            executable,
            "--remote-debugging-address=127.0.0.1",
            f"--remote-debugging-port={free_port}",
            f"--user-data-dir={_PROFILE}",
            "--no-first-run",
            "--no-default-browser-check",
            "--new-window",
            "https://www.google.com",
        ]
        flags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(subprocess, "DETACHED_PROCESS", 0)
        try:
            _PROCESS = subprocess.Popen(args, close_fds=True, creationflags=flags)
        except OSError as exc:
            return {"success": False, "connected": False, "error": f"Could not start {label}: {type(exc).__name__}"}

        managed = {
                "browser": label,
                "executable": executable,
                "port": free_port,
                "pid": _PROCESS.pid,
                "profile": "Minin managed profile",
                "launched_by_companion": True,
        }
        _ACTIVE = managed
        _save_managed_session(managed)
        deadline = time.monotonic() + 12
        while time.monotonic() < deadline:
            if _version(free_port):
                _set_engine_endpoint(free_port)
                return {"success": True, "connected": True, **_ACTIVE}
            time.sleep(0.25)

        return {"success": False, "connected": False, "browser": label,
                "pid": _PROCESS.pid, "error": f"{label} started, but its local automation connection did not become ready."}


def browser_session_status(allow_launch=False):
    return ensure_browser_session(allow_launch=allow_launch)

def _foreground_chrome_window(hostname, timeout=5.0):
    """Return the foreground Chrome window handle after a user-requested launch."""
    if os.name != "nt":
        return ""
    import ctypes
    deadline = time.monotonic() + timeout
    brand = str(hostname or "").casefold().removeprefix("www.").split(".", 1)[0]
    user32 = ctypes.windll.user32
    while time.monotonic() < deadline:
        try:
            handle = int(user32.GetForegroundWindow() or 0)
            if handle:
                process_id = ctypes.c_ulong()
                user32.GetWindowThreadProcessId(handle, ctypes.byref(process_id))
                process = psutil.Process(int(process_id.value))
                length = user32.GetWindowTextLengthW(handle)
                buffer = ctypes.create_unicode_buffer(max(2, length + 1))
                user32.GetWindowTextW(handle, buffer, len(buffer))
                title = buffer.value.casefold()
                if process.name().casefold() == "chrome.exe" and brand and brand in title:
                    return str(handle)
        except (psutil.Error, OSError, ValueError):
            pass
        time.sleep(0.15)
    return ""


def open_in_user_chrome(url):
    """Open a URL in the configured Chrome profile, preserving its sign-in."""
    installed = list(_candidates())
    selected = next((item for item in installed if item[1] == "Google Chrome"), None)
    if not selected:
        raise RuntimeError("Google Chrome is not installed.")
    executable, _label = selected

    inventory = discover_chrome_profiles()
    profile = inventory["preferred_profile_directory"] or "Default"
    hostname = ""
    try:
        from urllib.parse import urlsplit
        hostname = (urlsplit(str(url)).hostname or "").casefold().removeprefix("www.")
    except ValueError:
        hostname = ""
    exceptions = inventory.get("site_exceptions", [])
    matching = [
        item for item in exceptions
        if hostname == item["domain"] or hostname.endswith("." + item["domain"])
    ]
    matched_exception = max(matching, key=lambda item: len(item["domain"])) if matching else None
    if matched_exception:
        profile = matched_exception["profile_directory"]

    subprocess.Popen([executable, "--new-window", f"--profile-directory={profile}", str(url)], close_fds=True)
    window_id = _foreground_chrome_window(hostname)
    profile_info = next((item for item in inventory["profiles"] if item["directory"] == profile), {})
    return {"success": True, "url": str(url), "browser": "Google Chrome", "profile_directory": profile,
            "profile_name": profile_info.get("name", profile), "matched_exception": matched_exception["domain"] if matched_exception else "",
            "window_id": window_id, "kind": "chrome_user_profile"}
