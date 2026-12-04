"""Spotify desktop workflow using semantic Windows UI Automation."""
from __future__ import annotations
import ctypes
import os
import time
from pathlib import Path

from pywinauto import Desktop
from pywinauto.keyboard import send_keys

_STOP = {"my", "the", "a", "an", "playlist", "playlists", "music", "song", "songs", "play", "listen", "to", "on", "spotify"}

def _spotify_window(timeout: float = 18):
    import ctypes.wintypes
    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32
    user32.GetWindowThreadProcessId.argtypes = [ctypes.wintypes.HWND, ctypes.POINTER(ctypes.wintypes.DWORD)]
    user32.GetWindowThreadProcessId.restype = ctypes.wintypes.DWORD
    kernel32.OpenProcess.argtypes = [ctypes.wintypes.DWORD, ctypes.wintypes.BOOL, ctypes.wintypes.DWORD]
    kernel32.OpenProcess.restype = ctypes.wintypes.HANDLE
    kernel32.QueryFullProcessImageNameW.argtypes = [ctypes.wintypes.HANDLE, ctypes.wintypes.DWORD, ctypes.wintypes.LPWSTR, ctypes.POINTER(ctypes.wintypes.DWORD)]
    kernel32.QueryFullProcessImageNameW.restype = ctypes.wintypes.BOOL
    kernel32.CloseHandle.argtypes = [ctypes.wintypes.HANDLE]
    found = []
    EnumWindows = user32.EnumWindows
    EnumWindowsProc = ctypes.WINFUNCTYPE(ctypes.wintypes.BOOL, ctypes.wintypes.HWND, ctypes.wintypes.LPARAM)
    EnumWindows.argtypes = [EnumWindowsProc, ctypes.wintypes.LPARAM]
    EnumWindows.restype = ctypes.wintypes.BOOL
    def callback(hwnd, _):
        if not user32.IsWindowVisible(hwnd):
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if not length:
            return True
        title = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, title, length + 1)
        # Spotify changes its native window title to the current track while playing.
        # Identify the owner process by its executable path, not by the window caption.
        pid = ctypes.c_ulong()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        process = kernel32.OpenProcess(0x1000, False, pid.value)
        if not process:
            return True
        try:
            size = ctypes.c_ulong(32768)
            image = ctypes.create_unicode_buffer(32768)
            if kernel32.QueryFullProcessImageNameW(process, 0, image, ctypes.byref(size)):
                if Path(image.value).name.casefold() == "spotify.exe":
                    rect = ctypes.wintypes.RECT()
                    user32.GetWindowRect(hwnd, ctypes.byref(rect))
                    area = max(0, rect.right - rect.left) * max(0, rect.bottom - rect.top)
                    found.append((area, int(hwnd), title.value, int(pid.value)))
        finally:
            kernel32.CloseHandle(process)
        return True
    import ctypes.wintypes
    deadline = time.time() + timeout
    while time.time() < deadline:
        found.clear()
        EnumWindows(EnumWindowsProc(callback), 0)
        if found:
            _, hwnd, title, pid = max(found)
            return Desktop(backend="uia").window(handle=hwnd), title, pid
        time.sleep(0.4)
    raise RuntimeError("Spotify's main window did not become available.")

def _visible(w, control_type=None):
    try:
        controls = w.descendants(control_type=control_type) if control_type else w.descendants()
    except Exception:
        return []
    result = []
    for control in controls:
        try:
            if control.is_visible() and control.is_enabled():
                result.append(control)
        except Exception:
            pass
    return result

def _norm(value: str) -> str:
    import re
    return re.sub(r"[^a-z0-9]+", " ", value.casefold()).strip()

def _tokens(value: str):
    return {x for x in _norm(value).split() if x and x not in _STOP}

def _type_literal(value: str):
    # Escape pywinauto's key-sequence metacharacters so search text is literal.
    for char in ("{", "}", "+", "^", "%", "~"):
        value = value.replace(char, "{" + char + "}")
    send_keys(value, with_spaces=True, pause=0.025)

def _control_value(control):
    try:
        value = control.iface_value.CurrentValue
        return str(value) if value is not None else None
    except Exception:
        try:
            value = control.get_value()
            return str(value) if value is not None else None
        except Exception:
            return None

