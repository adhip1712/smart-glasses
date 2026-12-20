import unittest
from unittest.mock import patch

import capability_runtime as runtime


class CapabilityRuntimeTests(unittest.TestCase):
    @patch("capability_runtime.socket.getaddrinfo")
    def test_validate_read_only_adapter(self, dns):
        dns.return_value = [(None, None, None, None, ("93.184.216.34", 443))]
        adapter = runtime.validate_adapter({
            "id": "demo-weather",
            "name": "Demo weather",
            "base_url": "https://api.example.com",
            "allowed_hosts": ["api.example.com"],
            "path": "/v1/current",
            "params": {"city": "Bengaluru"},
            "method": "GET",
            "response_format": "json",
        })
        self.assertEqual(adapter["method"], "GET")
        self.assertEqual(adapter["allowed_hosts"], ["api.example.com"])

    @patch("capability_runtime.socket.getaddrinfo")
    def test_reject_private_network(self, dns):
        dns.return_value = [(None, None, None, None, ("127.0.0.1", 443))]
        with self.assertRaises(runtime.CapabilityRuntimeError):
            runtime.validate_adapter({
                "id": "local", "name": "Local", "base_url": "https://localhost",
                "allowed_hosts": ["localhost"], "path": "/",
            })

    @patch("capability_runtime.socket.getaddrinfo")
    def test_reject_write_methods(self, dns):
        dns.return_value = [(None, None, None, None, ("93.184.216.34", 443))]
        with self.assertRaises(runtime.CapabilityRuntimeError):
            runtime.validate_adapter({
                "id": "write", "name": "Write", "base_url": "https://api.example.com",
                "allowed_hosts": ["api.example.com"], "path": "/", "method": "POST",
            })


    @patch("capability_runtime._public_https_host", return_value=("api.example.com", "/openapi.json"))
    @patch("capability_runtime.urllib.request.build_opener")
    def test_openapi_import_generates_get_only_adapters(self, opener_factory, _host):
        import json
        import tempfile
        from pathlib import Path

        class FakeResponse:
            status = 200
            def __enter__(self): return self
            def __exit__(self, *args): return False
            def geturl(self): return "https://api.example.com/openapi.json"
            def read(self, size=-1):
                return json.dumps({
                    "openapi": "3.0.0",
                    "servers": [{"url": "https://api.example.com"}],
                    "paths": {
                        "/v1/weather": {"get": {"operationId": "getWeather", "summary": "Get weather"}},
                        "/v1/change": {"post": {"operationId": "changeWeather"}},
                    },
                }).encode()

        class FakeOpener:
            def open(self, request, timeout=0): return FakeResponse()

        opener_factory.return_value = FakeOpener()
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            with patch.object(runtime, "APP_ROOT", root), patch.object(runtime, "ADAPTERS_FILE", root / "adapters.json"):
                result = runtime.import_openapi("https://api.example.com/openapi.json")
                self.assertEqual(result["generated"], 1)
                self.assertEqual(result["skipped"], 1)
                self.assertEqual(result["adapters"][0]["method"], "GET")

    def test_review_queue_never_executes(self):
        with patch.object(runtime, "REVIEW_FILE", runtime.APP_ROOT / "test-review-queue.json"):
            result = runtime.import_review_queue([{
                "request_id": 17,
                "capability": {
                    "title": "Example package", "source": "github", "kind": "repository",
                    "url": "https://github.com/example/project",
                },
            }])
            self.assertTrue(result["success"])
            self.assertFalse(result["executed"])
            runtime.REVIEW_FILE.unlink(missing_ok=True)


    def test_api_credential_never_returns_secret(self):
        class FakeWinCred:
            CRED_TYPE_GENERIC = 1
            CRED_PERSIST_LOCAL_MACHINE = 2
            def __init__(self): self.items = {}
            def CredWrite(self, item, flags): self.items[item["TargetName"]] = item["CredentialBlob"]
            def CredRead(self, target, kind, flags):
                if target not in self.items: raise RuntimeError(1168)
                return {"CredentialBlob": self.items[target]}
            def CredDelete(self, target, kind, flags):
                if target not in self.items: raise RuntimeError(1168)
                del self.items[target]
        fake = FakeWinCred()
        with tempfile.TemporaryDirectory() as folder:
            from pathlib import Path
            adapters_path = Path(folder) / "adapters.json"
            adapters_path.write_text('[{"id":"demo-weather"}]', encoding="utf-8")
            with patch.object(runtime, "ADAPTERS_FILE", adapters_path), patch.object(runtime, "_win_credential_manager", return_value=fake):
                saved = runtime.save_api_credential("demo-weather", "secret-value", "header", "X-API-Key")
                listed = runtime._read_api_credential("demo-weather")
                summary = runtime.list_api_credentials()
                self.assertTrue(saved["stored"])
                self.assertEqual(listed["secret"], "secret-value")
                self.assertNotIn("secret-value", str(summary))
                self.assertTrue(summary["credentials"][0]["has_credential"])
                deleted = runtime.delete_api_credential("demo-weather")
                self.assertTrue(deleted["deleted"])
            return
            self.assertTrue(saved["stored"])
            self.assertEqual(listed["secret"], "secret-value")
            self.assertNotIn("secret-value", str(summary))
            self.assertTrue(summary["credentials"][0]["has_credential"])
            deleted = runtime.delete_api_credential("demo-weather")
            self.assertTrue(deleted["deleted"])

    def test_reject_reserved_credential_header(self):
        class FakeWinCred:
            CRED_TYPE_GENERIC = 1
            CRED_PERSIST_LOCAL_MACHINE = 2
        with patch.object(runtime, "_win_credential_manager", return_value=FakeWinCred()):
            with self.assertRaises(runtime.CapabilityRuntimeError):
                runtime.save_api_credential("demo-weather", "secret", "header", "Host")

    def test_reject_invalid_credential_id(self):
        with self.assertRaises(runtime.CapabilityRuntimeError):
            runtime.save_api_credential("../bad", "secret")


    @patch("capability_runtime._record_adapter_health")
    @patch("capability_runtime._public_https_host", return_value=("api.example.com", "/"))
    @patch("capability_runtime.urllib.request.build_opener")
    def test_run_adapter_injects_local_bearer_without_echoing_it(self, opener_factory, _host, _health):
        import json
        import tempfile
        from pathlib import Path
        captured = {}
        class FakeResponse:
            status = 200
            def __enter__(self): return self
            def __exit__(self, *args): return False
            def geturl(self): return "https://api.example.com/v1/status"
            def read(self, size=-1): return b'{"ok":true}'
        class FakeOpener:
            def open(self, request, timeout=0):
                captured["authorization"] = request.get_header("Authorization")
                return FakeResponse()
        opener_factory.return_value = FakeOpener()
        adapter = {
            "id": "demo-weather", "name": "Demo", "method": "GET",
            "base_url": "https://api.example.com", "allowed_hosts": ["api.example.com"],
            "path": "/v1/status", "params": {}, "response_format": "json",
        }
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            adapters_file = root / "adapters.json"
            adapters_file.write_text(json.dumps([adapter]), encoding="utf-8")
            with patch.object(runtime, "ADAPTERS_FILE", adapters_file), \
                 patch.object(runtime, "_read_api_credential", return_value={
                     "auth_type": "bearer", "header_name": "Authorization", "secret": "never-return-this"
                 }):
                result = runtime.run_adapter("demo-weather", True)
        self.assertEqual(captured["authorization"], "Bearer never-return-this")
        self.assertTrue(result["success"])
        self.assertNotIn("never-return-this", str(result))


if __name__ == "__main__":
    unittest.main()
