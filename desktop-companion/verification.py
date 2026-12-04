"""Observable postcondition checks for browser and desktop actions."""
from __future__ import annotations


def verify_click_result(
    page,
    before_url: str,
    before_title: str,
    expected_url: str | None = None,
    expected_text: str | None = None,
    expected_selector: str | None = None,
    timeout_ms: int = 5000,
) -> dict:
    """Verify a click only when a requested or observable postcondition is met."""
    if expected_url:
        expected = str(expected_url).strip()
        try:
            page.wait_for_url(expected, timeout=timeout_ms)
            return {"verified": True, "verification": "The expected URL was reached."}
        except Exception:
            from urllib.parse import urlsplit
            actual = page.url
            try:
                wanted, reached = urlsplit(expected), urlsplit(actual)
                wanted_host = (wanted.hostname or "").lower().removeprefix("www.")
                reached_host = (reached.hostname or "").lower().removeprefix("www.")
                wanted_path = wanted.path.rstrip("/") or "/"
                reached_path = reached.path.rstrip("/") or "/"
                if wanted_host and wanted_host == reached_host and wanted_path == reached_path:
                    return {"verified": True, "verification": "The expected URL was reached; the destination normalized its www host."}
            except ValueError:
                pass
            return {"verified": False, "verification": "The click changed the page, but the expected URL was not reached. Current URL: " + actual[:300]}
    if expected_text:
        page.get_by_text(str(expected_text), exact=False).first.wait_for(
            state="visible", timeout=timeout_ms
        )
        return {"verified": True, "verification": "The expected text became visible."}
    if expected_selector:
        page.locator(str(expected_selector)).first.wait_for(
            state="visible", timeout=timeout_ms
        )
        return {"verified": True, "verification": "The expected element became visible."}
    page.wait_for_timeout(300)
    after_url, after_title = page.url, page.title()
    if after_url != before_url:
        return {"verified": True, "verification": "The page URL changed after the click."}
    if after_title != before_title:
        return {"verified": True, "verification": "The page title changed after the click."}
    return {
        "verified": False,
        "verification": "The click completed, but no observable result was detected. Inspect the page before continuing.",
    }