def _search(w, query: str):
    # Spotify's current Windows app exposes the real search box as a ComboBox
    # named "What do you want to play?". Its Edit control is only the embedded
    # WebView address bar and must never receive the user's search text.
    controls = _visible(w, "ComboBox") + _visible(w, "Edit")
    search = next(
        (c for c in controls
         if "what do you want to play" in (c.element_info.name or "").casefold()
         or ((c.element_info.control_type == "Edit")
             and "search" in (c.element_info.name or "").casefold()
             and "address" not in (c.element_info.name or "").casefold())),
        None,
    )
    if search is None:
        raise RuntimeError("Spotify's actual search field was not found. The address bar was not used.")

    w.restore()
    w.set_focus()
    # Move to Spotify's Search view first. On the results page the search
    # ComboBox can remain visible but is not keyboard-focusable until this
    # navigation control is activated again.
    search_navigation = next(
        (b for b in _visible(w, "Button")
         if (b.element_info.name or "").strip().casefold() == "search"),
        None,
    )
    if search_navigation is not None:
        search_navigation.click_input()
        time.sleep(0.35)
    search.click_input()
    time.sleep(0.25)
    if not search.has_keyboard_focus():
        try:
            search.set_focus()
        except Exception:
            pass
        time.sleep(0.2)
    if not search.has_keyboard_focus():
        raise RuntimeError("Spotify's search field did not receive keyboard focus. No text was typed.")
    foreground = ctypes.windll.user32.GetForegroundWindow()
    root = ctypes.windll.user32.GetAncestor(foreground, 2) or foreground
    if int(root) != int(w.handle):
        raise RuntimeError("Spotify is not the foreground app. No search text was typed.")

    send_keys("^a")
    _type_literal(query)
    value_deadline = time.time() + 2.5
    typed_value = None
    while time.time() < value_deadline:
        typed_value = _control_value(search)
        if typed_value == query:
            break
        time.sleep(0.1)
    if typed_value != query:
        raise RuntimeError("Spotify's search field did not confirm the exact query. No search was submitted.")
    if not search.has_keyboard_focus():
        raise RuntimeError("Spotify's search field lost focus. No search was submitted.")
    send_keys("{ENTER}")

    query_tokens = _tokens(query)
    deadline = time.time() + 12
    while time.time() < deadline:
        labels = [
            (control.element_info.name or "").strip()
            for kind in ("Hyperlink", "Button")
            for control in _visible(w, kind)
        ]
        if any(query_tokens.intersection(_tokens(label)) for label in labels):
            return
        time.sleep(0.35)
    raise RuntimeError("Spotify received the query, but no matching search results became available.")

def _find_playlist_play_button(w, query: str):
    buttons = _visible(w, "Button")
    query_tokens = _tokens(query)
    if not query_tokens:
        query_tokens = _tokens("phonk")
    # Library playlist entries are exposed with the playlist name and account
    # owner suffix. Pair that entry with Spotify's dedicated "Play <name>" control.
    library_candidates = []
    for b in buttons:
        name = (b.element_info.name or "").strip()
        tokens = _tokens(name)
        if "playlist" not in _norm(name).split() or not query_tokens.intersection(tokens):
            continue
        if "�" not in name and "•" not in name and "·" not in name:
            continue
        title = name.split("�", 1)[0].split("•", 1)[0].split("·", 1)[0].strip()
        title_tokens = _tokens(title)
        score = len(query_tokens.intersection(title_tokens))
        if score:
            library_candidates.append((score, title, b))
    library_candidates.sort(key=lambda item: (item[0], len(item[1])), reverse=True)
    if len(library_candidates) > 1 and library_candidates[0][0] == library_candidates[1][0]:
        return None, " / ".join(item[1] for item in library_candidates if item[0] == library_candidates[0][0]), "ambiguous_library"
    for score, title, _ in library_candidates:
        short_title = _norm(title)
        short_title = _norm(short_title.replace(" playlist", ""))
        play_matches = [
            b for b in buttons
            if (b.element_info.name or "").strip().casefold().startswith("play ")
            and _norm((b.element_info.name or "").strip()[5:]) == short_title
        ]
        if play_matches:
            # Prefer the playlist page's main Play button over the sidebar hover control.
            return play_matches[-1], title, "your_library"
        # On Spotify search pages the saved playlist row may be exposed without
        # its hover Play button. Open the exact library row, then select Play.
        entry = next((b for b in buttons if (b.element_info.name or "").strip() == (title + " • GE phantom")), None)
        if entry is None:
            entry = next((b for b in buttons if _norm((b.element_info.name or "").split("•", 1)[0]) == _norm(title)), None)
        if entry is not None:
            return entry, title, "your_library_open"

    # If no saved playlist matches, use an unambiguous playlist result from
    # Spotify search. Never fall back to a random track.
    result_candidates = []
    hyperlinks = _visible(w, "Hyperlink")
    link_names = {_norm(c.element_info.name or "") for c in hyperlinks}
    for b in buttons:
        label = (b.element_info.name or "").strip()
        if not label.casefold().startswith("play "):
            continue
        title = label[5:].strip()
        title_norm = _norm(title)
        if title_norm not in link_names:
            continue
        tokens = _tokens(title)
        overlap = len(query_tokens.intersection(tokens))
        if overlap:
            result_candidates.append((overlap, title, b))
    result_candidates.sort(key=lambda item: (item[0], len(item[1])), reverse=True)
    if result_candidates:
        score, title, button = result_candidates[0]
        if len(result_candidates) == 1 or score > result_candidates[1][0]:
            return button, title, "search_result"
    return None, None, None

