import json
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from unittest.mock import patch

import companion


class ChromeProfileRouteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), companion.Handler)
        cls.server.daemon_threads = True
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base_url = "http://127.0.0.1:" + str(cls.server.server_address[1])
        cls.origin = next(iter(companion.ORIGINS))

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)

    def post(self, path, body):
        request = urllib.request.Request(
            self.base_url + path,
            data=json.dumps(body).encode("utf-8"),
            headers={"Origin": self.origin, "Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=4) as response:
                return response.status, json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as error:
            try:
                return error.code, json.loads(error.read().decode("utf-8"))
            finally:
                error.close()

    @patch.object(
        companion,
        "set_user_chrome_profile",
        return_value={"success": True, "profile_directory": "Profile 2", "profile_name": "Study"},
    )
    def test_profile_route_saves_a_discovered_profile(self, save_profile):
        status, payload = self.post("/browser/profile", {"profile_directory": "Profile 2"})
        self.assertEqual(status, 200)
        self.assertTrue(payload["success"])
        save_profile.assert_called_once_with("Profile 2")

    @patch.object(
        companion,
        "set_user_chrome_profile",
        side_effect=ValueError("Choose one of the available Chrome profiles."),
    )
    def test_profile_route_rejects_unknown_profile(self, save_profile):
        status, payload = self.post("/browser/profile", {"profile_directory": "C:\\not-a-profile"})
        self.assertEqual(status, 400)
        self.assertFalse(payload["success"])
        save_profile.assert_called_once_with("C:\\not-a-profile")


    @patch.object(
        companion,
        "set_chrome_profile_exception",
        return_value={"success": True, "domain": "youtube.com", "profile_directory": "Profile 2", "profile_name": "Study"},
    )
    def test_site_exception_route_saves_profile_mapping(self, save_exception):
        status, payload = self.post("/browser/profile-exception", {
            "domain": "youtube.com", "profile_directory": "Profile 2",
        })
        self.assertEqual(status, 200)
        self.assertTrue(payload["success"])
        save_exception.assert_called_once_with("youtube.com", "Profile 2")

    @patch.object(
        companion,
        "remove_chrome_profile_exception",
        return_value={"success": True, "domain": "youtube.com", "removed": True},
    )
    def test_site_exception_route_removes_mapping(self, remove_exception):
        status, payload = self.post("/browser/profile-exception", {"domain": "youtube.com", "remove": True})
        self.assertEqual(status, 200)
        self.assertTrue(payload["removed"])
        remove_exception.assert_called_once_with("youtube.com")


if __name__ == "__main__":
    unittest.main()
