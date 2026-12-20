"""Regression tests for the embedded Windows companion HTTP contract."""
import json
import threading
import unittest
from http.server import ThreadingHTTPServer
from types import SimpleNamespace
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from unittest.mock import patch

import companion
import ui_automation


class FakeControl:
    def __init__(self, name, control_type):
        self.element_info = SimpleNamespace(name=name, control_type=control_type, automation_id="")
        self.hovered = False
        self.clicked = False

    def is_visible(self):
        return True

    def is_enabled(self):
        return True

    def move_mouse_input(self):
        self.hovered = True

    def click_input(self):
        self.clicked = True


class FakeRect:
    def __init__(self, left, top, right, bottom):
        self.left, self.top, self.right, self.bottom = left, top, right, bottom

    def width(self):
        return self.right - self.left

    def height(self):
        return self.bottom - self.top


class FakeWindow:
    def __init__(self, handle, title, process_id, controls):
        self.handle = handle
        self._title = title
        self.element_info = SimpleNamespace(process_id=process_id)
        self._controls = controls

    def window_text(self):
        return self._title

    def descendants(self):
        return self._controls

    def restore(self):
        self.restored = True

    def set_focus(self):
        self.focused = True

    def is_visible(self):
        return True

    def rectangle(self):
        return FakeRect(10, 20, 1010, 820)


class WebsiteInspectRouteTests(unittest.TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), companion.Handler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.origin = next(iter(companion.ORIGINS))
        self.base_url = "http://127.0.0.1:" + str(self.server.server_address[1])

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def request(self, method, path, payload=None):
        body = json.dumps(payload or {}).encode("utf-8") if method == "POST" else None
        request = Request(
            self.base_url + path,
            data=body,
            headers={"Origin": self.origin, "Content-Type": "application/json"},
            method=method,
        )
        try:
            with urlopen(request, timeout=3) as response:
                return response.status, json.loads(response.read().decode("utf-8"))
        except HTTPError as response:
            # urllib raises for expected non-2xx API responses (409, 503, etc.).
            # The route contract tests need to inspect both status and JSON body.
            return response.code, json.loads(response.read().decode("utf-8"))

    def test_post_website_inspect_accepts_exact_window_id(self):
        expected = {"success": True, "window_id": "123", "title": "Chess.com", "visible_text": [], "controls": []}
        with patch.object(companion, "inspect_active_website", return_value=expected) as inspect:
            status, result = self.request("POST", "/website/inspect", {"window_id": "123"})
        self.assertEqual(status, 200)
        self.assertEqual(result, expected)
        inspect.assert_called_once_with("123")

    def test_get_website_inspect_keeps_active_window_behavior(self):
        expected = {"success": True, "window_id": "123", "title": "Chess.com", "visible_text": [], "controls": []}
        with patch.object(companion, "inspect_active_website", return_value=expected) as inspect:
            status, result = self.request("GET", "/website/inspect")
        self.assertEqual(status, 200)
        self.assertEqual(result, expected)
        inspect.assert_called_once_with()

    def test_website_activate_passes_exact_window_id(self):
        expected = {"success": True, "window_id": "123", "tab_title": "Chess.com"}
        with patch.object(companion, "activate_browser_tab", return_value=expected) as activate:
            status, result = self.request("POST", "/website/activate", {"domain": "chess.com", "window_id": "123"})
        self.assertEqual(status, 200)
        self.assertEqual(result, expected)
        activate.assert_called_once_with("chess.com", None, "123", None)

    def test_ui_hover_point_route_uses_exact_window_and_coordinates(self):
        expected = {"success": True, "window_id": "123", "x": 0.5, "y": 0.3, "action": "hover_point"}
        with patch.object(companion, "hover_window_point", return_value=expected) as hover:
            status, result = self.request("POST", "/ui/hover-point", {"window_id": "123", "x": 0.5, "y": 0.3})
        self.assertEqual(status, 200)
        self.assertEqual(result, expected)
        hover.assert_called_once_with("123", 0.5, 0.3)


    def test_browser_inspect_starts_managed_playwright_when_idle(self):
        expected = {"success": True, "url": "https://example.com", "controls": []}
        with patch.object(companion, "browser_session_status", return_value={"connected": True}) as session, \
             patch.object(companion, "inspect_browser_page", return_value=expected) as inspect:
            status, result = self.request("GET", "/browser/inspect")
        self.assertEqual(status, 200)
        self.assertEqual(result["automation_mode"], "playwright")
        self.assertEqual(result["message"], "Connected to Minin's managed Playwright browser.")
        session.assert_called_once_with(allow_launch=True)
        inspect.assert_called_once_with()

    def test_browser_inspect_uses_existing_managed_playwright_session(self):
        expected = {"success": True, "url": "https://example.com", "controls": []}
        with patch.object(companion, "browser_session_status", return_value={"connected": True}) as session, \
             patch.object(companion, "inspect_browser_page", return_value=expected) as inspect:
            status, result = self.request("GET", "/browser/inspect")
        self.assertEqual(status, 200)
        self.assertEqual(result["automation_mode"], "playwright")
        session.assert_called_once_with(allow_launch=True)
        inspect.assert_called_once_with()

    def test_browser_inspect_reports_managed_browser_start_failure(self):
        expected = {"connected": False, "error": "Managed browser could not start."}
        with patch.object(companion, "browser_session_status", return_value=expected) as session, \
             patch.object(companion, "inspect_browser_page") as inspect:
            status, result = self.request("GET", "/browser/inspect")
        self.assertEqual(status, 503)
        self.assertFalse(result["success"])
        self.assertEqual(result["error"], "Managed browser could not start.")
        session.assert_called_once_with(allow_launch=True)
        inspect.assert_not_called()


