import base64

from backend import social_auth_api as oauth


def _state(origin: str) -> str:
    encoded = base64.urlsafe_b64encode(origin.encode()).decode().rstrip("=")
    return "opaque-state." + encoded


def test_social_login_returns_to_minin_web_origin():
    assert oauth.safe_frontend_origin("https://minin-smart.vercel.app") == "https://minin-smart.vercel.app"


def test_known_minin_alias_is_allowed():
    assert oauth.safe_frontend_origin("https://heyminin.vercel.app") == "https://heyminin.vercel.app"


def test_render_backend_is_never_used_as_frontend():
    assert oauth.safe_frontend_origin("https://visionary-nexus-api-dyky.onrender.com") == oauth.DEFAULT_FRONTEND


def test_render_origin_is_not_added_from_environment(monkeypatch):
    monkeypatch.setattr(oauth, "FRONT", "https://visionary-nexus-api-dyky.onrender.com")
    monkeypatch.setattr(oauth, "BACK", "https://visionary-nexus-api-dyky.onrender.com")
    monkeypatch.setenv("OAUTH_ALLOWED_FRONTEND_ORIGINS", "https://visionary-nexus-api-dyky.onrender.com")
    assert "https://visionary-nexus-api-dyky.onrender.com" not in oauth.allowed_frontend_origins()
    assert oauth.safe_frontend_origin("https://visionary-nexus-api-dyky.onrender.com") == oauth.DEFAULT_FRONTEND


def test_invalid_configured_fallback_uses_minin(monkeypatch):
    monkeypatch.setattr(oauth, "FRONT", "https://visionary-nexus-api-dyky.onrender.com")
    monkeypatch.setattr(oauth, "BACK", "https://visionary-nexus-api-dyky.onrender.com")
    assert oauth.safe_frontend_origin("https://untrusted.example") == oauth.DEFAULT_FRONTEND
    assert oauth.frontend_origin_from_state("") == oauth.DEFAULT_FRONTEND


def test_untrusted_origin_is_rejected():
    assert oauth.safe_frontend_origin("https://attacker.example") == oauth.DEFAULT_FRONTEND


def test_local_development_origin_is_allowed():
    assert oauth.safe_frontend_origin("http://localhost:8443") == "http://localhost:8443"


def test_desktop_protocol_is_preserved():
    assert oauth.safe_frontend_origin("visionary-nexus://auth") == "visionary-nexus://auth"


def test_signed_oauth_state_restores_minin_origin():
    assert oauth.frontend_origin_from_state(_state("https://minin-smart.vercel.app")) == "https://minin-smart.vercel.app"


def test_oauth_state_cannot_restore_render_backend_as_frontend():
    assert oauth.frontend_origin_from_state(_state("https://visionary-nexus-api-dyky.onrender.com")) == oauth.DEFAULT_FRONTEND
