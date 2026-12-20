"""Minin Universal Capability Hub.

Discovery is metadata-only: remote projects are never downloaded or executed by
this service. Candidates enter a review registry; approval records permission to
use a capability but does not install or execute third-party code.
"""
from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Any
from urllib.parse import quote, urlparse

import httpx
from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import Column, DateTime, Integer, String, Text

try:
    from backend.database import Base, SessionLocal
except ImportError:  # pragma: no cover
    from database import Base, SessionLocal

router = APIRouter(prefix="/api/capabilities", tags=["capability ecosystem"])

SOURCES = [
    {"id": "github", "name": "GitHub", "kind": "repositories", "mode": "live_search", "url": "https://github.com", "description": "Open-source libraries, engines, plugins, SDKs and projects."},
    {"id": "local_tools", "name": "Local Tools", "kind": "offline_tools", "mode": "built_in", "url": "https://github.com", "description": "Curated software that can run locally without a third-party API key."},
    {"id": "npm", "name": "npm", "kind": "packages", "mode": "live_search", "url": "https://www.npmjs.com", "description": "JavaScript and TypeScript packages."},
    {"id": "huggingface", "name": "Hugging Face", "kind": "models", "mode": "live_search", "url": "https://huggingface.co/models", "description": "Open and hosted machine-learning models."},
    {"id": "mcp", "name": "MCP Registry", "kind": "servers", "mode": "live_search", "url": "https://registry.modelcontextprotocol.io", "description": "Model Context Protocol servers and tools."},
    {"id": "docker", "name": "Docker Hub", "kind": "containers", "mode": "live_search", "url": "https://hub.docker.com", "description": "Packaged tools and services."},
    {"id": "gitlab", "name": "GitLab", "kind": "repositories", "mode": "live_search", "url": "https://gitlab.com", "description": "Open-source repositories and projects."},
    {"id": "nuget", "name": "NuGet", "kind": "dotnet_packages", "mode": "live_search", "url": "https://www.nuget.org", "description": ".NET libraries and packages."},
    {"id": "crates", "name": "crates.io", "kind": "rust_packages", "mode": "live_search", "url": "https://crates.io", "description": "Rust crates and libraries."},
    {"id": "maven", "name": "Maven Central", "kind": "java_packages", "mode": "live_search", "url": "https://central.sonatype.com", "description": "Java and JVM libraries."},
    {"id": "rubygems", "name": "RubyGems", "kind": "ruby_packages", "mode": "live_search", "url": "https://rubygems.org", "description": "Ruby libraries and packages."},
    {"id": "openvsx", "name": "Open VSX", "kind": "extensions", "mode": "live_search", "url": "https://open-vsx.org", "description": "Editor extensions and developer tools."},
    {"id": "apis_io", "name": "APIs.io", "kind": "api_catalogue", "mode": "live_search", "url": "https://apis.io", "description": "API discovery catalogue; open its directory to inspect listings."},
    {"id": "postman", "name": "Postman API Network", "kind": "api_catalogue", "mode": "live_search", "url": "https://www.postman.com/explore", "description": "Public API collections; publisher and credential requirements must be checked."},
    {"id": "pypi", "name": "PyPI", "kind": "python_packages", "mode": "catalogue_link", "url": "https://pypi.org", "description": "Python packages. Search results are linked to the official package index."},
]

class CapabilityRecord(Base):
    __tablename__ = "minin_capability_registry"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String(64), nullable=False, index=True)
    source = Column(String(40), nullable=False, index=True)
    external_id = Column(String(300), nullable=False)
    title = Column(String(240), nullable=False)
    url = Column(String(1000), nullable=False)
    description = Column(Text, nullable=False, default="")
    kind = Column(String(60), nullable=False, default="tool")
    status = Column(String(30), nullable=False, default="pending_review", index=True)
    metadata_json = Column(Text, nullable=False, default="{}")
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)

class CapabilityEvent(Base):
    __tablename__ = "minin_capability_events"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String(64), nullable=False, index=True)
    capability_id = Column(Integer, nullable=True, index=True)
    action = Column(String(40), nullable=False)
    detail = Column(Text, nullable=False, default="{}")
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)

class CapabilityAdd(BaseModel):
    source: str = Field(min_length=1, max_length=40)
    external_id: str = Field(min_length=1, max_length=300)
    title: str = Field(min_length=1, max_length=240)
    url: str = Field(min_length=8, max_length=1000)
    description: str = Field(default="", max_length=4000)
    kind: str = Field(default="tool", max_length=60)
    metadata: dict[str, Any] = Field(default_factory=dict)

class CapabilityStatus(BaseModel):
    status: str = Field(pattern="^(approved|rejected|disabled)$")

class BuildPlanRequest(BaseModel):
    request: str = Field(min_length=3, max_length=500)
    candidate: dict[str, Any] = Field(default_factory=dict)

def _user_id(request: Request) -> str:
    user = getattr(request.state, "auth_user", None)
    if not user:
        raise HTTPException(status_code=401, detail="Sign in to manage Minin capabilities.")
    return str(user.id)

def _safe_url(value: str) -> str:
    parsed = urlparse(value.strip())
    allowed = {"github.com", "www.npmjs.com", "npmjs.com", "huggingface.co",
               "registry.modelcontextprotocol.io", "modelcontextprotocol.io",
               "hub.docker.com", "gitlab.com", "www.nuget.org", "apis.io", "www.postman.com", "postman.com",
               "pypi.org", "open-vsx.org"}
    if parsed.scheme != "https" or parsed.hostname not in allowed:
        raise HTTPException(status_code=422, detail="Only HTTPS links from supported capability catalogues can be registered.")
    return value.strip()

def _event(db, user_id: str, capability_id: int | None, action: str, detail: dict[str, Any] | None = None):
    db.add(CapabilityEvent(user_id=user_id, capability_id=capability_id, action=action,
                           detail=json.dumps(detail or {}, ensure_ascii=False)[:4000]))

