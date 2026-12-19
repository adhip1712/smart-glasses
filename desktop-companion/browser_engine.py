"""Playwright control for Minin's verified local Chromium/Edge automation session.

The launcher owns a dedicated profile and only reconnects to its verified
process. Sensitive fields are excluded from inspection and cannot be filled.
"""
from __future__ import annotations

import os
import re
from contextlib import contextmanager
from urllib.parse import urlsplit
from verification import verify_click_result

CDP_URL = os.environ.get("VN_BROWSER_CDP_URL", "http://127.0.0.1:9222")
SENSITIVE_RE = re.compile(
    r"(password|passcode|pin|one.?time|otp|security.?code|credit.?card|"
    r"card.?number|cvv|cvc|secret|token)",
    re.IGNORECASE,
)
HIGH_IMPACT_RE = re.compile(
    r"\b(send|delete|publish|buy|pay|purchase|checkout|transfer|submit|confirm|remove|unsubscribe|post)\b",
    re.IGNORECASE,
)


class BrowserAutomationError(RuntimeError):
    """A safe, user-displayable browser automation error."""


def _validate_cdp_url() -> str:
    parts = urlsplit(CDP_URL)
    if parts.scheme not in {"http", "https"} or parts.hostname not in {"127.0.0.1", "localhost", "::1"}:
        raise BrowserAutomationError("The browser debugging endpoint must use localhost. Remote CDP connections are blocked.")
    if parts.username is not None or parts.password is not None:
        raise BrowserAutomationError("Credentials are not allowed in the browser debugging URL.")
    try:
        parts.port
    except ValueError as exc:
        raise BrowserAutomationError("The browser debugging URL has an invalid port.") from exc
    return CDP_URL


def validate_http_url(value: str) -> str:
    url = str(value or "").strip()
    if not url or len(url) > 2048 or any(ord(c) < 32 for c in url):
        raise ValueError("Provide a valid website URL.")
    parts = urlsplit(url)
    if parts.scheme.casefold() not in {"http", "https"} or not parts.hostname:
        raise ValueError("Only http and https website URLs can be opened.")
    if parts.username is not None or parts.password is not None:
        raise ValueError("Website URLs containing embedded credentials are not allowed.")
    try:
        parts.port
    except ValueError as exc:
        raise ValueError("The website URL contains an invalid port.") from exc
    if any(ch.isspace() for ch in parts.hostname):
        raise ValueError("The website URL contains an invalid hostname.")
    return url


def _playwright_factory():
    try:
        from playwright.sync_api import sync_playwright
        return sync_playwright
    except ImportError as exc:
        raise BrowserAutomationError(
            "Playwright is not installed. Run: python -m pip install -r requirements.txt "
            "and python -m playwright install chromium."
        ) from exc


@contextmanager
def _connected_page(expected_title: str | None = None):
    _validate_cdp_url()
    sync_playwright = _playwright_factory()
    playwright = sync_playwright().start()
    browser = None
    try:
        try:
            browser = playwright.chromium.connect_over_cdp(CDP_URL, timeout=3500)
        except Exception as exc:
            raise BrowserAutomationError(
                "No browser automation session is available at "
                f"{CDP_URL}. Minin will start its managed browser session when needed "
                f"({type(exc).__name__})."
            ) from exc
        contexts = browser.contexts
        if not contexts:
            contexts = [browser.new_context()]
        pages = [page for context in contexts for page in context.pages]
        if expected_title:
            expected = str(expected_title).casefold().strip()
            exact_matches = []
            partial_matches = []
            for candidate in pages:
                try:
                    title = candidate.title().casefold().strip()
                    if title == expected:
                        exact_matches.append(candidate)
                    elif title and (title in expected or expected in title):
                        partial_matches.append(candidate)
                except Exception:
                    continue
            matches = exact_matches if exact_matches else partial_matches
            if len(matches) != 1:
                raise BrowserAutomationError(
                    "The selected Windows browser window could not be matched to exactly one Playwright tab. "
                    "I stopped rather than clicking in a different tab."
                )
            page = matches[0]
        else:
            context = contexts[0]
            page = context.pages[-1] if context.pages else context.new_page()
        yield page, browser
    finally:
        # Stopping Playwright disconnects this client; it does not close the user's browser.
        playwright.stop()


