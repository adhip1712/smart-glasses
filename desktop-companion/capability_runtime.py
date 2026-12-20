"""Minin local capability runtime.

Only declarative, read-only HTTPS adapters are executable here. Third-party
source code and package install scripts are never imported or executed.
"""
from __future__ import annotations

import ipaddress
import json
import os
import shutil
import socket
import tempfile
import threading
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

APP_ROOT = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "Minin" / "capabilities"
ADAPTERS_FILE = APP_ROOT / "adapters.json"
REVIEW_FILE = APP_ROOT / "review-queue.json"
MONITOR_SETTINGS_FILE = APP_ROOT / "monitor-settings.json"
_MONITOR_STOP = threading.Event()
_MONITOR_THREAD = None
MONITOR_INTERVAL_SECONDS = 6 * 60 * 60
MAX_RESPONSE_BYTES = 1_000_000
ALLOWED_LOCAL_TOOLS = {
    "ffmpeg": "FFmpeg media processing",
    "tesseract": "Tesseract OCR",
    "stockfish": "Stockfish chess analysis",
    "rg": "ripgrep local search",
    "pandoc": "Pandoc document conversion",
    "yt-dlp": "yt-dlp media metadata tool (permitted uses only)",
}

class CapabilityRuntimeError(ValueError):
    pass


def _read_json(path: Path, fallback: Any):
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
        return value
    except (OSError, ValueError):
        return fallback


def _atomic_json(path: Path, value: Any) -> None:
    APP_ROOT.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix=".minin-cap-", suffix=".tmp", dir=str(APP_ROOT))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            json.dump(value, stream, ensure_ascii=False, indent=2)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp_name, path)
    finally:
        try:
            os.unlink(temp_name)
        except FileNotFoundError:
            pass


def _public_https_host(url: str) -> tuple[str, str]:
    parsed = urllib.parse.urlsplit(str(url or "").strip())
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        raise CapabilityRuntimeError("Adapters must use HTTPS URLs without embedded credentials.")
    if parsed.port not in (None, 443):
        raise CapabilityRuntimeError("Only standard HTTPS port 443 is allowed.")
    host = parsed.hostname.rstrip(".").casefold()
    if not host or host in {"localhost", "localhost.localdomain"}:
        raise CapabilityRuntimeError("Localhost is not allowed as an adapter host.")
    try:
        records = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise CapabilityRuntimeError("The adapter host could not be resolved.") from exc
    addresses = {record[4][0] for record in records}
    if not addresses:
        raise CapabilityRuntimeError("The adapter host has no address records.")
    for address in addresses:
        ip = ipaddress.ip_address(address)
        if not ip.is_global:
            raise CapabilityRuntimeError("Private, local and reserved network addresses are blocked.")
    return host, parsed.path or "/"