def _record_json(row: CapabilityRecord) -> dict[str, Any]:
    try:
        metadata = json.loads(row.metadata_json or "{}")
    except (TypeError, ValueError):
        metadata = {}
    return {"id": row.id, "source": row.source, "external_id": row.external_id,
            "title": row.title, "url": row.url, "description": row.description,
            "kind": row.kind, "status": row.status, "metadata": metadata,
            "created_at": row.created_at.isoformat() if row.created_at else None,
            "updated_at": row.updated_at.isoformat() if row.updated_at else None}

def _normalize(source: str, external_id: str, title: str, url: str,
               description: str = "", kind: str = "tool", **extra) -> dict[str, Any]:
    return {"id": f"{source}:{external_id}", "source": source, "external_id": str(external_id),
            "title": str(title or "Untitled")[:240], "url": url, "description": str(description or "")[:1200],
            "kind": kind, "metadata": extra}

LOCAL_TOOLS = [
    {"id": "stockfish", "title": "Stockfish", "url": "https://github.com/official-stockfish/Stockfish", "description": "Local chess engine; no hosted API key required.", "kind": "engine", "platforms": ["Windows", "macOS", "Linux"]},
    {"id": "python-chess", "title": "python-chess", "url": "https://github.com/niklasf/python-chess", "description": "Python library for chess rules, legal moves, PGN and FEN.", "kind": "library", "platforms": ["Python"]},
    {"id": "ffmpeg", "title": "FFmpeg", "url": "https://github.com/FFmpeg/FFmpeg", "description": "Local audio and video conversion and processing toolkit.", "kind": "cli_tool", "platforms": ["Windows", "macOS", "Linux"]},
    {"id": "tesseract", "title": "Tesseract OCR", "url": "https://github.com/tesseract-ocr/tesseract", "description": "Local optical character recognition engine.", "kind": "engine", "platforms": ["Windows", "macOS", "Linux"]},
    {"id": "opencv", "title": "OpenCV", "url": "https://github.com/opencv/opencv", "description": "Computer vision and image processing library.", "kind": "library", "platforms": ["Python", "C++"]},
    {"id": "yt-dlp", "title": "yt-dlp", "url": "https://github.com/yt-dlp/yt-dlp", "description": "Command-line media metadata and retrieval tool; use only where permitted by site terms and copyright.", "kind": "cli_tool", "platforms": ["Windows", "macOS", "Linux"]},
    {"id": "whisper", "title": "Whisper", "url": "https://github.com/openai/whisper", "description": "Local speech recognition model and transcription toolkit.", "kind": "ai_model", "platforms": ["Python"]},
    {"id": "ripgrep", "title": "ripgrep", "url": "https://github.com/BurntSushi/ripgrep", "description": "Fast local text and source-code search.", "kind": "cli_tool", "platforms": ["Windows", "macOS", "Linux"]},
    {"id": "pandoc", "title": "Pandoc", "url": "https://github.com/jgm/pandoc", "description": "Local document conversion across many text formats.", "kind": "cli_tool", "platforms": ["Windows", "macOS", "Linux"]},
    {"id": "piper", "title": "Piper TTS", "url": "https://github.com/OHF-Voice/piper1-gpl", "description": "Local neural text-to-speech engine; model licensing varies.", "kind": "engine", "platforms": ["Windows", "Linux"]},
]

def _search_local_tools(q: str):
    terms = set(re.findall(r"[a-z0-9]+", q.casefold()))
    matches = []
    for tool in LOCAL_TOOLS:
        haystack = (tool["title"] + " " + tool["description"] + " " + " ".join(tool["platforms"])).casefold()
        if q.casefold() in haystack or terms.intersection(set(re.findall(r"[a-z0-9]+", haystack))):
            matches.append(_normalize("local_tools", tool["id"], tool["title"], tool["url"],
                                      tool["description"], tool["kind"],
                                      requires_api_key=False, platforms=tool["platforms"],
                                      install_requires_review=True))
    return matches

async def _search_apis_io(client: httpx.AsyncClient, q: str):
    response = await client.get("https://apis.io/api/v1/search",
                                params={"q": q, "return": "apis", "limit": 10})
    response.raise_for_status()
    payload = response.json()
    items = payload.get("data", []) if isinstance(payload, dict) else []
    results = []
    for item in items:
        aid = str(item.get("aid") or "")
        if not aid:
            continue
        provider = item.get("provider_name") or item.get("provider_slug") or ""
        api_name = item.get("name") or aid
        detail_url = "https://apis.io/api/v1/apis/" + quote(aid, safe=":")
        results.append(_normalize("apis_io", aid, api_name, detail_url,
            item.get("description") or item.get("overview") or "", "api",
            provider=provider, tags=item.get("tags") or [],
            artifacts=[{"type": p.get("type"), "url": p.get("url")} for p in (item.get("properties") or [])[:8]
                       if isinstance(p, dict) and p.get("url")]))
    return results

async def _search_postman(client: httpx.AsyncClient, q: str):
    # Postman documents this endpoint as public-resource search without a key;
    # authenticated searches may return additional resources.
    response = await client.post("https://api.getpostman.com/search",
        json={"query": q},
        headers={"Accept": "application/json", "Content-Type": "application/json"})
    response.raise_for_status()
    payload = response.json()
    raw = []
    if isinstance(payload, dict):
        for key in ("results", "items", "collections", "apis", "workspaces", "data"):
            value = payload.get(key)
            if isinstance(value, list):
                raw.extend(value)
            elif isinstance(value, dict):
                raw.extend(value.get("results", []) if isinstance(value.get("results"), list) else [])
    results = []
    seen = set()
    for item in raw:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or item.get("title") or "")
        external_id = str(item.get("uid") or item.get("id") or item.get("slug") or name)
        if not name or not external_id or external_id in seen:
            continue
        seen.add(external_id)
        url = item.get("url") or item.get("href") or item.get("public_url") or "https://www.postman.com/explore"
        if not str(url).startswith("https://www.postman.com/") and not str(url).startswith("https://postman.com/"):
            url = "https://www.postman.com/explore"
        results.append(_normalize("postman", external_id, name, str(url),
            item.get("description") or "", str(item.get("type") or "collection").lower(),
            owner=item.get("owner") or item.get("publisher"), visibility=item.get("visibility") or "public"))
    return results[:10]