def _now_playing_label(w) -> str:
    # Spotify exposes this label as a Group in current Windows builds, not
    # always as Text. Fall back to the active track's document/window title.
    for kind in ("Group", "Text"):
        for control in _visible(w, kind):
            name = (control.element_info.name or "").strip()
            if name.casefold().startswith("now playing:"):
                return name
    for control in _visible(w, "Document"):
        name = (control.element_info.name or "").strip()
        if name and "spotify - web player" not in name.casefold():
            return name
    title = (w.window_text() or "").strip()
    if title and title.casefold() not in {"spotify", "spotify free"} and " - " in title:
        return title
    return ""

def _verify_playing(w, playlist_title: str, expected_track: str = "", timeout: float = 10):
    deadline = time.time() + timeout
    expected = _norm(expected_track)
    while time.time() < deadline:
        names = [(b.element_info.name or "").strip() for b in _visible(w, "Button")]
        paused = any(n.casefold() == "pause" for n in names)
        now_playing = _now_playing_label(w)
        actual = _norm(now_playing.replace("Now playing:", "", 1))
        if paused and now_playing and (not expected or expected in actual):
            return True, now_playing
        time.sleep(0.35)
    return False, _now_playing_label(w)


def _first_track_button(w, playlist_title: str, timeout: float = 8):
    wanted = _norm(playlist_title.replace(" playlist", ""))
    deadline = time.time() + timeout
    while time.time() < deadline:
        for grid in _visible(w, "DataGrid"):
            grid_name = _norm(grid.element_info.name or "")
            if wanted and wanted not in grid_name and grid_name not in wanted:
                continue
            try:
                buttons = grid.descendants(control_type="Button")
            except Exception:
                buttons = []
            for candidate in buttons:
                try:
                    name = (candidate.element_info.name or "").strip()
                    if candidate.is_visible() and candidate.is_enabled() and name.casefold().startswith("play "):
                        return candidate, name[5:].split(" by ", 1)[0].strip()
                except Exception:
                    continue
        time.sleep(0.25)
    return None, ""