def validate_adapter(payload: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise CapabilityRuntimeError("Adapter definition must be an object.")
    name = str(payload.get("name") or "").strip()
    adapter_id = str(payload.get("id") or "").strip()
    if not name or len(name) > 100 or not adapter_id or len(adapter_id) > 80:
        raise CapabilityRuntimeError("Adapter id and name are required.")
    method = str(payload.get("method") or "GET").upper()
    if method != "GET":
        raise CapabilityRuntimeError("Only read-only GET adapters are enabled in this runtime.")
    base_url = str(payload.get("base_url") or "").strip()
    host, _ = _public_https_host(base_url)
    parsed_base = urllib.parse.urlsplit(base_url)
    if parsed_base.query or parsed_base.fragment:
        raise CapabilityRuntimeError("Base URL cannot contain a query or fragment.")
    allowed_hosts = payload.get("allowed_hosts")
    if not isinstance(allowed_hosts, list) or host not in {str(x).casefold() for x in allowed_hosts}:
        raise CapabilityRuntimeError("The exact HTTPS host must be explicitly listed in allowed_hosts.")
    path = str(payload.get("path") or "/")
    if not path.startswith("/") or path.startswith("//") or ".." in path.split("/") or len(path) > 500:
        raise CapabilityRuntimeError("Adapter path must be a relative path on its configured host.")
    params = payload.get("params") or {}
    if not isinstance(params, dict) or len(params) > 20:
        raise CapabilityRuntimeError("Adapter params must be an object with at most 20 entries.")
    safe_params = {}
    for key, value in params.items():
        key = str(key)
        if not key or len(key) > 80 or isinstance(value, (dict, list)):
            raise CapabilityRuntimeError("Adapter query parameters must be short scalar values.")
        safe_params[key] = str(value)[:500]
    response_format = str(payload.get("response_format") or "json").lower()
    if response_format not in {"json", "text"}:
        raise CapabilityRuntimeError("response_format must be json or text.")
    return {
        "id": adapter_id,
        "name": name,
        "method": "GET",
        "base_url": base_url.rstrip("/"),
        "allowed_hosts": [host],
        "path": path,
        "params": safe_params,
        "response_format": response_format,
        "max_response_bytes": MAX_RESPONSE_BYTES,
        "timeout_seconds": 8,
    }


def runtime_health() -> dict[str, Any]:
    APP_ROOT.mkdir(parents=True, exist_ok=True)
    tools = []
    for executable, description in ALLOWED_LOCAL_TOOLS.items():
        path = shutil.which(executable)
        tools.append({"id": executable, "description": description, "available": bool(path), "path": path or ""})
    adapters = _read_json(ADAPTERS_FILE, [])
    queue = _read_json(REVIEW_FILE, [])
    health = {"healthy": 0, "failed": 0, "unknown": 0}
    for adapter in adapters if isinstance(adapters, list) else []:
        state = adapter.get("last_health") or "unknown"
        health[state if state in health else "unknown"] += 1
    return {
        "success": True,
        "runtime": "minin-declarative-local-v1",
        "execution_policy": "No third-party code execution; HTTPS GET adapters only; private network targets blocked.",
        "local_tools": tools,
        "adapter_count": len(adapters) if isinstance(adapters, list) else 0,
        "adapter_health": health,
        "pending_review_count": len(queue) if isinstance(queue, list) else 0,
        "monitoring": auto_monitor_status(),
    }


def import_review_queue(items: list[dict[str, Any]]) -> dict[str, Any]:
    if not isinstance(items, list) or len(items) > 100:
        raise CapabilityRuntimeError("Review queue must contain at most 100 entries.")
    current = _read_json(REVIEW_FILE, [])
    by_id = {str(x.get("request_id")): x for x in current if isinstance(x, dict)}
    imported = 0
    for item in items:
        if not isinstance(item, dict):
            continue
        capability = item.get("capability") or {}
        if not isinstance(capability, dict):
            continue
        url = str(capability.get("url") or "")
        parsed = urllib.parse.urlsplit(url)
        if parsed.scheme != "https" or parsed.hostname not in {
            "github.com", "www.npmjs.com", "npmjs.com", "huggingface.co",
            "registry.modelcontextprotocol.io", "hub.docker.com", "gitlab.com",
            "www.nuget.org", "apis.io", "www.postman.com", "postman.com",
            "pypi.org", "open-vsx.org", "crates.io", "repo1.maven.org", "rubygems.org"
        }:
            continue
        request_id = str(item.get("request_id") or "")
        if not request_id:
            continue
        by_id[request_id] = {
            "request_id": request_id,
            "status": "queued_for_local_review",
            "title": str(capability.get("title") or "Unnamed capability")[:240],
            "source": str(capability.get("source") or "")[:40],
            "kind": str(capability.get("kind") or "")[:60],
            "url": url,
            "review_only": True,
        }
        imported += 1
    _atomic_json(REVIEW_FILE, list(by_id.values())[-100:])
    return {"success": True, "imported": imported, "pending": len(by_id), "executed": False}


def list_adapters() -> dict[str, Any]:
    adapters = _read_json(ADAPTERS_FILE, [])
    return {"success": True, "adapters": adapters if isinstance(adapters, list) else []}


def save_adapter(payload: dict[str, Any]) -> dict[str, Any]:
    adapter = validate_adapter(payload)
    adapters = _read_json(ADAPTERS_FILE, [])
    if not isinstance(adapters, list):
        adapters = []
    existing = next((i for i, item in enumerate(adapters) if item.get("id") == adapter["id"]), None)
    if existing is None:
        adapter["version"] = 1
        adapter["previous_definition"] = None
        adapters.append(adapter)
    else:
        previous = {key: value for key, value in adapters[existing].items()
                    if key not in {"version", "previous_definition", "last_health", "last_checked_at", "last_error"}}
        adapter["version"] = int(adapters[existing].get("version") or 1) + 1
        adapter["previous_definition"] = previous
        adapters[existing] = adapter
    _atomic_json(ADAPTERS_FILE, adapters[-100:])
    return {"success": True, "adapter": adapter, "saved": True}


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise CapabilityRuntimeError("Redirects are blocked. Configure the final API endpoint directly.")



def _record_adapter_health(adapter_id: str, status: str, error: str = "") -> None:
    adapters = _read_json(ADAPTERS_FILE, [])
    if not isinstance(adapters, list):
        return
    for item in adapters:
        if item.get("id") == adapter_id:
            from datetime import datetime, timezone
            item["last_health"] = status
            item["last_checked_at"] = datetime.now(timezone.utc).isoformat()
            item["last_error"] = error[:300]
            break
    _atomic_json(ADAPTERS_FILE, adapters)


def run_adapter(adapter_id: str, confirmed: bool) -> dict[str, Any]:
    if confirmed is not True:
        raise CapabilityRuntimeError("Confirm this read-only adapter request before running it.")
    adapters = _read_json(ADAPTERS_FILE, [])
    adapter = next((x for x in adapters if x.get("id") == adapter_id), None) if isinstance(adapters, list) else None
    if not adapter:
        raise CapabilityRuntimeError("Adapter not found.")
    adapter = validate_adapter(adapter)
    host, _ = _public_https_host(adapter["base_url"])
    if host not in adapter["allowed_hosts"]:
        raise CapabilityRuntimeError("Adapter host is not allow-listed.")
    url = adapter["base_url"] + adapter["path"]
    if adapter["params"]:
        url += ("&" if "?" in url else "?") + urllib.parse.urlencode(adapter["params"])
    request = urllib.request.Request(url, headers={"Accept": "application/json, text/plain", "User-Agent": "Minin-Local-Capability-Runtime/1.0"}, method="GET")
    opener = urllib.request.build_opener(_NoRedirect())
    try:
        with opener.open(request, timeout=8) as response:
            final = urllib.parse.urlsplit(response.geturl())
            if final.scheme != "https" or final.hostname != host:
                raise CapabilityRuntimeError("Response origin did not match the configured host.")
            raw = response.read(MAX_RESPONSE_BYTES + 1)
            if len(raw) > MAX_RESPONSE_BYTES:
                raise CapabilityRuntimeError("Response exceeded the 1 MB limit.")
            text = raw.decode("utf-8", errors="replace")
            if adapter["response_format"] == "json":
                try:
                    output = json.loads(text)
                except ValueError as exc:
                    raise CapabilityRuntimeError("The API did not return valid JSON.") from exc
            else:
                output = text[:20000]
            _record_adapter_health(adapter_id, "healthy")
            return {"success": True, "adapter_id": adapter_id, "status_code": response.status,
                    "result": output, "verified_origin": host}
    except urllib.error.HTTPError as exc:
        _record_adapter_health(adapter_id, "failed", "HTTP " + str(exc.code))
        return {"success": False, "adapter_id": adapter_id, "status_code": exc.code,
                "error": "The API returned an HTTP error."}
    except urllib.error.URLError as exc:
        raise CapabilityRuntimeError("The API request failed to connect.") from exc


def import_openapi(spec_url: str) -> dict[str, Any]:
    """Generate GET-only declarative adapters from a public OpenAPI JSON document."""
    host, _ = _public_https_host(spec_url)
    parsed_spec = urllib.parse.urlsplit(spec_url)
    request = urllib.request.Request(
        spec_url,
        headers={"Accept": "application/json", "User-Agent": "Minin-OpenAPI-Importer/1.0"},
        method="GET",
    )
    opener = urllib.request.build_opener(_NoRedirect())
    try:
        with opener.open(request, timeout=8) as response:
            final = urllib.parse.urlsplit(response.geturl())
            if final.scheme != "https" or final.hostname != host:
                raise CapabilityRuntimeError("OpenAPI document redirected outside its source host.")
            raw = response.read(MAX_RESPONSE_BYTES + 1)
            if len(raw) > MAX_RESPONSE_BYTES:
                raise CapabilityRuntimeError("OpenAPI document exceeded the 1 MB limit.")
            document = json.loads(raw.decode("utf-8"))
    except (urllib.error.URLError, urllib.error.HTTPError, UnicodeDecodeError, ValueError) as exc:
        raise CapabilityRuntimeError("Could not read a valid OpenAPI JSON document.") from exc
    if not isinstance(document, dict) or not isinstance(document.get("paths"), dict):
        raise CapabilityRuntimeError("The document does not contain an OpenAPI paths object.")
    global_security = document.get("security") or []
    servers = document.get("servers") or []
    server_url = servers[0].get("url") if servers and isinstance(servers[0], dict) else None
    if server_url:
        server = urllib.parse.urlsplit(server_url)
        if server.scheme != "https" or server.hostname != host or server.username or server.password:
            raise CapabilityRuntimeError("OpenAPI server must use HTTPS on the same host as the specification.")
        base_url = server_url.rstrip("/")
    else:
        base_url = urllib.parse.urlunsplit(("https", host, "", "", ""))
    generated = []
    skipped = 0
    for path, methods in list(document["paths"].items())[:100]:
        if not isinstance(methods, dict) or not isinstance(path, str) or "{" in path or "}" in path:
            skipped += 1
            continue
        operation = methods.get("get")
        if not isinstance(operation, dict) or operation.get("security", global_security):
            skipped += 1
            continue
        params = {}
        valid = True
        for parameter in operation.get("parameters") or []:
            if not isinstance(parameter, dict) or parameter.get("in") != "query":
                continue
            name = str(parameter.get("name") or "")
            schema = parameter.get("schema") or {}
            if parameter.get("required") and "default" not in schema:
                valid = False
                break
            if "default" in schema and name:
                params[name] = str(schema["default"])
        if not valid:
            skipped += 1
            continue
        operation_id = str(operation.get("operationId") or path.strip("/").replace("/", "-") or "root")
        safe_id = "".join(ch.lower() if ch.isalnum() else "-" for ch in operation_id).strip("-")[:70]
        if not safe_id:
            safe_id = "openapi-operation"
        adapter = {
            "id": "openapi-" + safe_id,
            "name": str(operation.get("summary") or operation_id)[:100],
            "method": "GET",
            "base_url": base_url,
            "allowed_hosts": [host],
            "path": path,
            "params": params,
            "response_format": "json",
        }
        try:
            generated.append(validate_adapter(adapter))
        except CapabilityRuntimeError:
            skipped += 1
    if not generated:
        raise CapabilityRuntimeError("No safe, public GET operations could be generated from this specification.")
    # Re-importing the same OpenAPI document creates a new local version and
    # preserves the previous definition for rollback.
    for adapter in generated:
        save_adapter(adapter)
    return {"success": True, "generated": len(generated), "skipped": skipped,
            "adapters": generated, "executed": False,
            "note": "GET-only adapter definitions generated. Each operation still requires an explicit test."}


def rollback_local_adapter(adapter_id: str) -> dict[str, Any]:
    adapters = _read_json(ADAPTERS_FILE, [])
    if not isinstance(adapters, list):
        adapters = []
    index = next((i for i, item in enumerate(adapters) if item.get("id") == adapter_id), None)
    if index is None:
        raise CapabilityRuntimeError("Adapter not found.")
    previous = adapters[index].get("previous_definition")
    if not isinstance(previous, dict):
        raise CapabilityRuntimeError("No previous local adapter version is available.")
    current = {key: value for key, value in adapters[index].items()
               if key not in {"version", "previous_definition", "last_health", "last_checked_at", "last_error"}}
    previous["version"] = int(adapters[index].get("version") or 1) + 1
    previous["previous_definition"] = current
    adapters[index] = previous
    _atomic_json(ADAPTERS_FILE, adapters)
    return {"success": True, "adapter": previous, "rolled_back": True}


def auto_monitor_status() -> dict[str, Any]:
    settings = _read_json(MONITOR_SETTINGS_FILE, {"enabled": False})
    return {"enabled": bool(settings.get("enabled")), "interval_hours": 6,
            "policy": "Opt-in read-only GET checks; each adapter uses its configured public HTTPS host."}


def set_auto_monitor(enabled: bool) -> dict[str, Any]:
    global _MONITOR_THREAD
    if not isinstance(enabled, bool):
        raise CapabilityRuntimeError("enabled must be a boolean.")
    _atomic_json(MONITOR_SETTINGS_FILE, {"enabled": enabled, "interval_hours": 6})
    if enabled:
        start_auto_monitor()
    else:
        _MONITOR_STOP.set()
        thread = _MONITOR_THREAD
        if thread and thread.is_alive() and thread is not threading.current_thread():
            thread.join(timeout=1)
        _MONITOR_THREAD = None
    return {"success": True, **auto_monitor_status()}


def _auto_monitor_loop() -> None:
    while not _MONITOR_STOP.wait(MONITOR_INTERVAL_SECONDS):
        adapters = _read_json(ADAPTERS_FILE, [])
        for adapter in adapters if isinstance(adapters, list) else []:
            if not _MONITOR_STOP.is_set() and isinstance(adapter, dict):
                try:
                    run_adapter(str(adapter.get("id") or ""), True)
                except Exception as exc:
                    _record_adapter_health(str(adapter.get("id") or ""), "failed", type(exc).__name__)


def start_auto_monitor() -> None:
    global _MONITOR_THREAD
    settings = _read_json(MONITOR_SETTINGS_FILE, {"enabled": False})
    if not settings.get("enabled"):
        return
    if _MONITOR_THREAD and _MONITOR_THREAD.is_alive():
        return
    _MONITOR_STOP.clear()
    _MONITOR_THREAD = threading.Thread(target=_auto_monitor_loop, name="MininCapabilityHealth", daemon=True)
    _MONITOR_THREAD.start()