async def _search_gitlab(client: httpx.AsyncClient, q: str):
    response = await client.get("https://gitlab.com/api/v4/projects",
                                params={"search": q, "simple": "true", "per_page": 10})
    response.raise_for_status()
    return [_normalize("gitlab", str(x.get("id")), x.get("path_with_namespace") or x.get("name"),
        x.get("web_url") or "https://gitlab.com", x.get("description") or "", "repository",
        stars=x.get("star_count", 0), language=None, last_activity=x.get("last_activity_at"))
        for x in response.json() if x.get("id")]

async def _search_nuget(client: httpx.AsyncClient, q: str):
    response = await client.get("https://azuresearch-usnc.nuget.org/query",
                                params={"q": q, "take": 10, "prerelease": "false"})
    response.raise_for_status()
    return [_normalize("nuget", x.get("id", ""), x.get("id", ""),
        x.get("projectUrl") or "https://www.nuget.org/packages/" + str(x.get("id", "")), x.get("description") or "", "package",
        version=x.get("version"), downloads=x.get("totalDownloads", 0))
        for x in response.json().get("data", []) if x.get("id")]

async def _search_crates(client: httpx.AsyncClient, q: str):
    response = await client.get("https://crates.io/api/v1/crates",
                                params={"q": q, "per_page": 10},
                                headers={"User-Agent": "MininCapabilityHub/1.0 (capability discovery)"})
    response.raise_for_status()
    return [_normalize("crates", x.get("id", ""), x.get("name", ""),
        "https://crates.io/crates/" + str(x.get("id", "")), x.get("description") or "", "package",
        version=x.get("newest_version"), downloads=x.get("downloads", 0), recent_downloads=x.get("recent_downloads", 0))
        for x in response.json().get("crates", []) if x.get("id")]

async def _search_maven(client: httpx.AsyncClient, q: str):
    response = await client.get("https://search.maven.org/solrsearch/select",
                                params={"q": q, "rows": 10, "wt": "json", "sort": "score desc"})
    response.raise_for_status()
    docs = response.json().get("response", {}).get("docs", [])
    results = []
    for x in docs:
        group, artifact = x.get("g", ""), x.get("a", "")
        if not artifact:
            continue
        package_id = group + ":" + artifact
        results.append(_normalize("maven", package_id, package_id,
            "https://central.sonatype.com/artifact/" + package_id,
            "Maven Central package", "package", version=x.get("latestVersion"), versions=x.get("versionCount")))
    return results

async def _search_rubygems(client: httpx.AsyncClient, q: str):
    response = await client.get("https://rubygems.org/api/v1/search.json", params={"query": q})
    response.raise_for_status()
    return [_normalize("rubygems", x.get("name", ""), x.get("name", ""),
        "https://rubygems.org/gems/" + str(x.get("name", "")), x.get("info") or "", "package",
        version=x.get("version"), downloads=x.get("downloads", 0))
        for x in response.json()[:10] if x.get("name")]

async def _search_openvsx(client: httpx.AsyncClient, q: str):
    response = await client.get("https://open-vsx.org/api/-/search",
                                params={"query": q, "size": 10})
    response.raise_for_status()
    payload = response.json()
    items = payload.get("extensions", []) if isinstance(payload, dict) else []
    results = []
    for x in items:
        namespace = x.get("namespace") or ""
        name = x.get("name") or ""
        if not name:
            continue
        ext_id = namespace + "." + name
        results.append(_normalize("openvsx", ext_id, ext_id,
            "https://open-vsx.org/extension/" + namespace + "/" + name,
            x.get("description") or "", "extension", version=x.get("version")))
    return results

async def _search_github(client: httpx.AsyncClient, q: str):
    response = await client.get("https://api.github.com/search/repositories",
        params={"q": q + " archived:false", "sort": "stars", "order": "desc", "per_page": 10},
        headers={"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"})
    response.raise_for_status()
    items = response.json().get("items", [])
    return [_normalize("github", item.get("full_name") or item.get("id"),
        item.get("full_name") or item.get("name"), item.get("html_url") or "",
        item.get("description") or "", "repository",
        stars=item.get("stargazers_count", 0), language=item.get("language"),
        license=(item.get("license") or {}).get("spdx_id"),
        updated_at=item.get("updated_at"), archived=item.get("archived", False))
        for item in items if item.get("html_url")]

async def _search_npm(client: httpx.AsyncClient, q: str):
    response = await client.get("https://registry.npmjs.org/-/v1/search", params={"text": q, "size": 10})
    response.raise_for_status()
    return [_normalize("npm", (x.get("package") or {}).get("name", ""),
        (x.get("package") or {}).get("name", ""), (x.get("package") or {}).get("links", {}).get("npm", ""),
        (x.get("package") or {}).get("description", ""), "package",
        version=(x.get("package") or {}).get("version"), publisher=(x.get("package") or {}).get("publisher", {}).get("username"))
        for x in response.json().get("objects", []) if (x.get("package") or {}).get("name")]

async def _search_huggingface(client: httpx.AsyncClient, q: str):
    response = await client.get("https://huggingface.co/api/models", params={"search": q, "limit": 10, "sort": "downloads", "direction": -1})
    response.raise_for_status()
    return [_normalize("huggingface", x.get("id", ""), x.get("id", ""),
        "https://huggingface.co/" + x.get("id", ""), "Hugging Face model",
        "model", downloads=x.get("downloads", 0), likes=x.get("likes", 0), pipeline_tag=x.get("pipeline_tag"))
        for x in response.json() if x.get("id")]

async def _search_mcp(client: httpx.AsyncClient, q: str):
    response = await client.get("https://registry.modelcontextprotocol.io/v0.1/servers",
                                params={"search": q, "limit": 10})
    response.raise_for_status()
    payload = response.json()
    servers = payload.get("servers", []) if isinstance(payload, dict) else []
    results = []
    for entry in servers:
        item = entry.get("server", entry) if isinstance(entry, dict) else {}
        name = item.get("name") or item.get("title") or ""
        if not name:
            continue
        homepage = item.get("websiteUrl") or item.get("repository", {}).get("url") or "https://registry.modelcontextprotocol.io"
        results.append(_normalize("mcp", name, name, homepage, item.get("description", ""),
                                  "mcp_server", version=item.get("version")))
    return results