def _target(value: object) -> str:
    text = str(value or "").strip()
    if not text or len(text) > 300:
        raise ValueError("Provide a target of 1–300 characters.")
    return text


def _locator(page, by: str, target: str, role: str | None = None):
    """Resolve a target live; the inspection inventory is never a prerequisite."""
    mode = str(by or "auto").casefold()
    if mode == "auto":
        if role:
            return _locator(page, "role", target, role)
        candidate_builders = [
            lambda: page.get_by_role("button", name=target, exact=True),
            lambda: page.get_by_role("link", name=target, exact=True),
            lambda: page.get_by_role("menuitem", name=target, exact=True),
            lambda: page.get_by_role("tab", name=target, exact=True),
            lambda: page.get_by_role("checkbox", name=target, exact=True),
            lambda: page.get_by_role("radio", name=target, exact=True),
            lambda: page.get_by_role("option", name=target, exact=True),
            lambda: page.get_by_role("combobox", name=target, exact=True),
            lambda: page.get_by_label(target, exact=True),
            lambda: page.get_by_placeholder(target, exact=True),
            lambda: page.get_by_title(target, exact=True),
            lambda: page.get_by_text(target, exact=True),
        ]
        for build_candidate in candidate_builders:
            try:
                candidate = build_candidate()
                visible = _visible_count(candidate)
                if visible == 1:
                    return candidate
                if visible > 1:
                    raise BrowserAutomationError(
                        "That target matches multiple visible elements. Give Minin a more specific label or role."
                    )
            except BrowserAutomationError:
                raise
            except Exception:
                continue
        raise BrowserAutomationError("No visible element matched that target. Minin searched the live page, not just its inspection list.")
    if mode == "role":
        allowed = {"button", "link", "textbox", "checkbox", "radio", "tab",
                   "menuitem", "option", "combobox", "heading", "switch",
                   "slider", "spinbutton", "listitem", "treeitem"}
        role_name = str(role or "").casefold()
        if role_name not in allowed:
            raise ValueError("Unsupported browser role.")
        return page.get_by_role(role_name, name=target, exact=True)
    if mode == "text":
        return page.get_by_text(target, exact=True)
    if mode == "label":
        return page.get_by_label(target, exact=True)
    if mode == "placeholder":
        return page.get_by_placeholder(target, exact=True)
    if mode == "alt":
        return page.get_by_alt_text(target, exact=True)
    if mode == "title":
        return page.get_by_title(target, exact=True)
    if mode == "testid":
        return page.get_by_test_id(target)
    if mode == "aria":
        return page.locator("[aria-label]").filter(has_text=target)
    if mode == "id":
        return page.locator("#" + target)
    if mode == "css":
        if len(target) > 200:
            raise ValueError("CSS selectors must be 200 characters or fewer.")
        return page.locator(target)
    raise ValueError("Use auto, role, text, label, placeholder, alt, title, aria, id, testid, or css.")


def _visible_count(locator):
    count = locator.count()
    visible = 0
    for index in range(count):
        try:
            if locator.nth(index).is_visible():
                visible += 1
        except Exception:
            continue
    return visible


def _unique_visible(locator):
    count = locator.count()
    visible = []
    for index in range(min(count, 50)):
        item = locator.nth(index)
        try:
            if item.is_visible():
                visible.append(item)
        except Exception:
            continue
    if not visible:
        raise BrowserAutomationError("No visible control matched that target.")
    if len(visible) != 1:
        raise BrowserAutomationError(
            f"That target matched {len(visible)} visible controls. Use a more specific label."
        )
    return visible[0]


