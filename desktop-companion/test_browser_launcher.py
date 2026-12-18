import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import browser_launcher


class ChromeProfileSelectionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.user_data = self.root / "Chrome" / "User Data"
        (self.user_data / "Default").mkdir(parents=True)
        (self.user_data / "Profile 2").mkdir(parents=True)
        state = {"profile": {"last_used": "Profile 2", "info_cache": {
            "Default": {"name": "Main"}, "Profile 2": {"name": "Study"},
        }}}
        (self.user_data / "Local State").write_text(json.dumps(state), encoding="utf-8")
        self.settings_file = self.root / "VisionaryNexus" / "ChromeProfileSettings.json"
        self.user_data_patch = patch.object(browser_launcher, "_chrome_user_data_dir", return_value=self.user_data)
        self.settings_patch = patch.object(browser_launcher, "_PROFILE_SETTINGS", self.settings_file)
        self.user_data_patch.start()
        self.settings_patch.start()

    def tearDown(self):
        self.settings_patch.stop()
        self.user_data_patch.stop()
        self.temp.cleanup()

    def test_last_used_profile_is_initial_selection(self):
        result = browser_launcher.discover_chrome_profiles()
        self.assertEqual(result["preferred_profile_directory"], "Profile 2")
        self.assertEqual([item["directory"] for item in result["profiles"] if item["selected"]], ["Profile 2"])

    def test_explicit_selection_persists_and_overrides_last_used(self):
        saved = browser_launcher.set_user_chrome_profile("Default")
        self.assertTrue(saved["success"])
        self.assertEqual(saved["profile_directory"], "Default")
        result = browser_launcher.discover_chrome_profiles()
        self.assertEqual(result["preferred_profile_directory"], "Default")
        self.assertEqual([item["directory"] for item in result["profiles"] if item["selected"]], ["Default"])

    def test_unknown_profile_is_rejected(self):
        with self.assertRaises(ValueError):
            browser_launcher.set_user_chrome_profile("C:\\not-a-profile")


    def test_site_exception_is_saved_and_uses_selected_profile(self):
        saved = browser_launcher.set_chrome_profile_exception("www.youtube.com", "Profile 2")
        self.assertTrue(saved["success"])
        self.assertEqual(saved["domain"], "youtube.com")
        inventory = browser_launcher.discover_chrome_profiles()
        self.assertEqual(inventory["site_exceptions"], [{
            "domain": "youtube.com",
            "profile_directory": "Profile 2",
            "profile_name": "Study",
        }])
        with patch.object(browser_launcher, "_candidates", return_value=[("C:/Chrome/chrome.exe", "Google Chrome")]), \
             patch.object(browser_launcher.subprocess, "Popen") as launch, \
             patch.object(browser_launcher, "_foreground_chrome_window", return_value="1234"):
            result = browser_launcher.open_in_user_chrome("https://www.youtube.com/")
        self.assertEqual(result["profile_directory"], "Profile 2")
        self.assertEqual(result["matched_exception"], "youtube.com")
        self.assertEqual(result["window_id"], "1234")
        self.assertIn("--new-window", launch.call_args.args[0])
        self.assertIn("--profile-directory=Profile 2", launch.call_args.args[0])

    def test_removing_site_exception_preserves_default_profile(self):
        browser_launcher.set_user_chrome_profile("Default")
        browser_launcher.set_chrome_profile_exception("youtube.com", "Profile 2")
        removed = browser_launcher.remove_chrome_profile_exception("youtube.com")
        self.assertTrue(removed["removed"])
        inventory = browser_launcher.discover_chrome_profiles()
        self.assertEqual(inventory["preferred_profile_directory"], "Default")
        self.assertEqual(inventory["site_exceptions"], [])

    def test_site_exception_rejects_unknown_profile_and_invalid_domain(self):
        with self.assertRaises(ValueError):
            browser_launcher.set_chrome_profile_exception("youtube.com", "C:\\not-a-profile")
        with self.assertRaises(ValueError):
            browser_launcher.set_chrome_profile_exception("not a domain", "Default")


if __name__ == "__main__":
    unittest.main()