async def _search_docker(client: httpx.AsyncClient, q: str):
    response = await client.get("https://hub.docker.com/v2/search/repositories/",
                                params={"query": q, "page_size": 10})
    response.raise_for_status()
    return [_normalize("docker", str(x.get("repo_name", "")), x.get("repo_name", ""),
        "https://hub.docker.com/r/" + str(x.get("repo_name", "")), x.get("short_description", ""),
        "container", stars=x.get("star_count", 0), official=x.get("is_official", False))
        for x in response.json().get("results", []) if x.get("repo_name")]

@router.get("/catalogs")
def list_catalogs(request: Request):
    _user_id(request)
    return {"sources": SOURCES, "policy": {
        "discovery_only": True,
        "remote_code_execution": False,
        "approval_required_before_install": True,
        "note": "Catalogue entries are untrusted metadata until reviewed. Approval does not execute or install code."
    }}

@router.get("/search")
async def search_capabilities(request: Request, q: str = Query(min_length=2, max_length=120),
                              sources: str = Query(default="all", max_length=200)):
    _user_id(request)
    query = re.sub(r"\s+", " ", q).strip()
    if not query:
        raise HTTPException(status_code=422, detail="Enter a capability to search for.")
    if re.search(r"\b(?:firearms?|ammunition|weapons?|knives|self[- ]defen[cs]e|explosives?|poisons?|dangerous drugs|narcotics|cannabis|casino|gambling|sports betting|prediction markets|aimbots?|cheats?|anti[- ]cheat bypass)\b", query, re.IGNORECASE):
        raise HTTPException(status_code=403, detail="This category is not available in Minin capability discovery.")
    selected = set(SOURCES_BY_ID) if sources == "all" else {x.strip() for x in sources.split(",") if x.strip()}
    unknown = selected - set(SOURCES_BY_ID)
    if unknown:
        raise HTTPException(status_code=422, detail="Unknown sources: " + ", ".join(sorted(unknown)))
    live = selected & {"github", "npm", "huggingface", "mcp", "docker", "apis_io", "postman", "gitlab", "nuget", "crates", "maven", "rubygems", "openvsx"}
    handlers = {"github": _search_github, "npm": _search_npm, "huggingface": _search_huggingface,
                "mcp": _search_mcp, "docker": _search_docker,
                "apis_io": _search_apis_io, "postman": _search_postman,
                "gitlab": _search_gitlab, "nuget": _search_nuget, "crates": _search_crates,
                "maven": _search_maven, "rubygems": _search_rubygems, "openvsx": _search_openvsx}
    results: list[dict[str, Any]] = _search_local_tools(query) if "local_tools" in selected else []
    errors: dict[str, str] = {}
    async with httpx.AsyncClient(timeout=httpx.Timeout(9.0, connect=4.0),
                                 headers={"User-Agent": "Minin-Capability-Discovery/1.0"}) as client:
        tasks = {source: handlers[source](client, query) for source in live}
        import asyncio
        completed = await asyncio.gather(*tasks.values(), return_exceptions=True)
        for source, outcome in zip(tasks.keys(), completed):
            if isinstance(outcome, Exception):
                errors[source] = "Search temporarily unavailable."
            else:
                results.extend(outcome)
    # Catalogue-only sources remain visible and linkable; no undocumented API is assumed.
    catalogue_search_urls = {
        "apis_io": "https://apis.io",
        "postman": "https://www.postman.com/explore",
        "pypi": "https://pypi.org/search/?q=" + quote(query),
        "openvsx": "https://open-vsx.org/?query=" + quote(query),
    }
    for source in selected & {"pypi"}:
        meta = SOURCES_BY_ID[source]
        search_url = catalogue_search_urls[source]
        results.append(_normalize(source, query, f"Search {meta['name']} for {query}",
            search_url, meta["description"], "catalogue", search_url=search_url))
    results.sort(key=lambda item: (item["source"] not in {"github", "huggingface"}, -int(item["metadata"].get("stars", item["metadata"].get("downloads", 0)) or 0)))
    return {"query": query, "results": results[:60], "errors": errors,
            "searched_sources": sorted(selected), "checked_at": datetime.utcnow().isoformat() + "Z"}

SOURCES_BY_ID = {item["id"]: item for item in SOURCES}

@router.get("/registry")
def list_registry(request: Request):
    user_id = _user_id(request)
    db = SessionLocal()
    try:
        rows = db.query(CapabilityRecord).filter_by(user_id=user_id).order_by(CapabilityRecord.updated_at.desc()).limit(200).all()
        return {"capabilities": [_record_json(row) for row in rows]}
    finally:
        db.close()

@router.post("/registry")
def add_to_registry(payload: CapabilityAdd, request: Request):
    user_id = _user_id(request)
    source = payload.source.strip().lower()
    if source not in SOURCES_BY_ID:
        raise HTTPException(status_code=422, detail="Unsupported discovery source.")
    url = _safe_url(payload.url)
    db = SessionLocal()
    try:
        existing = db.query(CapabilityRecord).filter_by(user_id=user_id, source=source, external_id=payload.external_id).first()
        if existing:
            return {"capability": _record_json(existing), "already_registered": True}
        row = CapabilityRecord(user_id=user_id, source=source, external_id=payload.external_id,
            title=payload.title.strip(), url=url, description=payload.description.strip(),
            kind=payload.kind.strip().lower(), status="pending_review",
            metadata_json=json.dumps(payload.metadata, ensure_ascii=False)[:12000])
        db.add(row)
        db.flush()
        _event(db, user_id, row.id, "candidate_added", {"source": source})
        db.commit()
        db.refresh(row)
        return {"capability": _record_json(row), "already_registered": False}
    finally:
        db.close()