def browser_health(connect: bool = True) -> dict:
    try:
        _playwright_factory()
    except BrowserAutomationError as exc:
        return {"success": False, "installed": False, "connected": False, "error": str(exc)}
    if not connect:
        return {
            "success": True,
            "installed": True,
            "connected": False,
            "message": "Playwright is ready and connects to Minin's managed browser when needed.",
        }
    try:
        with _connected_page() as (page, browser):
            return {
                "success": True,
                "installed": True,
                "connected": True,
                "browser_version": browser.version,
                "url": page.url,
                "title": page.title(),
                "page_count": sum(len(context.pages) for context in browser.contexts),
                "cdp_url": CDP_URL,
            }
    except BrowserAutomationError as exc:
        return {"success": False, "installed": True, "connected": False, "cdp_url": CDP_URL, "error": str(exc)}


def inspect_browser_page(expected_page_title: str | None = None) -> dict:
    """Return a broad, live inventory of visible interactive DOM elements."""
    with _connected_page(expected_page_title) as (page, _browser):
        controls = page.locator(
            "button, a, input, textarea, select, summary, [role], [onclick], "
            "[tabindex]:not([tabindex='-1']), [contenteditable='true'], [data-testid]"
        ).evaluate_all(
            """els => {
                const seen = new Set();
                return els.filter(el => {
                    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
                    const visible = r.width > 0 && r.height > 0 &&
                        s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity || 1) > 0;
                    if (!visible || seen.has(el)) return false;
                    seen.add(el); return true;
                }).map(el => {
                    const tag = el.tagName.toLowerCase();
                    const type = (el.getAttribute('type') || '').toLowerCase();
                    const label = el.getAttribute('aria-label') || el.getAttribute('placeholder') ||
                        el.getAttribute('title') || el.getAttribute('name') || '';
                    const text = (el.innerText || el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 120);
                    const r = el.getBoundingClientRect();
                    return {
                        tag, role: el.getAttribute('role') || '',
                        type: type === 'password' ? 'password' : type,
                        label: label.slice(0, 120), text,
                        href: tag === 'a' ? (el.href || '').slice(0, 300) : '',
                        testid: (el.getAttribute('data-testid') || '').slice(0, 100),
                        automation_id: (el.id || '').slice(0, 100),
                        enabled: !el.disabled && el.getAttribute('aria-disabled') !== 'true',
                        rectangle: {left: Math.round(r.left), top: Math.round(r.top),
                            right: Math.round(r.right), bottom: Math.round(r.bottom)}
                    };
                }).filter(item => item.type !== 'password' &&
                    !/(password|passcode|otp|security code|credit.?card|card.?number|cvv|cvc|secret|token)/i.test(item.label));
            }"""
        )
        return {
            "success": True, "url": page.url, "title": page.title(),
            "controls": controls, "count": len(controls),
            "message": "Live visible-element inventory. Targeted actions search the current page independently and are not limited to this inventory."
        }


def press_browser_key(key: str, expected_page_title: str | None = None) -> dict:
    allowed = {
        "TAB": "Tab", "ESC": "Escape", "UP": "ArrowUp", "DOWN": "ArrowDown",
        "LEFT": "ArrowLeft", "RIGHT": "ArrowRight", "HOME": "Home", "END": "End",
        "BACKSPACE": "Backspace", "SPACE": "Space", "PAGEUP": "PageUp", "PAGEDOWN": "PageDown",
    }
    value = str(key or "").upper()
    if value not in allowed:
        raise ValueError("That browser key is not allowed.")
    with _connected_page(expected_page_title) as (page, _browser):
        page.keyboard.press(allowed[value])
        return {
            "success": True,
            "action_performed": True,
            "verified": False,
            "action": "press_key",
            "key": value,
            "message": "The key was sent to the selected page; inspect the page to verify its effect.",
        }



def scroll_browser_page(direction: str, amount: int = 640, expected_page_title: str | None = None) -> dict:
    """Scroll the selected page and verify that its scroll position changed."""
    value = str(direction or "").casefold()
    if value not in {"up", "down"}:
        raise ValueError("Scroll direction must be up or down.")
    try:
        distance = max(100, min(int(amount), 2000))
    except (TypeError, ValueError):
        raise ValueError("Scroll amount must be a number between 100 and 2000.")
    with _connected_page(expected_page_title) as (page, _browser):
        before = page.evaluate("() => ({x: window.scrollX, y: window.scrollY})")
        page.mouse.wheel(0, -distance if value == "up" else distance)
        page.wait_for_timeout(180)
        after = page.evaluate("() => ({x: window.scrollX, y: window.scrollY})")
        changed = before != after
        return {
            "success": True, "action_performed": True, "verified": changed,
            "direction": value, "before": before, "after": after,
            "message": "Page scroll position changed." if changed else "Scroll was sent; the page may already be at its scroll boundary."
        }


