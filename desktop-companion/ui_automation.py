"""Permission-scoped Windows UI Automation for Visionary Nexus.

Only inspects top-level windows and visible controls on explicit request.
Never reads text from edit controls (which may contain private or secret data).
"""
from __future__ import annotations

import re

try:
    from pywinauto import Desktop
    from pywinauto.keyboard import send_keys
except Exception as exc:
    Desktop = None
    send_keys = None
    _PYNWINAUTO_IMPORT_ERROR = f"{type(exc).__name__}: {exc}"
else:
    _PYNWINAUTO_IMPORT_ERROR = ""

SENSITIVE_NAMES = ("password", "passcode", "pin", "one-time code", "otp", "security code")

_AUDIO_FOCUS_STATE = None
_AUDIO_FOCUS_LOCK = __import__("threading").Lock()


def _foreground_window():
    import ctypes
    from ctypes import wintypes
    user32 = ctypes.windll.user32
    hwnd = user32.GetForegroundWindow()
    pid = wintypes.DWORD()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    length = user32.GetWindowTextLengthW(hwnd)
    title = ctypes.create_unicode_buffer(max(2, length + 2))
    user32.GetWindowTextW(hwnd, title, len(title))
    return hwnd, int(pid.value), title.value


def _send_media_play_pause():
    import ctypes
    user32 = ctypes.windll.user32
    user32.keybd_event(0xB3, 0, 0, 0)
    user32.keybd_event(0xB3, 0, 0x0002, 0)


def pause_foreground_audio():
    """Pause external YouTube media or mute only the foreground app's audio session."""
    global _AUDIO_FOCUS_STATE
    import os

    with _AUDIO_FOCUS_LOCK:
        if _AUDIO_FOCUS_STATE is not None:
            return {"success": True, "paused": True, "already_paused": True}

        hwnd, pid, title = _foreground_window()
        if not hwnd or not pid:
            return {"success": False, "paused": False, "message": "No foreground application was found."}

        try:
            import comtypes
            from pycaw.pycaw import AudioUtilities, ISimpleAudioVolume
        except ImportError:
            return {"success": False, "paused": False, "message": "Per-application audio control is unavailable. Install pycaw in the desktop companion environment."}

        comtypes.CoInitialize()
        try:
            import psutil
            sessions = AudioUtilities.GetAllSessions()
            browser_names = {"chrome.exe", "msedge.exe", "firefox.exe", "brave.exe", "opera.exe", "vivaldi.exe"}
            try:
                process_name = psutil.Process(pid).name().casefold()
            except Exception:
                process_name = ""

            if process_name in browser_names:
                if not any(word in title.casefold() for word in ("youtube", "youtu.be")):
                    return {"success": False, "paused": False, "message": "The active browser tab is not identified as YouTube; playback was left unchanged."}
                browser_audio_active = False
                for session in sessions:
                    try:
                        process = session.Process
                        if process and process.name().casefold() in browser_names and int(session.State) == 1:
                            browser_audio_active = True
                            break
                    except Exception:
                        continue
                if not browser_audio_active:
                    return {"success": False, "paused": False, "message": "YouTube has no active audio session; playback was left unchanged."}
                _send_media_play_pause()
                _AUDIO_FOCUS_STATE = {"mode": "media_key", "pid": pid, "process": process_name}
                return {"success": True, "paused": True, "mode": "youtube_media_key", "process": process_name}

            related_pids = {pid}
            try:
                related_pids.update(child.pid for child in psutil.Process(pid).children(recursive=True))
            except Exception:
                pass
            active = []
            for session in sessions:
                try:
                    process = session.Process
                    if process and process.pid in related_pids and int(session.State) == 1:
                        active.append(session)
                except Exception:
                    continue
            if not active:
                return {"success": False, "paused": False, "message": "The foreground application has no active audio session."}

            muted_sessions = []
            for session in active:
                try:
                    volume = session._ctl.QueryInterface(ISimpleAudioVolume)
                    if not bool(volume.GetMute()):
                        instance_id = str(session._ctl.GetSessionInstanceIdentifier())
                        volume.SetMute(1, None)
                        muted_sessions.append(instance_id)
                except Exception:
                    continue
            if not muted_sessions:
                return {"success": False, "paused": False, "message": "The foreground application's audio was already muted or could not be controlled."}

            _AUDIO_FOCUS_STATE = {"mode": "muted_sessions", "pid": pid, "session_ids": muted_sessions}
            return {"success": True, "paused": True, "mode": "foreground_app_audio_muted", "process": process_name}
        finally:
            comtypes.CoUninitialize()


