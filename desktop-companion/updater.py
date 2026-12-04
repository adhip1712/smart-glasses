"""Secure, opt-in update checks and installer handoff for the Windows Companion."""
from __future__ import annotations

import hashlib
import json
import re
import subprocess
import tempfile
import threading
import urllib.error
import urllib.request
from pathlib import Path

CURRENT_VERSION = "3.9.1"
REPOSITORY = "adhip1712/smart-glasses"
RELEASE_PREFIX = "companion-v"
INSTALLER_NAME = "VisionaryNexusCompanion-Setup.exe"
CHECKSUM_NAME = INSTALLER_NAME + ".sha256"
APPDATA = Path(__import__("os").environ.get("LOCALAPPDATA", str(Path.home()))) / "VisionaryNexus"
UPDATE_DIR = APPDATA / "updates"
_UPDATE_LOCK = threading.Lock()


def _version_tuple(value: str) -> tuple[int, ...]:
    match = re.fullmatch(r"v?(\d+(?:\.\d+){1,3})", str(value).strip(), re.I)
    if not match:
        raise ValueError("Invalid companion release version.")
    return tuple(int(part) for part in match.group(1).split("."))


def _json_request(url: str):
    request = urllib.request.Request(
        url,
        headers={"Accept": "application/vnd.github+json", "User-Agent": "Visionary-Nexus-Companion"},
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        return json.loads(response.read().decode("utf-8"))


def _latest_release():
    releases = _json_request(f"https://api.github.com/repos/{REPOSITORY}/releases?per_page=100")
    if not isinstance(releases, list):
        raise RuntimeError("GitHub returned an unexpected release list.")
    candidates = []
    for release in releases:
        if release.get("draft") or release.get("prerelease"):
            continue
        tag = str(release.get("tag_name") or "")
        if not tag.startswith(RELEASE_PREFIX):
            continue
        version = tag[len(RELEASE_PREFIX):]
        try:
            parsed = _version_tuple(version)
        except ValueError:
            continue
        assets = {str(asset.get("name")): asset for asset in release.get("assets", [])}
        installer = assets.get(INSTALLER_NAME)
        checksum = assets.get(CHECKSUM_NAME)
        if installer and checksum:
            candidates.append((parsed, release, installer, checksum))
    return max(candidates, key=lambda item: item[0]) if candidates else None


def check_for_update():
    try:
        latest = _latest_release()
        if latest is None:
            return {
                "success": True, "current_version": CURRENT_VERSION,
                "update_available": False, "release_published": False,
                "message": "No Windows Companion update has been published yet.",
            }
        version, release, installer, checksum = latest
        current = _version_tuple(CURRENT_VERSION)
        return {
            "success": True, "current_version": CURRENT_VERSION,
            "latest_version": ".".join(map(str, version)),
            "update_available": version > current, "release_published": True,
            "release_url": release.get("html_url"),
            "message": ("A new Windows Companion update is available."
                        if version > current else "Windows Companion is up to date."),
        }
    except (OSError, ValueError, urllib.error.URLError, json.JSONDecodeError, RuntimeError) as exc:
        return {
            "success": False, "current_version": CURRENT_VERSION,
            "update_available": False, "error": f"Update check failed: {type(exc).__name__}",
        }


def _download_verified(asset_url: str, checksum_url: str) -> Path:
    UPDATE_DIR.mkdir(parents=True, exist_ok=True)
    request_headers = {"User-Agent": "Visionary-Nexus-Companion"}
    def fetch(url: str, limit: int):
        request = urllib.request.Request(url, headers=request_headers)
        with urllib.request.urlopen(request, timeout=60) as response:
            data = response.read(limit + 1)
        if len(data) > limit:
            raise RuntimeError("Update asset exceeds the allowed download size.")
        return data

    checksum_text = fetch(checksum_url, 4096).decode("utf-8", errors="strict").strip()
    match = re.search(r"\b([a-fA-F0-9]{64})\b", checksum_text)
    if not match:
        raise RuntimeError("The update checksum file is invalid.")
    expected = match.group(1).lower()
    payload = fetch(asset_url, 300 * 1024 * 1024)
    actual = hashlib.sha256(payload).hexdigest()
    if actual != expected:
        raise RuntimeError("The downloaded installer failed SHA-256 verification.")
    target = UPDATE_DIR / INSTALLER_NAME
    temporary = target.with_suffix(".download")
    temporary.write_bytes(payload)
    temporary.replace(target)
    return target


def install_latest_update():
    if not _UPDATE_LOCK.acquire(blocking=False):
        return {"success": False, "error": "An update is already being prepared."}
    try:
        latest = _latest_release()
        if latest is None:
            return {"success": False, "error": "No Windows Companion update has been published yet."}
        version, release, installer, checksum = latest
        if version <= _version_tuple(CURRENT_VERSION):
            return {"success": False, "error": "Windows Companion is already up to date."}
        path = _download_verified(installer["browser_download_url"], checksum["browser_download_url"])
        subprocess.Popen(
            [str(path), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"],
            close_fds=True,
            creationflags=getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0),
        )
        return {"success": True, "install_started": True,
                "version": ".".join(map(str, version)), "message": "Verified update downloaded. Installer is starting."}
    except (OSError, ValueError, urllib.error.URLError, json.JSONDecodeError, RuntimeError) as exc:
        return {"success": False, "error": f"Could not install update: {type(exc).__name__}"}
    finally:
        _UPDATE_LOCK.release()