class FakeTab:
    def __init__(self, title):
        self._title = title
        self.selected = False

    def window_text(self):
        return self._title

    def select(self):
        self.selected = True

    def click_input(self):
        self.selected = True


class FakeBrowserWindow:
    def __init__(self, handle, title, tabs):
        self.handle = handle
        self._title = title
        self._tabs = tabs
        self.focused = False
        self.restored = False

    def window_text(self):
        return self._title

    def descendants(self, control_type=None):
        return self._tabs if control_type == "TabItem" else []

    def restore(self):
        self.restored = True

    def set_focus(self):
        self.focused = True


class ExplicitWebsiteWindowInspectionTests(unittest.TestCase):
    def test_inspects_requested_window_without_relying_on_foreground(self):
        window = FakeWindow(
            123,
            "Chess.com - Google Chrome",
            456,
            [FakeControl("Play Coach", "Text"), FakeControl("Play Coach", "Button")],
        )
        with patch.object(ui_automation, "_windows", return_value=[window]), patch("psutil.Process") as process:
            process.return_value.name.return_value = "chrome.exe"
            result = ui_automation.inspect_active_website("123")
        self.assertTrue(result["success"])
        self.assertEqual(result["window_id"], "123")
        self.assertEqual(result["title"], "Chess.com - Google Chrome")
        self.assertIn("Play Coach", result["visible_text"])
        self.assertTrue(any(item["name"] == "Play Coach" and item["control_type"] == "Button" for item in result["controls"]))

    def test_missing_requested_window_returns_clear_error(self):
        with patch.object(ui_automation, "_windows", return_value=[]):
            result = ui_automation.inspect_active_website("999")
        self.assertFalse(result["success"])
        self.assertIn("no longer available", result["error"].lower())

    def test_invalid_window_id_is_rejected(self):
        result = ui_automation.inspect_active_website("not-a-window")
        self.assertFalse(result["success"])
        self.assertIn("window_id", result["error"])

    def test_activation_stays_inside_the_requested_browser_window(self):
        first_tab, second_tab = FakeTab("Chess.com"), FakeTab("Chess.com")
        first = FakeBrowserWindow(100, "Google Chrome", [first_tab])
        second = FakeBrowserWindow(200, "Google Chrome", [second_tab])
        with patch.object(ui_automation, "_windows", return_value=[first, second]), patch("time.sleep"):
            result = ui_automation.activate_browser_tab("chess.com", window_id="100")
        self.assertTrue(result["success"])
        self.assertEqual(result["window_id"], "100")
        self.assertTrue(first.focused)
        self.assertTrue(first_tab.selected)
        self.assertFalse(second.focused)
        self.assertFalse(second_tab.selected)

    def test_activation_reports_missing_requested_window(self):
        with patch.object(ui_automation, "_windows", return_value=[]):
            result = ui_automation.activate_browser_tab("chess.com", window_id="999")
        self.assertFalse(result["success"])
        self.assertIn("no longer available", result["error"].lower())

    def test_hover_moves_pointer_over_exact_control_without_clicking(self):
        control = FakeControl("Play", "Hyperlink")
        window = FakeWindow(123, "Chess.com - Google Chrome", 456, [control])
        with patch.object(ui_automation, "_window", return_value=window), patch.object(
            ui_automation, "_foreground_root_handle", return_value=123
        ), patch("time.sleep"):
            result = ui_automation.perform_action({
                "window_id": "123",
                "action": "hover",
                "control_name": "Play",
                "control_type": "Hyperlink",
            })
        self.assertTrue(result["success"])
        self.assertEqual(result["action"], "hover")
        self.assertTrue(control.hovered)
        self.assertFalse(control.clicked)

    def test_hover_point_moves_pointer_without_mouse_click(self):
        window = FakeWindow(123, "Chess.com - Google Chrome", 456, [])
        with patch.object(ui_automation, "_window", return_value=window), patch.object(
            ui_automation, "_foreground_root_handle", return_value=123
        ), patch("ctypes.windll") as windll, patch("time.sleep"):
            result = ui_automation.hover_window_point("123", 0.5, 0.5)
        self.assertTrue(result["success"])
        self.assertEqual(result["action"], "hover_point")
        windll.user32.SetCursorPos.assert_called_once_with(510, 420)
        windll.user32.mouse_event.assert_not_called()

    def test_hover_point_rejects_browser_chrome_coordinates(self):
        with self.assertRaises(ValueError):
            ui_automation.hover_window_point("123", 0.5, 0.02)


if __name__ == "__main__":
    unittest.main()
