"""Unit tests for Playwright browser routing and post-action verification."""
import unittest
from contextlib import contextmanager
from unittest.mock import patch

import browser_engine
from verification import verify_click_result


class FakeLocator:
    def __init__(self, page=None, metadata=None):
        self.page = page
        self.metadata = metadata or {"type": "text", "name": "query", "autocomplete": "", "label": "Search", "placeholder": ""}
        self.value = ""
        self.first = self

    def count(self):
        return 1

    def nth(self, _index):
        return self

    def is_visible(self):
        return True

    def click(self, **_kwargs):
        if self.page:
            self.page.url = "https://example.com/after"

    def evaluate(self, _script):
        return self.metadata

    def fill(self, value, **_kwargs):
        self.value = value

    def input_value(self, **_kwargs):
        return self.value

    def inner_text(self, **_kwargs):
        return self.value

    def wait_for(self, **_kwargs):
        return None


class FakePage:
    def __init__(self, locator=None):
        self.url = "https://example.com/before"
        self._title = "Before"
        self._locator = locator or FakeLocator(self)

    def title(self):
        return self._title

    def get_by_label(self, *_args, **_kwargs):
        return self._locator

    def get_by_text(self, *_args, **_kwargs):
        return self._locator

    def get_by_role(self, *_args, **_kwargs):
        return self._locator

    def get_by_placeholder(self, *_args, **_kwargs):
        return self._locator

    def get_by_alt_text(self, *_args, **_kwargs):
        return self._locator

    def get_by_test_id(self, *_args, **_kwargs):
        return self._locator

    def locator(self, *_args, **_kwargs):
        return self._locator

    def wait_for_timeout(self, _ms):
        return None

    def wait_for_url(self, expected, **_kwargs):
        if expected != self.url:
            raise TimeoutError("URL did not match")


class BrowserEngineTests(unittest.TestCase):
    def test_http_and_https_urls_are_allowed(self):
        self.assertEqual(browser_engine.validate_http_url("https://example.com"), "https://example.com")
        self.assertEqual(browser_engine.validate_http_url("http://localhost:8080/path"), "http://localhost:8080/path")

    def test_non_http_schemes_and_embedded_credentials_are_rejected(self):
        for value in ("javascript:alert(1)", "file:///C:/secret.txt", "https://user:pass@example.com"):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    browser_engine.validate_http_url(value)

    def test_invalid_port_is_rejected(self):
        with self.assertRaises(ValueError):
            browser_engine.validate_http_url("https://example.com:bad")

    def test_remote_cdp_hosts_are_rejected(self):
        with patch.object(browser_engine, "CDP_URL", "https://example.com:9222"):
            with self.assertRaises(browser_engine.BrowserAutomationError):
                browser_engine._validate_cdp_url()

    def test_blank_target_is_rejected(self):
        with self.assertRaises(ValueError):
            browser_engine._target(" ")

    def test_high_impact_click_requires_confirmation_before_browser_connection(self):
        with patch.object(browser_engine, "_connected_page") as connect:
            result = browser_engine.click_browser_element("Send", by="role", role="button")
        connect.assert_not_called()
        self.assertTrue(result["requires_confirmation"])
        self.assertFalse(result["action_performed"])

    def test_string_confirmation_is_not_accepted(self):
        with patch.object(browser_engine, "_connected_page") as connect:
            result = browser_engine.click_browser_element("Delete", by="role", role="button", confirmed="true")
        connect.assert_not_called()
        self.assertTrue(result["requires_confirmation"])

    def test_click_is_verified_when_url_changes(self):
        page = FakePage()
        @contextmanager
        def connected(_expected_title=None):
            yield page, object()
        with patch.object(browser_engine, "_connected_page", connected):
            result = browser_engine.click_browser_element("Open", by="text")
        self.assertTrue(result["action_performed"])
        self.assertTrue(result["verified"])

    def test_click_is_not_reported_verified_without_observable_result(self):
        page = FakePage()
        page._locator.click = lambda **_kwargs: None
        @contextmanager
        def connected(_expected_title=None):
            yield page, object()
        with patch.object(browser_engine, "_connected_page", connected):
            result = browser_engine.click_browser_element("Open", by="text")
        self.assertTrue(result["action_performed"])
        self.assertFalse(result["verified"])

    def test_confirmed_high_impact_click_can_proceed(self):
        page = FakePage()
        @contextmanager
        def connected(_expected_title=None):
            yield page, object()
        with patch.object(browser_engine, "_connected_page", connected):
            result = browser_engine.click_browser_element("Send", by="role", role="button", confirmed=True)
        self.assertTrue(result["action_performed"])

    def test_fill_verifies_value_readback(self):
        page = FakePage()
        @contextmanager
        def connected(_expected_title=None):
            yield page, object()
        with patch.object(browser_engine, "_connected_page", connected):
            result = browser_engine.fill_browser_element("Search", "hello", by="label")
        self.assertTrue(result["success"])
        self.assertTrue(result["verified"])

    def test_password_field_is_never_filled(self):
        locator = FakeLocator(metadata={"type": "password", "name": "password", "autocomplete": "current-password", "label": "Password", "placeholder": ""})
        page = FakePage(locator)
        @contextmanager
        def connected(_expected_title=None):
            yield page, object()
        with patch.object(browser_engine, "_connected_page", connected):
            with self.assertRaises(browser_engine.BrowserAutomationError):
                browser_engine.fill_browser_element("Password", "not-a-real-secret", by="label")

    def test_payment_and_token_fields_are_blocked(self):
        for label in ("Credit card number", "API token", "CVV"):
            with self.subTest(label=label):
                self.assertRegex(label, browser_engine.SENSITIVE_RE)

    def test_verification_accepts_expected_text(self):
        page = FakePage()
        result = verify_click_result(page, page.url, page.title(), expected_text="Welcome")
        self.assertTrue(result["verified"])


if __name__ == "__main__":
    unittest.main()