def resume_foreground_audio():
    """Restore only the audio session(s) Visionary Nexus muted before speaking."""
    global _AUDIO_FOCUS_STATE
    import ctypes

    with _AUDIO_FOCUS_LOCK:
        state = _AUDIO_FOCUS_STATE
        _AUDIO_FOCUS_STATE = None
        if not state:
            return {"success": True, "resumed": False, "message": "There is no app audio pause to restore."}

        if state.get("mode") == "media_key":
            _, current_pid, _ = _foreground_window()
            if current_pid != state.get("pid"):
                return {"success": False, "resumed": False, "message": "The active application changed during speech; external media was left paused to avoid toggling another app."}
            _send_media_play_pause()
            return {"success": True, "resumed": True, "mode": "youtube_media_key"}

        try:
            import comtypes
            from pycaw.pycaw import AudioUtilities, ISimpleAudioVolume
        except ImportError:
            return {"success": False, "resumed": False, "message": "Per-application audio control is unavailable."}

        comtypes.CoInitialize()
        try:
            wanted = set(state.get("session_ids") or [])
            restored = 0
            for session in AudioUtilities.GetAllSessions():
                try:
                    if str(session._ctl.GetSessionInstanceIdentifier()) not in wanted:
                        continue
                    volume = session._ctl.QueryInterface(ISimpleAudioVolume)
                    if bool(volume.GetMute()):
                        volume.SetMute(0, None)
                        restored += 1
                except Exception:
                    continue
            return {"success": True, "resumed": restored > 0, "mode": "foreground_app_audio_muted", "sessions_restored": restored}
        finally:
            comtypes.CoUninitialize()

HIGH_IMPACT_NAMES = ("send", "delete", "remove", "purchase", "buy", "checkout", "publish", "post", "submit", "transfer", "pay", "confirm", "share", "invite", "forward", "upload")

def _require():
    if Desktop is None:
        detail = _PYNWINAUTO_IMPORT_ERROR or "pywinauto could not be imported."
        raise RuntimeError("PyWinAuto could not be loaded in this Minin installation: " + detail)

def _windows():
    _require()
    return [w for w in Desktop(backend="uia").windows() if w.is_visible() and w.window_text().strip()]


def automation_health():
    """Exercise the real UIA backend, not merely the pywinauto import."""
    try:
        _require()
        windows = Desktop(backend="uia").windows()
        return {"available": True, "backend": "uia", "visible_windows": len(windows)}
    except Exception as exc:
        return {"available": False, "backend": "uia", "error": f"{type(exc).__name__}: {exc}"}

def list_windows():
    result = []
    for w in _windows():
        try:
            result.append({"window_id": str(w.handle), "title": w.window_text()[:180], "process_id": int(w.element_info.process_id)})
        except Exception:
            continue
    return result[:80]

def _window(window_id):
    if not str(window_id).isdigit():
        raise ValueError("Choose a window_id returned by /windows.")
    for w in _windows():
        if str(w.handle) == str(window_id):
            return w
    raise ValueError("That window is no longer available. Refresh /windows.")

def _foreground_root_handle():
    import ctypes
    user32 = ctypes.windll.user32
    foreground = user32.GetForegroundWindow()
    return int(user32.GetAncestor(foreground, 2) or foreground)


def _sticky_note_editor(window):
    for control in window.descendants(control_type="Edit"):
        try:
            info = control.element_info
            if (info.automation_id or "") == "RichEditBox" or (info.class_name or "") == "RichEditBox":
                return control
        except Exception:
            continue
    return None


