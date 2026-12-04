"""Automatic local Chromium launcher for Visionary Nexus.

Prefers installed Google Chrome, falls back to Microsoft Edge, and keeps the
automation profile separate from the user's everyday browser profile.
"""
from __future__ import annotations

import json
import os
import subprocess
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

_LOCK = threading.RLock()
_PROCESS = None
_ACTIVE = None
_PROFILE = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "VisionaryNexus" / "ChromeAutomationProfile"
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


def ensure_browser_session():
    """Ensure a browser is connected; Chrome wins whenever it is installed."""
    global _PROCESS, _ACTIVE
    with _LOCK:
        installed = list(_candidates())
        chrome = next((item for item in installed if item[1] == "Google Chrome"), None)
        edge = next((item for item in installed if item[1] == "Microsoft Edge"), None)

        active_ports = {}
        for port in range(_BASE_PORT, _BASE_PORT + _PORT_LIMIT):
            details = _version(port)
            if details:
                active_ports[port] = details

        # Reuse an existing Chrome session, even if another browser owns 9222.
        chrome_port = next((port for port, info in active_ports.items()
                            if "Chrome/" in str(info.get("Browser", ""))), None)
        if chrome_port is not None:
            _ACTIVE = {"browser": "Google Chrome", "port": chrome_port,
                       "launched_by_companion": False, "profile": "existing Chrome automation session"}
            _set_engine_endpoint(chrome_port)
            return {"success": True, "connected": True, **_ACTIVE}

        # Edge is a fallback only when Chrome is not installed.
        if not chrome and active_ports:
            port, info = next(iter(active_ports.items()))
            product = str(info.get("Browser", "Chromium")).split("/", 1)[0]
            _ACTIVE = {"browser": product, "port": port, "launched_by_companion": False,
                       "profile": "existing browser session"}
            _set_engine_endpoint(port)
            return {"success": True, "connected": True, **_ACTIVE}

        selected = chrome or edge
        if not selected:
            return {"success": False, "connected": False, "installed": False,
                    "error": "Google Chrome and Microsoft Edge were not found. Install Chrome or Edge to enable browser automation."}

        free_port = next((port for port in range(_BASE_PORT, _BASE_PORT + _PORT_LIMIT)
                          if port not in active_ports), None)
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

        deadline = time.monotonic() + 12
        while time.monotonic() < deadline:
            if _version(free_port):
                _ACTIVE = {"browser": label, "port": free_port, "launched_by_companion": True,
                           "profile": str(_PROFILE), "pid": _PROCESS.pid}
                _set_engine_endpoint(free_port)
                return {"success": True, "connected": True, **_ACTIVE}
            time.sleep(0.25)

        return {"success": False, "connected": False, "browser": label,
                "pid": _PROCESS.pid, "error": f"{label} started, but its local automation connection did not become ready."}


def browser_session_status():
    with _LOCK:
        if _ACTIVE and _version(_ACTIVE["port"]):
            _set_engine_endpoint(_ACTIVE["port"])
            return {"success": True, "connected": True, **_ACTIVE}
        return ensure_browser_session()

def open_in_user_chrome(url):
    """Open a URL in the user's last-used Chrome profile, preserving its sign-in."""
    installed = list(_candidates())
    selected = next((item for item in installed if item[1] == "Google Chrome"), None)
    if not selected:
        raise RuntimeError("Google Chrome is not installed.")
    executable, _label = selected

    user_data = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "Google" / "Chrome" / "User Data"
    profile = "Default"
    try:
        state = json.loads((user_data / "Local State").read_text(encoding="utf-8"))
        candidate = str((state.get("profile") or {}).get("last_used") or "Default")
        if candidate and Path(candidate).name == candidate and (user_data / candidate).is_dir():
            profile = candidate
    except (OSError, ValueError, TypeError):
        pass

    subprocess.Popen([executable, f"--profile-directory={profile}", str(url)], close_fds=True)
    return {"success": True, "url": str(url), "browser": "Google Chrome", "profile_directory": profile,
            "kind": "chrome_user_profile"}