@router.patch("/registry/{capability_id}")
def update_registry_status(capability_id: int, payload: CapabilityStatus, request: Request):
    user_id = _user_id(request)
    db = SessionLocal()
    try:
        row = db.query(CapabilityRecord).filter_by(id=capability_id, user_id=user_id).first()
        if not row:
            raise HTTPException(status_code=404, detail="Capability not found.")
        row.status = payload.status
        _event(db, user_id, row.id, "status_changed", {"status": payload.status})
        db.commit()
        db.refresh(row)
        return {"capability": _record_json(row),
                "execution_enabled": False,
                "note": "Registry approval records review status only; it does not install or execute third-party code."}
    finally:
        db.close()

@router.post("/builder/plan")
def create_integration_plan(payload: BuildPlanRequest, request: Request):
    _user_id(request)
    candidate = payload.candidate or {}
    source = str(candidate.get("source") or "unknown")
    kind = str(candidate.get("kind") or "unknown")
    return {
        "request": payload.request,
        "candidate": {"source": source, "kind": kind, "title": str(candidate.get("title") or "")[:240]},
        "plan": [
            {"step": 1, "name": "Verify provenance", "detail": "Confirm the canonical publisher, repository ownership and official project links."},
            {"step": 2, "name": "Review license and terms", "detail": "Check redistribution, commercial-use, attribution and service terms."},
            {"step": 3, "name": "Inspect dependencies", "detail": "Review dependency tree, maintenance activity, known vulnerabilities and install scripts."},
            {"step": 4, "name": "Define a narrow adapter", "detail": "Expose only the requested functions through Minin's common capability contract."},
            {"step": 5, "name": "Sandbox and test", "detail": "Run tests in an isolated environment without secrets, personal files or unrestricted network access."},
            {"step": 6, "name": "Apply permissions", "detail": "Set information, assistance, confirmation or restricted permission levels."},
            {"step": 7, "name": "Register and monitor", "detail": "Record version, provenance, health checks, permissions and rollback information."}
        ],
        "automatic_execution": False,
        "requires_human_review": True,
        "status": "plan_only"
    }

@router.get("/events")
def list_events(request: Request):
    user_id = _user_id(request)
    db = SessionLocal()
    try:
        rows = db.query(CapabilityEvent).filter_by(user_id=user_id).order_by(CapabilityEvent.created_at.desc()).limit(100).all()
        return {"events": [{"id": x.id, "capability_id": x.capability_id, "action": x.action,
                            "detail": json.loads(x.detail or "{}"),
                            "created_at": x.created_at.isoformat() if x.created_at else None} for x in rows]}
    finally:
        db.close()


# ---------------------------------------------------------------------------
# Universal capability contract, domain packs, permissions and memory.
# This layer records intent and policy. It deliberately does not execute
# packages or remote code on the cloud API process.
# ---------------------------------------------------------------------------

class CapabilityMemory(Base):
    __tablename__ = "minin_capability_memory"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String(64), nullable=False, index=True)
    memory_key = Column(String(120), nullable=False, index=True)
    category = Column(String(60), nullable=False, default="general")
    value_json = Column(Text, nullable=False, default="null")
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)


class CapabilityPermission(Base):
    __tablename__ = "minin_capability_permissions"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String(64), nullable=False, index=True)
    capability_id = Column(Integer, nullable=False, index=True)
    scopes_json = Column(Text, nullable=False, default="[]")
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)


class CapabilityInstallRequest(Base):
    __tablename__ = "minin_capability_install_requests"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String(64), nullable=False, index=True)
    capability_id = Column(Integer, nullable=False, index=True)
    status = Column(String(40), nullable=False, default="queued_for_local_review", index=True)
    detail = Column(Text, nullable=False, default="{}")
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)


class CapabilityMemoryWrite(BaseModel):
    key: str = Field(min_length=1, max_length=120)
    category: str = Field(default="general", min_length=1, max_length=60)
    value: Any


class CapabilityPermissionsWrite(BaseModel):
    scopes: list[str] = Field(default_factory=list, max_length=20)


class CapabilityInstallStatus(BaseModel):
    status: str = Field(pattern="^(installed|failed|cancelled)$")
    detail: str = Field(default="", max_length=1000)


ALLOWED_CAPABILITY_SCOPES = {
    "read_public_data",
    "read_local_files",
    "write_local_files",
    "control_browser",
    "control_desktop",
    "network_access",
    "send_messages",
    "manage_calendar",
    "access_microphone",
    "access_camera",
}
SENSITIVE_CAPABILITY_SCOPES = {
    "write_local_files", "control_desktop", "send_messages",
    "access_microphone", "access_camera",
}
DOMAIN_PACKS = [
    {"id": "productivity", "name": "Productivity", "description": "Documents, notes, calendars, tasks and workflows.", "capability_types": ["api", "mcp_server", "local_tool"]},
    {"id": "web_research", "name": "Web research", "description": "Search, source verification, summarisation and knowledge retrieval.", "capability_types": ["api", "mcp_server", "workflow"]},
    {"id": "coding", "name": "Coding and development", "description": "Repositories, SDKs, build tools, test runners and developer environments.", "capability_types": ["package", "local_tool", "mcp_server"]},
    {"id": "chess_learning", "name": "Chess learning", "description": "Rules, legal-move validation, puzzles and post-game analysis; no unfair live-play assistance.", "capability_types": ["local_tool", "library", "engine"]},
    {"id": "media", "name": "Media tools", "description": "Permitted audio, video, image and document processing.", "capability_types": ["local_tool", "package", "model"]},
    {"id": "accessibility", "name": "Accessibility", "description": "Speech, transcription, OCR and assistive interfaces.", "capability_types": ["model", "local_tool", "api"]},
    {"id": "maps_navigation", "name": "Maps and navigation", "description": "Map links, place lookup and route-related integrations.", "capability_types": ["api", "workflow"]},
    {"id": "weather", "name": "Weather", "description": "Current conditions and forecasts from live data providers.", "capability_types": ["api", "mcp_server"]},
    {"id": "shopping", "name": "Shopping", "description": "Product discovery and comparison; purchases require a separate user confirmation.", "capability_types": ["api", "workflow"]},
    {"id": "communication", "name": "Communication", "description": "Email, messaging and calling integrations; sending requires user confirmation.", "capability_types": ["api", "mcp_server", "workflow"]},
]