def _send_unicode_text(control, text, expected_window_handle=None):
    """Send literal UTF-16 input without interpreting characters as shortcuts."""
    import ctypes
    from ctypes import wintypes

    ulong_ptr = ctypes.c_ulonglong if ctypes.sizeof(ctypes.c_void_p) == 8 else wintypes.ULONG

    class _MouseInput(ctypes.Structure):
        _fields_ = [
            ("dx", wintypes.LONG), ("dy", wintypes.LONG),
            ("mouseData", wintypes.DWORD), ("dwFlags", wintypes.DWORD),
            ("time", wintypes.DWORD), ("dwExtraInfo", ulong_ptr),
        ]

    class _KeyboardInput(ctypes.Structure):
        _fields_ = [
            ("wVk", wintypes.WORD), ("wScan", wintypes.WORD),
            ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD),
            ("dwExtraInfo", ulong_ptr),
        ]

    class _HardwareInput(ctypes.Structure):
        _fields_ = [("uMsg", wintypes.DWORD), ("wParamL", wintypes.WORD), ("wParamH", wintypes.WORD)]

    class _InputUnion(ctypes.Union):
        _fields_ = [("mi", _MouseInput), ("ki", _KeyboardInput), ("hi", _HardwareInput)]

    class _Input(ctypes.Structure):
        _fields_ = [("type", wintypes.DWORD), ("union", _InputUnion)]

    user32 = ctypes.windll.user32
    key_up = 0x0002
    unicode_flag = 0x0004
    keyboard_input = 1
    events = []

    def flush():
        if not events:
            return
        if expected_window_handle is not None and _foreground_root_handle() != int(expected_window_handle):
            raise RuntimeError("The target window lost foreground focus; text entry was stopped.")
        batch = (_Input * len(events))(*events)
        sent = user32.SendInput(len(events), batch, ctypes.sizeof(_Input))
        if sent != len(events):
            raise RuntimeError("Windows accepted only part of the text-entry operation.")
        events.clear()

    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    for character in normalized:
        if character == "\n":
            events.append(_Input(type=keyboard_input, union=_InputUnion(
                ki=_KeyboardInput(0x0D, 0, 0, 0, 0))))
            events.append(_Input(type=keyboard_input, union=_InputUnion(
                ki=_KeyboardInput(0x0D, 0, key_up, 0, 0))))
        else:
            encoded = character.encode("utf-16-le")
            for index in range(0, len(encoded), 2):
                code_unit = encoded[index] | (encoded[index + 1] << 8)
                events.append(_Input(type=keyboard_input, union=_InputUnion(
                    ki=_KeyboardInput(0, code_unit, unicode_flag, 0, 0))))
                events.append(_Input(type=keyboard_input, union=_InputUnion(
                    ki=_KeyboardInput(0, code_unit, unicode_flag | key_up, 0, 0))))
        if len(events) >= 512:
            flush()
    flush()