def navigate_browser(url: str) -> dict:
    target = validate_http_url(url)
    with _connected_page() as (page, _browser):
        response = page.goto(target, wait_until="domcontentloaded", timeout=15000)
        page.wait_for_load_state("domcontentloaded", timeout=5000)
        return {
            "success": True,
            "verified": bool(page.url and page.url != "about:blank"),
            "requested_url": target,
            "url": page.url,
            "title": page.title(),
            "http_status": response.status if response else None,
            "message": "The browser navigated and the resulting page URL was read back.",
        }


def click_browser_element(
    target: str,
    by: str = "auto",
    role: str | None = None,
    expected_url: str | None = None,
    expected_text: str | None = None,
    expected_selector: str | None = None,
    important: bool = True,
    confirmed: bool = False,
    expected_page_title: str | None = None,
) -> dict:
    name = _target(target)
    if HIGH_IMPACT_RE.search(name) and confirmed is not True:
        return {
            "success": False, "action_performed": False, "verified": False,
            "requires_confirmation": True, "target": name,
            "message": "This browser control may send, delete, publish, purchase, or submit something. Confirm explicitly before clicking.",
        }
    with _connected_page(expected_page_title) as (page, _browser):
        before_url, before_title = page.url, page.title()
        control = _unique_visible(_locator(page, by, name, role))
        control.click(timeout=7000)
        result = verify_click_result(
            page, before_url, before_title,
            expected_url=expected_url,
            expected_text=expected_text,
            expected_selector=expected_selector,
        )
        return {
            "success": True,
            "action_performed": True,
            "verified": result["verified"],
            "important": bool(important),
            "target": name,
            "by": by,
            "before_url": before_url,
            "url": page.url,
            "verification": result["verification"],
            "message": "Click performed and result verified." if result["verified"] else result["verification"],
        }


def fill_browser_element(
    target: str,
    value: str,
    by: str = "label",
    role: str | None = None,
    expected_page_title: str | None = None,
) -> dict:
    name, text = _target(target), str(value)
    if len(text) > 10000:
        raise ValueError("Text entry is limited to 10,000 characters.")
    with _connected_page(expected_page_title) as (page, _browser):
        control = _unique_visible(_locator(page, by, name, role))
        metadata = control.evaluate(
            """el => ({
                type: (el.getAttribute('type') || '').toLowerCase(),
                name: el.getAttribute('name') || '',
                autocomplete: el.getAttribute('autocomplete') || '',
                label: el.getAttribute('aria-label') || '',
                placeholder: el.getAttribute('placeholder') || ''
            })"""
        )
        descriptor = " ".join(str(v) for v in metadata.values())
        if metadata.get("type") == "password" or SENSITIVE_RE.search(descriptor):
            raise BrowserAutomationError("For safety, the companion will not enter text into password, code, payment, or secret fields.")
        control.fill(text, timeout=7000)
        try:
            actual = control.input_value(timeout=2000)
        except Exception:
            actual = control.inner_text(timeout=2000)
        verified = actual == text
        return {
            "success": verified,
            "action_performed": True,
            "verified": verified,
            "target": name,
            "characters_entered": len(text),
            "message": "Text entry was verified by reading the field back." if verified else
                       "Text entry was attempted, but read-back did not match.",
        }


