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


if __name__ == "__main__":
    unittest.main()