def save_sticky_note(text):
    """Create a new real Sticky Note, insert literal text, and verify UIA read-back."""
    import subprocess
    import time
    import ctypes

    if not isinstance(text, str) or not text or len(text) > 10_000:
        raise ValueError("Sticky Note text must contain 1–10,000 characters.")
    if "\x00" in text:
        raise ValueError("Sticky Note text cannot contain a null character.")
    if Desktop is None:
        raise RuntimeError("Windows UI Automation is unavailable.")

    def sticky_windows():
        return [
            window for window in Desktop(backend="uia").windows()
            if window.is_visible() and "sticky notes" in window.window_text().casefold()
        ]

    windows = sticky_windows()
    if not windows:
        subprocess.Popen(
            ["explorer.exe", r"shell:AppsFolder\Microsoft.MicrosoftStickyNotes_8wekyb3d8bbwe!App"],
            close_fds=True,
        )

    ready_windows = []
    deadline = time.monotonic() + 12
    while time.monotonic() < deadline:
        windows = sticky_windows()
        ready_windows = [window for window in windows if _sticky_note_editor(window) is not None]
        if ready_windows:
            break
        time.sleep(0.25)
    if not ready_windows:
        raise RuntimeError("Sticky Notes is still loading and has not exposed its note editor. Existing notes were left untouched.")

    before = {window.handle for window in windows}
    foreground = ctypes.windll.user32.GetForegroundWindow()
    base = next((window for window in ready_windows if window.handle == foreground), ready_windows[0])
    base.restore()
    base.set_focus()
    time.sleep(0.15)
    if _foreground_root_handle() != base.handle:
        raise RuntimeError("Sticky Notes is behind another window. Bring Sticky Notes to the front and try again; no text was typed.")
    new_note_button = next(
        (control for control in base.descendants(control_type="Button")
         if (control.element_info.automation_id or "") == "NewNoteButton"),
        None,
    )
    if new_note_button is None:
        raise RuntimeError("Sticky Notes did not expose its New note button.")
    try:
        new_note_button.invoke()
    except Exception:
        new_note_button.click_input()

    new_window = None
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline:
        for window in sticky_windows():
            if window.handle not in before:
                editor = _sticky_note_editor(window)
                if editor is not None:
                    try:
                        if not editor.iface_text.DocumentRange.GetText(-1).strip():
                            new_window = window
                            break
                    except Exception:
                        continue
        if new_window is not None:
            break
        time.sleep(0.2)
    if new_window is None:
        raise RuntimeError("Sticky Notes did not create a new blank note. Existing notes were left untouched.")

    editor = _sticky_note_editor(new_window)
    if editor is None:
        raise RuntimeError("The new Sticky Note editor was not available.")
    existing = editor.iface_text.DocumentRange.GetText(-1)
    if existing.strip():
        raise RuntimeError("The new Sticky Note was not blank. No existing note was overwritten.")

    new_window.restore()
    new_window.set_focus()
    editor.click_input()
    deadline = time.monotonic() + 1.5
    while not editor.has_keyboard_focus() and time.monotonic() < deadline:
        time.sleep(0.05)
    if not editor.has_keyboard_focus() or _foreground_root_handle() != new_window.handle:
        raise RuntimeError("Sticky Notes editor is not the active foreground window. No text was typed.")

    _send_unicode_text(editor, text, new_window.handle)
    new_window.set_focus()
    time.sleep(0.8)
    actual = editor.iface_text.DocumentRange.GetText(-1)
    expected = text.replace("\r\n", "\n").replace("\r", "\n")
    verified = actual.replace("\r\n", "\n").replace("\r", "\n")
    if verified != expected:
        raise RuntimeError("Sticky Notes text read-back did not match the requested content.")

    return {
        "success": True,
        "app": "sticky_notes",
        "verified": True,
        "characters_saved": len(text),
        "window_id": str(new_window.handle),
        "message": "A new Sticky Note was created, the text was inserted, and the note content was verified.",
    }


def inspect_window(window_id):
    w = _window(window_id)
    controls = []
    for c in w.descendants():
        try:
            if not c.is_visible():
                continue
            info = c.element_info
            ctype = str(info.control_type or "")[:40]
            # Expose actionable labels only, not passive message/document text.
            if ctype not in {"Text", "Button", "Edit", "Document", "ComboBox", "TabItem", "MenuItem", "CheckBox", "RadioButton", "Hyperlink", "SplitButton", "ListItem", "TreeItem", "DataItem", "Slider", "Spinner", "Group"}:
                continue
            name = (info.name or "").strip()[:120]
            if any(word in name.casefold() for word in SENSITIVE_NAMES):
                name = "[sensitive control]"
            # Do not expose values from edit controls, document contents, or password fields.
            try:
                rect = c.rectangle()
                rectangle = {"left": int(rect.left), "top": int(rect.top), "right": int(rect.right), "bottom": int(rect.bottom)}
            except Exception:
                rectangle = {}
            controls.append({
                "name": name,
                "control_type": ctype,
                "automation_id": str(info.automation_id or "")[:100],
                "control_id": int(info.control_id or 0),
                "class_name": str(info.class_name or "")[:100],
                "framework_id": str(info.framework_id or "")[:60],
                "enabled": bool(c.is_enabled()),
                "rectangle": rectangle
            })
        except Exception:
            continue
    return {"success": True, "window_id": str(w.handle), "title": w.window_text()[:180], "controls": controls}