def _json_value(raw: str, fallback):
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return fallback


def _permission_json(row: CapabilityPermission | None) -> list[str]:
    if not row:
        return []
    value = _json_value(row.scopes_json, [])
    return value if isinstance(value, list) else []


@router.get("/contract")
def get_capability_contract(request: Request):
    _user_id(request)
    return {
        "contract_version": "1.0",
        "required_fields": ["id", "name", "version", "kind", "source", "entrypoint", "operations", "permissions", "runtime"],
        "runtime_values": ["metadata_only", "local_process", "http_api", "mcp"],
        "lifecycle": ["discovered", "pending_review", "approved", "queued_for_local_review", "installed", "disabled", "failed"],
        "permission_scopes": sorted(ALLOWED_CAPABILITY_SCOPES),
        "sensitive_scopes": sorted(SENSITIVE_CAPABILITY_SCOPES),
        "execution_policy": "Remote catalogue code is never executed by the cloud API. Local installation and execution must be handled by a separately sandboxed desktop agent.",
    }


@router.get("/packs")
def get_domain_packs(request: Request):
    _user_id(request)
    return {"packs": DOMAIN_PACKS, "count": len(DOMAIN_PACKS)}


@router.get("/manifest")
def get_capability_manifest(request: Request):
    user_id = _user_id(request)
    db = SessionLocal()
    try:
        rows = db.query(CapabilityRecord).filter_by(user_id=user_id, status="approved").order_by(CapabilityRecord.updated_at.desc()).limit(200).all()
        permissions = db.query(CapabilityPermission).filter_by(user_id=user_id).all()
        permission_map = {item.capability_id: _permission_json(item) for item in permissions}
        manifest = []
        for row in rows:
            metadata = _json_value(row.metadata_json, {})
            manifest.append({
                "contract_version": "1.0",
                "id": f"{row.source}:{row.external_id}",
                "registry_id": row.id,
                "name": row.title,
                "version": str(metadata.get("version") or "unknown") if isinstance(metadata, dict) else "unknown",
                "kind": row.kind,
                "source": row.source,
                "entrypoint": {"type": "external_reference", "url": row.url},
                "operations": [],
                "permissions": permission_map.get(row.id, []),
                "runtime": "metadata_only",
                "status": row.status,
                "metadata": metadata,
            })
        return {"contract_version": "1.0", "capabilities": manifest}
    finally:
        db.close()


@router.get("/memory")
def list_capability_memory(request: Request):
    user_id = _user_id(request)
    db = SessionLocal()
    try:
        rows = db.query(CapabilityMemory).filter_by(user_id=user_id).order_by(CapabilityMemory.updated_at.desc()).limit(300).all()
        return {"memory": [{"key": row.memory_key, "category": row.category,
                            "value": _json_value(row.value_json, None),
                            "updated_at": row.updated_at.isoformat() if row.updated_at else None}
                           for row in rows]}
    finally:
        db.close()


@router.put("/memory")
def write_capability_memory(payload: CapabilityMemoryWrite, request: Request):
    user_id = _user_id(request)
    encoded = json.dumps(payload.value, ensure_ascii=False)
    if len(encoded) > 8000:
        raise HTTPException(status_code=413, detail="Capability memory entries are limited to 8 KB.")
    db = SessionLocal()
    try:
        row = db.query(CapabilityMemory).filter_by(user_id=user_id, memory_key=payload.key).first()
        if row:
            row.category = payload.category.strip().lower()
            row.value_json = encoded
        else:
            row = CapabilityMemory(user_id=user_id, memory_key=payload.key,
                                   category=payload.category.strip().lower(), value_json=encoded)
            db.add(row)
        _event(db, user_id, None, "memory_updated", {"key": payload.key, "category": payload.category})
        db.commit()
        return {"saved": True, "key": payload.key}
    finally:
        db.close()


@router.delete("/memory/{memory_key}")
def delete_capability_memory(memory_key: str, request: Request):
    user_id = _user_id(request)
    db = SessionLocal()
    try:
        row = db.query(CapabilityMemory).filter_by(user_id=user_id, memory_key=memory_key).first()
        if not row:
            raise HTTPException(status_code=404, detail="Memory entry not found.")
        db.delete(row)
        _event(db, user_id, None, "memory_deleted", {"key": memory_key})
        db.commit()
        return {"deleted": True, "key": memory_key}
    finally:
        db.close()


@router.get("/registry/{capability_id}/permissions")
def get_capability_permissions(capability_id: int, request: Request):
    user_id = _user_id(request)
    db = SessionLocal()
    try:
        capability = db.query(CapabilityRecord).filter_by(id=capability_id, user_id=user_id).first()
        if not capability:
            raise HTTPException(status_code=404, detail="Capability not found.")
        row = db.query(CapabilityPermission).filter_by(user_id=user_id, capability_id=capability_id).first()
        return {"capability_id": capability_id, "scopes": _permission_json(row)}
    finally:
        db.close()


@router.put("/registry/{capability_id}/permissions")
def set_capability_permissions(capability_id: int, payload: CapabilityPermissionsWrite, request: Request):
    user_id = _user_id(request)
    scopes = sorted(set(payload.scopes))
    unknown = set(scopes) - ALLOWED_CAPABILITY_SCOPES
    if unknown:
        raise HTTPException(status_code=422, detail="Unsupported permission scopes: " + ", ".join(sorted(unknown)))
    db = SessionLocal()
    try:
        capability = db.query(CapabilityRecord).filter_by(id=capability_id, user_id=user_id).first()
        if not capability:
            raise HTTPException(status_code=404, detail="Capability not found.")
        if capability.status != "approved":
            raise HTTPException(status_code=409, detail="Approve the capability before granting permissions.")
        row = db.query(CapabilityPermission).filter_by(user_id=user_id, capability_id=capability_id).first()
        if row:
            row.scopes_json = json.dumps(scopes)
        else:
            db.add(CapabilityPermission(user_id=user_id, capability_id=capability_id, scopes_json=json.dumps(scopes)))
        _event(db, user_id, capability_id, "permissions_updated",
               {"scopes": scopes, "sensitive_scopes": sorted(set(scopes) & SENSITIVE_CAPABILITY_SCOPES)})
        db.commit()
        return {"capability_id": capability_id, "scopes": scopes,
                "sensitive_scopes_require_confirmation": sorted(set(scopes) & SENSITIVE_CAPABILITY_SCOPES)}
    finally:
        db.close()