def play_spotify_query(query: str):
    value = str(query or "").strip()
    if not value or len(value) > 250 or any(ord(ch) < 32 for ch in value):
        raise ValueError("Provide a Spotify search phrase of 1-250 characters.")
    w, title, pid = _spotify_window()
    _search(w, value)
    button, playlist, source = _find_playlist_play_button(w, value)
    if source == "ambiguous_library":
        return {
            "success": False, "app_launched": True, "searched": True,
            "playlist_found": True, "playback_started": False,
            "error": "I found multiple matching playlists in your library: " + playlist + ". Tell me the exact playlist name.",
            "query": value,
        }
    if button is None:
        return {
            "success": False, "app_launched": True, "searched": True,
            "playlist_found": False, "playback_started": False,
            "error": "Spotify search completed, but no matching saved playlist or unambiguous playlist result was found.",
            "query": value, "window_title": title, "process_id": pid,
        }

    w.restore()
    w.set_focus()
    button.invoke()
    time.sleep(1.0)

    # If shuffle is enabled, turn it off before choosing the playlist's first row.
    shuffle = next(
        (b for b in _visible(w, "Button")
         if (b.element_info.name or "").strip().casefold().startswith("disable shuffle")),
        None,
    )
    if shuffle is not None:
        shuffle.invoke()
        time.sleep(0.4)

    first_track, first_track_name = _first_track_button(w, playlist)
    if first_track is None:
        return {
            "success": False, "app_launched": True, "searched": True,
            "playlist_found": True, "playlist": playlist, "playlist_source": source,
            "playback_started": False, "verified": False,
            "error": "I opened the playlist, but Spotify did not expose its first track. I did not claim playback started from the beginning.",
            "query": value,
        }

    # Use the first track row's own Play control, not the playlist resume button.
    w.set_focus()
    first_track.invoke()
    started, now_playing = _verify_playing(w, playlist, first_track_name, timeout=12)
    if not started:
        return {
            "success": False, "app_launched": True, "searched": True,
            "playlist_found": True, "playlist": playlist, "playlist_source": source,
            "first_track": first_track_name, "playback_started": False, "verified": False,
            "error": "Spotify did not confirm that the playlist's first track is playing. No success message was sent.",
            "query": value,
        }
    return {
        "success": True, "app_launched": True, "searched": True,
        "playlist_found": True, "playlist": playlist, "playlist_source": source,
        "first_track": first_track_name, "started_from_beginning": True,
        "playback_started": True, "verified": True, "now_playing": now_playing,
        "query": value, "window_title": title, "process_id": pid,
    }

def control_spotify(action: str, timeout: float = 8):
    action = str(action or "").casefold()
    if action not in {"play_pause", "pause", "resume", "next", "previous", "stop"}:
        raise ValueError("Unsupported Spotify control.")
    w, title, pid = _spotify_window()
    def transport():
        return {((b.element_info.name or "").strip().casefold()): b for b in _visible(w, "Button")}
    before = _now_playing_label(w)
    buttons = transport()
    target = None
    if action in {"pause", "stop"}:
        target = buttons.get("pause")
        if target is None:
            return {"success": True, "verified": True, "action": action, "playback_state": "paused", "now_playing": before}
    elif action == "resume":
        target = buttons.get("play")
        if target is None:
            return {"success": True, "verified": True, "action": action, "playback_state": "playing", "now_playing": before}
    elif action == "play_pause":
        target = buttons.get("pause") or buttons.get("play")
    elif action == "next":
        target = buttons.get("next")
    elif action == "previous":
        target = buttons.get("previous")
    if target is None:
        raise RuntimeError("Spotify did not expose the requested accessible playback control.")
    w.set_focus()
    time.sleep(0.15)
    target.invoke()
    deadline = time.time() + timeout
    while time.time() < deadline:
        current_buttons = transport()
        current = _now_playing_label(w)
        if action in {"pause", "stop"} and "play" in current_buttons and "pause" not in current_buttons:
            return {"success": True, "verified": True, "action": action, "playback_state": "paused", "now_playing": current or before}
        if action == "resume" and "pause" in current_buttons:
            return {"success": True, "verified": True, "action": action, "playback_state": "playing", "now_playing": current or before}
        if action == "play_pause" and (("pause" in current_buttons) != ("pause" in buttons)):
            state = "playing" if "pause" in current_buttons else "paused"
            return {"success": True, "verified": True, "action": action, "playback_state": state, "now_playing": current or before}
        if action in {"next", "previous"} and current and current != before:
            return {"success": True, "verified": True, "action": action, "playback_state": "playing" if "pause" in current_buttons else "paused", "now_playing": current}
        time.sleep(0.25)
    return {"success": False, "verified": False, "action": action, "error": "Spotify accepted the control, but its resulting playback state could not be verified.", "now_playing": before}


def search_spotify_query(query: str):
    value = str(query or "").strip()
    if not value or len(value) > 250 or any(ord(ch) < 32 for ch in value):
        raise ValueError("Provide a Spotify search phrase of 1–250 characters.")
    try:
        w, title, pid = _spotify_window(timeout=4)
    except RuntimeError:
        try:
            os.startfile(r"shell:AppsFolder\SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify")
        except OSError as exc:
            raise RuntimeError("Spotify could not be launched. " + type(exc).__name__)
        w, title, pid = _spotify_window(timeout=22)
    _search(w, value)
    return {
        "success": True, "verified": True, "app_launched": True, "searched": True,
        "playlist_found": False, "playback_started": False, "query": value,
        "window_title": title, "process_id": pid,
        "message": "The query was entered into Spotify's search field and the search was submitted.",
    }