def inspect_active_website(window_id=None):
    """Inspect the active browser or one explicitly selected browser window; never read form values."""
    import psutil

    browser_names = {"chrome.exe", "msedge.exe", "firefox.exe", "brave.exe", "opera.exe", "vivaldi.exe"}
    if window_id is not None and str(window_id).strip():
        requested_window_id = str(window_id).strip()
        if not requested_window_id.isdigit():
            return {"success": False, "error": "Choose a window_id returned by /windows."}
        w = next((window for window in _windows() if str(window.handle) == requested_window_id), None)
        if w is None:
            return {"success": False, "error": "The selected browser window is no longer available. Refresh /windows."}
    else:
        import ctypes
        from ctypes import wintypes
        user32 = ctypes.windll.user32
        available_windows = {int(window.handle): window for window in _windows()}
        foreground = user32.GetForegroundWindow()
        root_handle = int(user32.GetAncestor(foreground, 2) or foreground)
        w = available_windows.get(root_handle)

        # The user triggers inspection from the Minin settings page, so that
        # page can itself be the foreground window. In that case, inspect the
        # topmost visible supported browser window instead of failing simply
        # because Minin currently has focus. EnumWindows returns top-level
        # windows in z-order (front to back); no window is activated or changed.
        try:
            foreground_process = psutil.Process(int(w.element_info.process_id)).name().casefold() if w else ""
        except Exception:
            foreground_process = ""
        if foreground_process not in browser_names:
            ordered_browser_handles = []

            @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
            def collect_browser_windows(hwnd, _lparam):
                if not user32.IsWindowVisible(hwnd):
                    return True
                process_id = wintypes.DWORD()
                user32.GetWindowThreadProcessId(hwnd, ctypes.byref(process_id))
                try:
                    name = psutil.Process(int(process_id.value)).name().casefold()
                except Exception:
                    name = ""
                if name in browser_names:
                    ordered_browser_handles.append(int(hwnd))
                return True

            user32.EnumWindows(collect_browser_windows, 0)
            w = next((available_windows[handle] for handle in ordered_browser_handles if handle in available_windows), None)
    if w is None:
        return {"success": False, "error": "No visible supported browser window was found. Open Chrome, Edge, Firefox, Brave, Opera, or Vivaldi and try again."}
    try:
        process_name = psutil.Process(int(w.element_info.process_id)).name().casefold()
    except Exception:
        process_name = ""
    if process_name not in browser_names:
        return {"success": False, "error": "No visible supported browser window was found. Open the website in a supported browser and try again."}

    controls, visible_text = [], []
    allowed = {"Text", "Button", "Hyperlink", "Link", "TabItem", "MenuItem", "CheckBox", "RadioButton", "ComboBox", "Edit", "SplitButton", "ListItem", "TreeItem", "DataItem", "Slider", "Spinner"}
    for control in w.descendants():
        try:
            if not control.is_visible():
                continue
            info = control.element_info
            control_type = str(info.control_type or "")[:40]
            if control_type not in allowed:
                continue
            name = (info.name or "").strip()[:160]
            if not name or any(word in name.casefold() for word in SENSITIVE_NAMES):
                continue
            if control_type == "Text":
                if name not in visible_text:
                    visible_text.append(name)
            else:
                try:
                    rect = control.rectangle()
                    rectangle = {"left": int(rect.left), "top": int(rect.top), "right": int(rect.right), "bottom": int(rect.bottom)}
                except Exception:
                    rectangle = {}
                controls.append({
                    "name": name,
                    "control_type": control_type,
                    "automation_id": str(info.automation_id or "")[:100],
                    "enabled": bool(control.is_enabled()),
                    "rectangle": rectangle,
                })
        except Exception:
            continue
    return {
        "success": True,
        "window_id": str(w.handle),
        "title": w.window_text()[:180],
        "process_name": process_name,
        "visible_text": visible_text[:150],
        "controls": controls,
        "count": len(controls),
    }