@router.post("/registry/{capability_id}/install-request")
def request_local_install(capability_id: int, request: Request):
    user_id = _user_id(request)
    db = SessionLocal()
    try:
        capability = db.query(CapabilityRecord).filter_by(id=capability_id, user_id=user_id).first()
        if not capability:
            raise HTTPException(status_code=404, detail="Capability not found.")
        if capability.status != "approved":
            raise HTTPException(status_code=409, detail="Only approved capabilities can be queued for local review.")
        existing = db.query(CapabilityInstallRequest).filter_by(
            user_id=user_id, capability_id=capability_id, status="queued_for_local_review"
        ).first()
        if existing:
            return {"request_id": existing.id, "status": existing.status, "already_queued": True,
                    "execution_started": False}
        row = CapabilityInstallRequest(user_id=user_id, capability_id=capability_id,
                                       status="queued_for_local_review",
                                       detail=json.dumps({"source": capability.source, "url": capability.url}))
        db.add(row)
        db.flush()
        _event(db, user_id, capability_id, "install_queued_for_local_review", {"request_id": row.id})
        db.commit()
        return {"request_id": row.id, "status": row.status, "already_queued": False,
                "execution_started": False,
                "note": "Waiting for the authenticated Minin Desktop agent to review and install this capability in an isolated environment."}
    finally:
        db.close()


@router.get("/install-queue")
def get_local_install_queue(request: Request):
    user_id = _user_id(request)
    db = SessionLocal()
    try:
        rows = db.query(CapabilityInstallRequest).filter_by(user_id=user_id).order_by(CapabilityInstallRequest.created_at.desc()).limit(100).all()
        output = []
        for row in rows:
            capability = db.query(CapabilityRecord).filter_by(id=row.capability_id, user_id=user_id).first()
            if capability:
                output.append({"request_id": row.id, "status": row.status,
                               "capability": _record_json(capability),
                               "detail": _json_value(row.detail, {})})
        return {"requests": output}
    finally:
        db.close()


@router.patch("/install-queue/{request_id}")
def update_local_install_status(request_id: int, payload: CapabilityInstallStatus, request: Request):
    user_id = _user_id(request)
    db = SessionLocal()
    try:
        row = db.query(CapabilityInstallRequest).filter_by(id=request_id, user_id=user_id).first()
        if not row:
            raise HTTPException(status_code=404, detail="Install request not found.")
        if row.status not in {"queued_for_local_review", "installed", "failed"}:
            raise HTTPException(status_code=409, detail="This install request can no longer be changed.")
        row.status = payload.status
        row.detail = json.dumps({"message": payload.detail[:1000]})
        _event(db, user_id, row.capability_id, "local_install_status_changed",
               {"request_id": request_id, "status": payload.status})
        db.commit()
        return {"request_id": request_id, "status": row.status,
                "note": "This records the local agent's result; it does not execute software on the cloud server."}
    finally:
        db.close()


# ---------------------------------------------------------------------------
# Declarative adapter registry, health monitoring and rollback metadata.
# Adapters are GET-only specifications; the desktop runtime enforces network
# isolation and does not load or execute third-party source code.
# ---------------------------------------------------------------------------

class CapabilityAdapter(Base):
    __tablename__ = "minin_capability_adapters"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String(64), nullable=False, index=True)
    capability_id = Column(Integer, nullable=False, index=True)
    adapter_key = Column(String(80), nullable=False, index=True)
    name = Column(String(100), nullable=False)
    definition_json = Column(Text, nullable=False)
    previous_definition_json = Column(Text, nullable=False, default="")
    version = Column(Integer, nullable=False, default=1)
    status = Column(String(30), nullable=False, default="active", index=True)
    health_status = Column(String(30), nullable=False, default="unknown")
    last_health_at = Column(DateTime, nullable=True)
    last_error = Column(String(500), nullable=False, default="")
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)


class CapabilityAdapterWrite(BaseModel):
    adapter_key: str = Field(pattern="^[a-z0-9][a-z0-9_-]{1,79}$")
    name: str = Field(min_length=1, max_length=100)
    base_url: str = Field(min_length=9, max_length=500)
    allowed_hosts: list[str] = Field(min_length=1, max_length=1)
    path: str = Field(default="/", min_length=1, max_length=500)
    params: dict[str, str] = Field(default_factory=dict)
    response_format: str = Field(default="json", pattern="^(json|text)$")
    method: str = Field(default="GET", pattern="^(GET|get)$")


class CapabilityHealthReport(BaseModel):
    status: str = Field(pattern="^(healthy|degraded|failed)$")
    message: str = Field(default="", max_length=500)


def _adapter_definition(payload: CapabilityAdapterWrite) -> dict[str, Any]:
    parsed = urlparse(payload.base_url.strip())
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        raise HTTPException(status_code=422, detail="Adapter endpoints must use HTTPS without embedded credentials.")
    if parsed.port not in (None, 443) or parsed.query or parsed.fragment:
        raise HTTPException(status_code=422, detail="Use a standard HTTPS base URL without query or fragment.")
    host = parsed.hostname.casefold()
    if host not in {item.strip().casefold() for item in payload.allowed_hosts}:
        raise HTTPException(status_code=422, detail="The exact API hostname must be listed in allowed_hosts.")
    if not payload.path.startswith("/") or payload.path.startswith("//") or ".." in payload.path.split("/"):
        raise HTTPException(status_code=422, detail="Adapter path must be a safe path on the configured host.")
    if len(payload.params) > 20 or any(not key or len(key) > 80 or len(value) > 500 for key, value in payload.params.items()):
        raise HTTPException(status_code=422, detail="Adapter query parameters exceed the allowed limits.")
    return {
        "id": payload.adapter_key,
        "name": payload.name.strip(),
        "method": "GET",
        "base_url": payload.base_url.rstrip("/"),
        "allowed_hosts": [host],
        "path": payload.path,
        "params": payload.params,
        "response_format": payload.response_format,
        "runtime": "minin-declarative-local-v1",
        "permissions": ["read_public_data"],
    }