def research_web(query: str, max_sources: int = 5) -> dict:
    """Search public web pages and extract bounded visible text without logging in or submitting forms."""
    import ipaddress
    from urllib.parse import quote_plus, urlsplit

    term = str(query or "").strip()
    if not term or len(term) > 300:
        raise ValueError("Research query must contain 1–300 characters.")
    limit = max(1, min(int(max_sources or 5), 5))

    def is_public_host(host: str) -> bool:
        value = str(host or "").casefold().strip().rstrip(".")
        if not value or value == "localhost" or value.endswith((".localhost", ".local", ".internal")):
            return False
        try:
            return ipaddress.ip_address(value).is_global
        except ValueError:
            return "." in value and not any(ch.isspace() for ch in value)

    def route_guard(route):
        try:
            host = urlsplit(route.request.url).hostname or ""
            if is_public_host(host):
                route.continue_()
            else:
                route.abort()
        except Exception:
            route.abort()

    with _connected_page() as (active_page, _browser):
        # Research runs in a temporary tab so it never navigates the user's active page.
        page = active_page.context.new_page()
        page.route("**/*", route_guard)
        # DuckDuckGo's lightweight HTML result links are less brittle than
        # Google's changing result markup. Google and Bing remain fallbacks.
        page.goto("https://html.duckduckgo.com/html/?q=" + quote_plus(term), wait_until="domcontentloaded", timeout=15000)
        page.wait_for_timeout(700)
        candidates = page.locator("a.result__a").evaluate_all(
            """els => els.map(a => ({title: (a.innerText || '').trim(), url: a.href || ''}))
                .filter(x => x.title && x.url)"""
        )
        if not candidates:
            page.goto("https://www.google.com/search?q=" + quote_plus(term) + "&num=10", wait_until="domcontentloaded", timeout=15000)
            page.wait_for_timeout(900)
            candidates = page.locator("a:has(h3)").evaluate_all(
                """els => els.map(a => ({
                    title: (a.querySelector('h3')?.innerText || '').trim(),
                    url: a.href || ''
                })).filter(x => x.title && x.url)"""
            )
        if not candidates:
            page.goto("https://www.bing.com/search?q=" + quote_plus(term), wait_until="domcontentloaded", timeout=15000)
            page.wait_for_timeout(700)
            candidates = page.locator("li.b_algo h2 a").evaluate_all(
                """els => els.map(a => ({title: (a.innerText || '').trim(), url: a.href || ''}))
                    .filter(x => x.title && x.url)"""
            )
        sources = []
        seen = set()
        seen_domains = set()
        for item in candidates:
            raw_url = str(item.get("url") or "")
            try:
                parts = urlsplit(raw_url)
                host = (parts.hostname or "").lower()
                if parts.scheme not in {"http", "https"} or not is_public_host(host) or host.endswith("google.com"):
                    continue
                if any(block in host for block in ("accounts.google", "support.google", "policies.google")):
                    continue
                if raw_url in seen:
                    continue
                seen.add(raw_url)
            except ValueError:
                continue
            try:
                response = page.goto(raw_url, wait_until="domcontentloaded", timeout=12000)
                page.wait_for_timeout(500)
                current_url = page.url
                current_host = (urlsplit(current_url).hostname or "").lower()
                if not is_public_host(current_host) or current_host.endswith("google.com") or current_host in seen_domains:
                    continue
                data = page.evaluate(
                    """() => {
                        const title = document.title || '';
                        const body = document.body?.innerText || '';
                        return {title, text: body.replace(/\\n{3,}/g, '\\n\\n').trim().slice(0, 6500)};
                    }"""
                )
                text = str(data.get("text") or "").strip()
                title = str(data.get("title") or item.get("title") or "").strip()[:220]
                if len(text) < 250:
                    continue
                if re.search(r"\b(?:sign in to continue|log in to continue|enter your password|verify you are human)\b", text[:900], re.I):
                    continue
                seen_domains.add(current_host)
                sources.append({
                    "title": title,
                    "url": current_url,
                    "domain": current_host,
                    "text": text,
                    "http_status": response.status if response else None,
                })
                if len(sources) >= limit:
                    break
            except Exception:
                continue
        result = {
            "success": bool(sources),
            "query": term,
            "sources": sources,
            "count": len(sources),
            "message": f"Collected public page content from {len(sources)} website(s)." if sources else
                "The browser search did not return readable public pages. Check the browser session or try a narrower query.",
        }
        try:
            page.close()
        except Exception:
            pass
        return result