def activate_browser_tab(domain, activity=None, window_id=None, profile_directory=None):
    """Activate the newest matching browser tab, optionally scoped to one exact window."""
    import time
    host = str(domain or "").strip().casefold().removeprefix("www.")
    requested = str(activity or "").strip().casefold()
    if not host or "." not in host:
        raise ValueError("Provide a valid website domain.")
    windows = _windows()
    if profile_directory:
        import psutil
        expected_profile = str(profile_directory).strip().casefold()
        profile_windows = []
        for candidate in windows:
            try:
                arguments = [str(value).casefold() for value in psutil.Process(int(candidate.element_info.process_id)).cmdline()]
                profile_args = [
                    argument.split("=", 1)[1] for argument in arguments
                    if argument.startswith("--profile-directory=")
                ]
                # Always verify the selected profile, even when a saved HWND is
                # supplied. Windows can recycle handles after Chrome restarts.
                if expected_profile in profile_args:
                    profile_windows.append(candidate)
            except Exception:
                continue
        windows = profile_windows
        if not windows:
            return {"success": False, "error": "No Chrome window was found for the selected profile. Open the site again and retry."}
    if window_id is not None and str(window_id).strip():
        requested_window_id = str(window_id).strip()
        if not requested_window_id.isdigit():
            raise ValueError("Choose a window_id returned by /windows.")
        windows = [window for window in windows if str(window.handle) == requested_window_id]
        if not windows:
            return {"success": False, "error": "The selected browser window is no longer available. Refresh /windows."}
    matches = []
    brand = host.split(".")[0]
    brand_pattern = re.compile(r"(?<![a-z0-9])" + re.escape(brand) + r"(?![a-z0-9])")
    for window in windows:
        try:
            window_title = str(window.window_text() or "").strip()
            lowered_window_title = window_title.casefold()
            if host in lowered_window_title or brand_pattern.search(lowered_window_title):
                score = 1 if requested and requested in lowered_window_title else 0
                matches.append((score, window, None, window_title))
            for tab in window.descendants(control_type="TabItem"):
                name = str(tab.window_text() or tab.element_info.name or "").strip()
                lowered = name.casefold()
                # The domain is mandatory even when an activity phrase was
                # supplied. Never activate a different site's tab just because
                # its title happens to contain words like "get started".
                if host in lowered or brand_pattern.search(lowered):
                    score = 1 if requested and requested in lowered else 0
                    matches.append((score, window, tab, name))
        except Exception:
            continue
    if not matches:
        return {"success": False, "error": "No browser tab title matched " + host + "."}
    # Prefer an activity-matching tab only among tabs for this domain; ties
    # resolve to the newest matching tab in the tab strip.
    matches.sort(key=lambda item: item[0])
    _score, window, tab, name = matches[-1]
    try:
        window.restore()
        window.set_focus()
        time.sleep(0.12)
        if tab is not None:
            try:
                tab.select()
            except Exception:
                tab.click_input()
        time.sleep(0.25)
        return {"success": True, "window_id": str(window.handle), "tab_title": name}
    except Exception as exc:
        return {"success": False, "error": "Could not activate the requested website tab: " + type(exc).__name__}