def _adapter_json(row: CapabilityAdapter) -> dict[str, Any]:
    return {
        "id": row.id,
        "capability_id": row.capability_id,
        "adapter_key": row.adapter_key,
        "name": row.name,
        "definition": _json_value(row.definition_json, {}),
        "version": row.version,
        "status": row.status,
        "health_status": row.health_status,
        "last_health_at": row.last_health_at.isoformat() if row.last_health_at else None,
        "last_error": row.last_error,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
        "rollback_available": bool(row.previous_definition_json),
    }


@router.get("/adapters")
def list_capability_adapters(request: Request):
    user_id = _user_id(request)
    db = SessionLocal()
    try:
        rows = db.query(CapabilityAdapter).filter_by(user_id=user_id).order_by(CapabilityAdapter.updated_at.desc()).limit(200).all()
        return {"adapters": [_adapter_json(row) for row in rows]}
    finally:
        db.close()


@router.post("/registry/{capability_id}/adapter")
def create_or_update_capability_adapter(capability_id: int, payload: CapabilityAdapterWrite, request: Request):
    user_id = _user_id(request)
    definition = _adapter_definition(payload)
    db = SessionLocal()
    try:
        capability = db.query(CapabilityRecord).filter_by(id=capability_id, user_id=user_id).first()
        if not capability:
            raise HTTPException(status_code=404, detail="Capability not found.")
        if capability.status != "approved":
            raise HTTPException(status_code=409, detail="Approve the capability before configuring an adapter.")
        permission = db.query(CapabilityPermission).filter_by(user_id=user_id, capability_id=capability_id).first()
        if "read_public_data" not in _permission_json(permission):
            raise HTTPException(status_code=403, detail="Grant read_public_data permission before configuring this adapter.")
        row = db.query(CapabilityAdapter).filter_by(
            user_id=user_id, capability_id=capability_id, adapter_key=payload.adapter_key
        ).first()
        if row:
            row.previous_definition_json = row.definition_json
            row.definition_json = json.dumps(definition, ensure_ascii=False)
            row.name = payload.name.strip()
            row.version += 1
            row.status = "active"
            row.health_status = "unknown"
            row.last_error = ""
        else:
            row = CapabilityAdapter(
                user_id=user_id, capability_id=capability_id, adapter_key=payload.adapter_key,
                name=payload.name.strip(), definition_json=json.dumps(definition, ensure_ascii=False),
                version=1, status="active", health_status="unknown",
            )
            db.add(row)
        db.flush()
        _event(db, user_id, capability_id, "adapter_configured", {"adapter_key": payload.adapter_key, "version": row.version})
        db.commit()
        db.refresh(row)
        return {"adapter": _adapter_json(row), "execution_enabled": False,
                "note": "Saved a declarative GET-only adapter. Sync it to Minin Desktop and explicitly run a test to verify it."}
    finally:
        db.close()


@router.post("/adapters/{adapter_id}/health")
def report_capability_adapter_health(adapter_id: int, payload: CapabilityHealthReport, request: Request):
    user_id = _user_id(request)
    db = SessionLocal()
    try:
        row = db.query(CapabilityAdapter).filter_by(id=adapter_id, user_id=user_id).first()
        if not row:
            raise HTTPException(status_code=404, detail="Adapter not found.")
        row.health_status = payload.status
        row.last_health_at = datetime.utcnow()
        row.last_error = payload.message.strip() if payload.status != "healthy" else ""
        _event(db, user_id, row.capability_id, "adapter_health_reported",
               {"adapter_id": adapter_id, "status": payload.status, "message": payload.message[:200]})
        db.commit()
        return {"adapter": _adapter_json(row)}
    finally:
        db.close()


@router.post("/adapters/{adapter_id}/rollback")
def rollback_capability_adapter(adapter_id: int, request: Request):
    user_id = _user_id(request)
    db = SessionLocal()
    try:
        row = db.query(CapabilityAdapter).filter_by(id=adapter_id, user_id=user_id).first()
        if not row:
            raise HTTPException(status_code=404, detail="Adapter not found.")
        if not row.previous_definition_json:
            raise HTTPException(status_code=409, detail="No previous adapter version is available.")
        current = row.definition_json
        row.definition_json = row.previous_definition_json
        row.previous_definition_json = current
        row.version += 1
        row.status = "active"
        row.health_status = "unknown"
        row.last_error = ""
        _event(db, user_id, row.capability_id, "adapter_rolled_back", {"adapter_id": adapter_id, "version": row.version})
        db.commit()
        db.refresh(row)
        return {"adapter": _adapter_json(row), "note": "Previous declarative adapter configuration restored. Re-test it on Minin Desktop."}
    finally:
        db.close()


@router.post("/adapters/{adapter_id}/disable")
def disable_capability_adapter(adapter_id: int, request: Request):
    user_id = _user_id(request)
    db = SessionLocal()
    try:
        row = db.query(CapabilityAdapter).filter_by(id=adapter_id, user_id=user_id).first()
        if not row:
            raise HTTPException(status_code=404, detail="Adapter not found.")
        row.status = "disabled"
        _event(db, user_id, row.capability_id, "adapter_disabled", {"adapter_id": adapter_id})
        db.commit()
        return {"adapter": _adapter_json(row)}
    finally:
        db.close()


@router.get("/monitoring")
def get_capability_monitoring(request: Request):
    user_id = _user_id(request)
    db = SessionLocal()
    try:
        rows = db.query(CapabilityAdapter).filter_by(user_id=user_id).all()
        counts = {"healthy": 0, "degraded": 0, "failed": 0, "unknown": 0, "disabled": 0}
        for row in rows:
            if row.status == "disabled":
                counts["disabled"] += 1
            else:
                counts[row.health_status if row.health_status in counts else "unknown"] += 1
        return {"total": len(rows), "counts": counts, "adapters": [_adapter_json(row) for row in rows]}
    finally:
        db.close()
