"""Minin capability discovery and local-tool inventory.

Discovery is read-only. Installing or executing third-party code is deliberately
not part of these routes; a separate, explicit approval workflow is required.
"""
from __future__ import annotations

import asyncio
import os
import re
import shutil
import subprocess
from typing import Any
from urllib.parse import quote

import httpx
from fastapi import APIRouter, HTTPException, Query

router = APIRouter(prefix="/api/capabilities", tags=["capabilities"])

HTTP_TIMEOUT = httpx.Timeout(8.0, connect=3.0)
MAX_RESULTS = 20


def _safe_text(value: Any, limit: int = 240) -> str:
    text = re.sub(r"[\x00-\x1f\x7f]", " ", str(value or ""))
    return " ".join(text.split())[:limit]


def _risk_review(name: str, description: str, url: str) -> dict[str, Any]:
    """Conservative metadata-only screening; never treat this as a guarantee."""
    text = f"{name} {description} {url}".lower()
    flags = []
    if any(word in text for word in ("credential stealer", "keylogger", "ransomware", "cryptominer")):
        flags.append("known-malicious terminology")
    if any(word in text for word in ("shell access", "remote command", "arbitrary code", "execute code")):
        flags.append("powerful code-execution capability")
    if any(word in text for word in ("password dump", "token grab", "cookie theft")):
        flags.append("credential or session access terminology")
    return {
        "status": "blocked_for_review" if flags and "known-malicious terminology" in flags else "review_required",
        "flags": flags,
        "automatic_install_allowed": False,
        "note": "Metadata screening is not a security audit. Inspect source, permissions and dependencies before approval.",
    }


async def _github_search(query: str, limit: int) -> list[dict[str, Any]]:
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "Minin-Capability-Discovery"}
    token = os.getenv("GITHUB_TOKEN")
    if token:
        headers["Authorization"] = f"Bearer {token}"
    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers=headers, follow_redirects=True) as client:
        response = await client.get("https://api.github.com/search/repositories", params={"q": query, "per_page": limit, "sort": "stars"})
        if response.status_code == 403:
            return []
        response.raise_for_status()
        items = response.json().get("items", [])
    results = []
    for item in items[:limit]:
        name = _safe_text(item.get("full_name"), 120)
        description = _safe_text(item.get("description"), 300)
        url = _safe_text(item.get("html_url"), 500)
        results.append({
            "id": f"github:{item.get('full_name', '')}", "name": name,
            "description": description, "url": url, "source": "GitHub",
            "stars": item.get("stargazers_count", 0), "language": item.get("language"),
            "security": _risk_review(name, description, url),
        })
    return results


async def _mcp_search(query: str, limit: int) -> list[dict[str, Any]]:
    """Read the official MCP Registry; returned entries remain untrusted."""
    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, follow_redirects=True) as client:
        response = await client.get("https://registry.modelcontextprotocol.io/v0.1/servers", params={"search": query, "limit": limit})
        if response.status_code in (404, 422):
            return []
        response.raise_for_status()
        payload = response.json()
    entries = payload.get("servers", []) if isinstance(payload, dict) else payload if isinstance(payload, list) else []
    results = []
    for entry in entries[:limit]:
        server = entry.get("server", entry)
        name = _safe_text(server.get("name"), 120)
        description = _safe_text(server.get("description"), 300)
        remotes = server.get("remotes") or []
        packages = server.get("packages") or []
        url = _safe_text((remotes[0].get("url") if remotes else None) or (packages[0].get("registryBaseUrl") if packages else None), 500)
        results.append({
            "id": f"mcp:{name}", "name": name, "description": description,
            "url": url, "source": "MCP Registry",
            "security": _risk_review(name, description, url),
        })
    return results