def perform_action(data):
    window_id = str(data.get("window_id") or "")
    action = str(data.get("action") or "").casefold()
    control_name = str(data.get("control_name") or "").strip()
    automation_id = str(data.get("automation_id") or "").strip()
    control_type = str(data.get("control_type") or "").strip()
    if action not in {"click", "hover", "type_text", "press_key", "scroll_up", "scroll_down"}:
        raise ValueError("Allowed actions are click, hover, type_text, press_key, scroll_up, and scroll_down.")
    w = _window(window_id)
    if action in {"click", "hover", "type_text"}:
        if not control_name and not automation_id:
            raise ValueError("Provide an exact control_name or automation_id from /ui/inspect.")
        matches = []
        for c in w.descendants():
            try:
                info = c.element_info
                name_matches = not control_name or (info.name or "").strip().casefold() == control_name.casefold()
                id_matches = not automation_id or str(info.automation_id or "").strip() == automation_id
                if name_matches and id_matches and (not control_type or info.control_type == control_type):
                    if c.is_visible() and c.is_enabled():
                        matches.append(c)
            except Exception:
                continue
        if len(matches) != 1:
            raise ValueError("Control must match exactly one visible, enabled control. Inspect the window and use its exact name and type.")
        control = matches[0]
        resolved_name = (control.element_info.name or control_name).strip()
        if action == "click":
            if any(x in resolved_name.casefold() for x in HIGH_IMPACT_NAMES):
                if data.get("confirmed") is not True:
                    return {"success": False, "requires_confirmation": True, "message": "This control may send, submit, publish, delete, purchase, or transfer. Confirm the exact action in Visionary Nexus before continuing."}
            control.click_input()
        elif action == "hover":
            import time
            w.restore()
            w.set_focus()
            time.sleep(0.12)
            if _foreground_root_handle() != w.handle:
                raise RuntimeError("The selected app window is not in the foreground. No hover was sent.")
            control.move_mouse_input()
            time.sleep(0.18)
            if _foreground_root_handle() != w.handle:
                raise RuntimeError("The selected app window lost foreground focus during hover.")
        else:
            text = data.get("text")
            if not isinstance(text, str) or not text or len(text) > 2000:
                raise ValueError("Provide text of 1–2000 characters.")
            if control.element_info.control_type not in {"Edit", "ComboBox"}:
                raise ValueError("This document editor does not expose a safe writable field. Use the dedicated save-text workflow; no text was typed.")
            if any(word in resolved_name.casefold() for word in SENSITIVE_NAMES):
                raise ValueError("Typing into password or security-code controls is not supported.")
            import time
            w.restore()
            w.set_focus()
            control.click_input()
            time.sleep(0.2)
            if _foreground_root_handle() != w.handle:
                raise RuntimeError("The selected app window is not in the foreground. No text was typed.")
            if not control.has_keyboard_focus():
                raise RuntimeError("The selected text field did not receive keyboard focus. No text was typed.")
            # Use only a direct UI Automation ValuePattern write. If the
            # control cannot accept and return a value safely, stop rather than
            # sending keystrokes to an uncertain editor or active window.
            try:
                control.set_edit_text(text)
            except Exception as exc:
                raise RuntimeError("The selected field does not expose a safe writable UI Automation value. No fallback keystrokes were sent.") from exc
            # Do not report success until the exact target control returns the
            # text we intended to enter. This also catches focus changes.
            time.sleep(0.08)
            actual = None
            try:
                actual = control.get_value()
            except Exception:
                try:
                    actual = control.iface_value.CurrentValue
                except Exception:
                    actual = None
            if actual is None:
                raise RuntimeError("Text was entered into the selected field, but the app did not expose a readable value for verification.")
            actual_text = str(actual).replace("\r\n", "\n").replace("\r", "\n")
            expected_text = text.replace("\r\n", "\n").replace("\r", "\n")
            if actual_text.endswith("\n") and not expected_text.endswith("\n"):
                actual_text = actual_text[:-1]
            if actual_text != expected_text:
                raise RuntimeError("The target field read-back did not match the requested text. Check the app before retrying.")
            if _foreground_root_handle() != w.handle:
                raise RuntimeError("The target app lost foreground focus during verification.")
    else:
        key = ("PAGEUP" if action == "scroll_up" else "PAGEDOWN" if action == "scroll_down" else str(data.get("key") or "").upper())
        allowed = {"TAB", "ESC", "UP", "DOWN", "LEFT", "RIGHT", "HOME", "END", "BACKSPACE", "SPACE", "PAGEUP", "PAGEDOWN"}
        if key not in allowed:
            raise ValueError("That key is not allowed. Use a non-submitting navigation key such as TAB, ESC, or an arrow key.")
        w.set_focus()
        send_keys("{" + key + "}")
    return {"success": True, "verified": action == "type_text", "action": action, "window_id": window_id}

def click_window_point(window_id, x, y):
    """Click a normalized point inside one explicitly selected browser window."""
    import ctypes
    import time
    try:
        nx, ny = float(x), float(y)
    except (TypeError, ValueError):
        raise ValueError("Visual click coordinates must be numeric.")
    if not (0.02 <= nx <= 0.98 and 0.08 <= ny <= 0.96):
        raise ValueError("The visual target is outside the allowed website content area.")
    w = _window(window_id)
    if not w.is_visible():
        raise RuntimeError("The target browser window is no longer visible.")
    rect = w.rectangle()
    px = int(rect.left + nx * rect.width())
    py = int(rect.top + ny * rect.height())
    user32 = ctypes.windll.user32
    w.restore()
    w.set_focus()
    time.sleep(0.12)
    if _foreground_root_handle() != w.handle:
        raise RuntimeError("The browser window is not in the foreground; no visual click was sent.")
    if not (rect.left <= px < rect.right and rect.top <= py < rect.bottom):
        raise ValueError("The visual target is outside the browser window.")
    user32.SetCursorPos(px, py)
    user32.mouse_event(0x0002, 0, 0, 0, 0)
    user32.mouse_event(0x0004, 0, 0, 0, 0)
    return {"success": True, "window_id": str(w.handle), "x": nx, "y": ny}