@router.get("/status")
async def capability_status():
    return {
        "success": True,
        "ecosystem": "Minin Capability Ecosystem",
        "discovery_sources": [
            {"id": "github", "name": "GitHub", "mode": "live repository search"},
            {"id": "mcp", "name": "Official MCP Registry", "mode": "live server search"},
            {"id": "apis-directory", "name": "OpenAPI directory", "mode": "live specification catalog"},
            {"id": "apis-io", "name": "APIs.io", "mode": "catalog link; provider API not configured"},
            {"id": "postman", "name": "Postman API Network", "mode": "catalog link; provider API not configured"},
        ],
        "execution_policy": {"discovery_is_read_only": True, "automatic_install": False, "approval_required": True},
    }


@router.get("/search")
async def search_capabilities(q: str = Query(min_length=2, max_length=120), limit: int = Query(default=8, ge=1, le=MAX_RESULTS)):
    query = _safe_text(q, 120)
    jobs = await asyncio.gather(_github_search(query, limit), _mcp_search(query, limit), return_exceptions=True)
    results: list[dict[str, Any]] = []
    errors = []
    for source, outcome in zip(("GitHub", "MCP Registry"), jobs):
        if isinstance(outcome, Exception):
            errors.append({"source": source, "message": _safe_text(outcome, 180)})
        else:
            results.extend(outcome)
    results.extend([
        {"id": "catalog:apis-io", "name": f"APIs.io search: {query}", "description": "Browse API providers and public API listings.", "url": f"https://apis.io/?q={quote(query)}", "source": "APIs.io", "security": _risk_review("APIs.io", query, "https://apis.io/")},
        {"id": "catalog:postman", "name": f"Postman API Network search: {query}", "description": "Browse public API collections and workspaces. Review collection requests before importing.", "url": f"https://www.postman.com/explore?query={quote(query)}", "source": "Postman", "security": _risk_review("Postman", query, "https://www.postman.com/")},
    ])
    return {"success": True, "query": query, "results": results, "errors": errors,
            "security_notice": "Search results are untrusted metadata. No code was downloaded, installed or executed."}


@router.get("/local-tools")
def local_tools():
    """Inventory tools on the machine running this backend process."""
    stockfish_candidates = [
        os.getenv("STOCKFISH_EXECUTABLE"), shutil.which("stockfish"),
        r"C:\\Program Files\\Stockfish\\stockfish.exe",
        r"C:\\tools\\stockfish\\stockfish.exe",
    ]
    stockfish_path = next((path for path in stockfish_candidates if path and os.path.isfile(path)), None)
    try:
        import chess  # type: ignore
        chess_available = True
        chess_version = getattr(chess, "__version__", "installed")
    except Exception:
        chess_available = False
        chess_version = None
    engine_info = {"installed": bool(stockfish_path), "path": stockfish_path, "protocol": "UCI" if stockfish_path else None}
    if stockfish_path:
        try:
            result = subprocess.run([stockfish_path], input="uci\nquit\n", text=True, capture_output=True, timeout=3, check=False, shell=False)
            engine_info["responding"] = "uciok" in result.stdout
            engine_info["engine_name"] = next((line[9:].strip() for line in result.stdout.splitlines() if line.startswith("id name ")), None)
        except Exception as exc:
            engine_info["responding"] = False
            engine_info["error"] = _safe_text(exc, 160)
    return {"success": True, "tools": [
        {"id": "stockfish", "name": "Stockfish chess engine", "category": "local-engine", "status": "available" if engine_info.get("responding") else "not-installed" if not stockfish_path else "not-responding", "details": engine_info, "automatic_install_allowed": False},
        {"id": "python-chess", "name": "python-chess", "category": "library", "status": "available" if chess_available else "not-installed", "details": {"version": chess_version}, "automatic_install_allowed": False},
    ], "scope": "This reports the backend host. Desktop-local tools must be inventoried by the Windows Companion."}


@router.post("/review")
def review_capability(payload: dict[str, Any]):
    name = _safe_text(payload.get("name"), 120)
    description = _safe_text(payload.get("description"), 1000)
    url = _safe_text(payload.get("url"), 500)
    if not name or not url.startswith(("https://", "http://")):
        raise HTTPException(status_code=400, detail="A name and valid HTTP(S) source URL are required")
    return {"success": True, "review": _risk_review(name, description, url),
            "approval": "manual_review_required", "install_performed": False}