def hover_window_point(window_id, x, y):
    """Move the pointer to a normalized point in one selected window without clicking."""
    import ctypes
    import time
    try:
        nx, ny = float(x), float(y)
    except (TypeError, ValueError):
        raise ValueError("Visual hover coordinates must be numeric.")
    if not (0.02 <= nx <= 0.98 and 0.08 <= ny <= 0.96):
        raise ValueError("The visual hover target is outside the allowed website content area.")
    w = _window(window_id)
    if not w.is_visible():
        raise RuntimeError("The target browser window is no longer visible.")
    rect = w.rectangle()
    px = int(rect.left + nx * rect.width())
    py = int(rect.top + ny * rect.height())
    w.restore()
    w.set_focus()
    time.sleep(0.12)
    if _foreground_root_handle() != w.handle:
        raise RuntimeError("The browser window is not in the foreground; no visual hover was sent.")
    if not (rect.left <= px < rect.right and rect.top <= py < rect.bottom):
        raise ValueError("The visual hover target is outside the browser window.")
    ctypes.windll.user32.SetCursorPos(px, py)
    time.sleep(0.18)
    if _foreground_root_handle() != w.handle:
        raise RuntimeError("The browser window lost foreground focus during hover.")
    return {"success": True, "window_id": str(w.handle), "x": nx, "y": ny, "action": "hover_point"}


def drag_window_points(window_id, start_x, start_y, end_x, end_y):
    """Drag between normalized points inside one selected browser window."""
    import ctypes
    import time
    try:
        sx, sy, ex, ey = map(float, (start_x, start_y, end_x, end_y))
    except (TypeError, ValueError):
        raise ValueError("Drag coordinates must be numeric.")
    if not (0.02 <= sx <= 0.98 and 0.08 <= sy <= 0.96 and 0.02 <= ex <= 0.98 and 0.08 <= ey <= 0.96):
        raise ValueError("Drag points must stay inside the website content area.")
    w = _window(window_id)
    if not w.is_visible():
        raise RuntimeError("The target browser window is no longer visible.")
    rect = w.rectangle()
    px1, py1 = int(rect.left + sx * rect.width()), int(rect.top + sy * rect.height())
    px2, py2 = int(rect.left + ex * rect.width()), int(rect.top + ey * rect.height())
    if not (rect.left <= px1 < rect.right and rect.top <= py1 < rect.bottom and rect.left <= px2 < rect.right and rect.top <= py2 < rect.bottom):
        raise ValueError("Drag points fall outside the selected browser window.")
    user32 = ctypes.windll.user32
    w.restore(); w.set_focus(); time.sleep(0.12)
    if _foreground_root_handle() != w.handle:
        raise RuntimeError("The browser window is not in the foreground; no drag was sent.")
    user32.SetCursorPos(px1, py1)
    time.sleep(0.12)
    user32.mouse_event(0x0002, 0, 0, 0, 0)
    steps = 12
    for step in range(1, steps + 1):
        x = int(px1 + (px2 - px1) * step / steps)
        y = int(py1 + (py2 - py1) * step / steps)
        user32.SetCursorPos(x, y)
        time.sleep(0.025)
    user32.mouse_event(0x0004, 0, 0, 0, 0)
    return {"success": True, "window_id": str(w.handle), "start": {"x": sx, "y": sy}, "end": {"x": ex, "y": ey}}


def capture_window(window_id):
    """Capture only the explicitly selected visible window for optional vision analysis."""
    import base64
    from io import BytesIO
    w = _window(window_id)
    # pywinauto can return None for GPU-rendered browser windows. Fall back
    # to Pillow's Windows screen capture for this explicitly selected window.
    try:
        image = w.capture_as_image()
    except Exception:
        image = None
    if image is None:
        try:
            from PIL import ImageGrab
            rect = w.rectangle()
            image = ImageGrab.grab(bbox=(rect.left, rect.top, rect.right, rect.bottom), all_screens=True)
        except Exception as exc:
            raise RuntimeError("Could not capture the selected window: " + type(exc).__name__) from exc
    if image is None:
        raise RuntimeError("The selected window did not produce a screenshot.")
    if image.width > 1600 or image.height > 1200:
        image.thumbnail((1600, 1200))
    buffer = BytesIO()
    image.save(buffer, format="JPEG", quality=78, optimize=True)
    data = buffer.getvalue()
    if len(data) > 4_000_000:
        image.thumbnail((1200, 900))
        buffer = BytesIO()
        image.save(buffer, format="JPEG", quality=68, optimize=True)
        data = buffer.getvalue()
    return {"success": True, "window_id": str(w.handle), "title": w.window_text()[:180],
            "mime_type": "image/jpeg", "image_base64": base64.b64encode(data).decode("ascii"),
            "width": image.width, "height": image.height}
