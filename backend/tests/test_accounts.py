"""Account API regressions: sessions, CSRF, access separation, project limits."""
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.main import app
from app.database import Base, LoginSession, StoredProject, get_db, utc_timestamp
from app import account_security as security
from app.account_security import send_account_email as real_send_account_email

@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("CARUSEL_ACCOUNTS_ENABLED", "1")
    monkeypatch.delenv("CARUSEL_EMAIL_PROVIDER", raising=False)
    monkeypatch.delenv("CARUSEL_RESEND_API_KEY", raising=False)
    monkeypatch.delenv("CARUSEL_EMAIL_FROM", raising=False)
    monkeypatch.delenv("CARUSEL_ENV", raising=False)
    # Developer machines may export trusted origins for the local Vite proxy.
    # Tests must not inherit that deployment-specific allowlist.
    monkeypatch.delenv("CARUSEL_TRUSTED_ORIGINS", raising=False)
    monkeypatch.setenv("CARUSEL_SMTP_HOST", "localhost")
    monkeypatch.setenv("CARUSEL_SMTP_FROM", "hello@example.test")
    monkeypatch.setenv("CARUSEL_APP_PUBLIC_URL", "http://localhost:5173")
    MAILBOX.clear()
    monkeypatch.setattr(security, "send_account_email", lambda address, purpose, token: MAILBOX.append((address,purpose,token)))
    engine = create_engine("sqlite+pysqlite:///:memory:",
                           connect_args={"check_same_thread": False},
                           poolclass=StaticPool)
    Base.metadata.create_all(engine)

    def override_db():
        with Session(engine, expire_on_commit=False) as session:
            yield session

    app.dependency_overrides[get_db] = override_db
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.clear()
        engine.dispose()

MAILBOX = []
PASSWORD = "A-good-passphrase-2026"

def register(client, email="alice@example.com"):
    original = len(MAILBOX)
    result = client.post("/api/v1/auth/register", json={"email":email,"password":PASSWORD})
    assert result.status_code == 202, result.text
    assert len(MAILBOX) == original + 1
    return client.post("/api/v1/auth/verify-email",json={"token":MAILBOX[-1][2]})

def csrf(client):
    return {"X-CSRF-Token": client.cookies.get("swipelab_csrf", "")}

def test_registration_normalizes_email_and_creates_free_account(client):
    response = register(client, "Alice@EXAMPLE.COM")
    assert response.status_code == 200, response.text
    assert response.json()["email"] == "alice@example.com"
    assert response.json()["plan"] == "free"
    assert "swipelab_session=" in response.headers["set-cookie"]
    assert "httponly" in response.headers["set-cookie"].lower()
    current = client.get("/api/v1/auth/me")
    assert current.status_code == 200
    assert current.json()["id"] == response.json()["id"]

def test_duplicate_signup_and_bad_password_are_rejected(client):
    assert register(client).status_code == 200
    assert client.post("/api/v1/auth/register", json={"email":"ALICE@example.com","password":PASSWORD}).status_code == 202
    bad = client.post("/api/v1/auth/login",
                      json={"email": "alice@example.com", "password": "a"*15})
    assert bad.status_code == 401
    good = client.post("/api/v1/auth/login",
                       json={"email": "alice@example.com", "password": PASSWORD})
    assert good.status_code == 200

def test_csrf_is_required_to_modify_session_or_project(client):
    assert register(client).status_code == 200
    identifier = str(uuid4())
    missing = client.put(f"/api/v1/projects/{identifier}",
                         json={"draft": {"topic": "A", "slides": []}})
    assert missing.status_code == 403
    wrong = client.put(f"/api/v1/projects/{identifier}",
                       headers={"X-CSRF-Token": "wrong"},
                       json={"draft": {"topic": "A", "slides": []}})
    assert wrong.status_code == 403
    assert client.post("/api/v1/auth/logout").status_code == 403
    saved = client.put(f"/api/v1/projects/{identifier}", headers=csrf(client),
                       json={"draft": {"topic": "A", "slides": []}})
    assert saved.status_code == 200

def test_same_origin_only_for_state_mutations(client):
    blocked = client.post("/api/v1/auth/register",
                          headers={"Origin": "https://attacker.invalid"},
                          json={"email": "alice@example.com", "password": PASSWORD})
    assert blocked.status_code == 403
    accepted = client.post("/api/v1/auth/register",
                           headers={"Origin": "http://testserver"},
                           json={"email": "alice@example.com", "password": PASSWORD})
    assert accepted.status_code == 202

def test_owner_isolation_for_projects(client):
    with TestClient(app) as alice, TestClient(app) as bob:
        assert register(alice).status_code == 200
        assert register(bob, "bob@example.com").status_code == 200
        identifier = str(uuid4())
        payload = {"draft": {"topic": "Private Alice project", "slides": [
            {"id": "one", "title": "private", "image": "data:image/jpeg;base64,AA"}]}}
        assert alice.put(f"/api/v1/projects/{identifier}",
                         headers=csrf(alice), json=payload).status_code == 200
        assert alice.get(f"/api/v1/projects/{identifier}").json()["draft"] == payload["draft"]
        assert len(alice.get("/api/v1/projects").json()) == 1
        assert bob.get("/api/v1/projects").json() == []
        assert bob.get(f"/api/v1/projects/{identifier}").status_code == 404
        assert bob.put(f"/api/v1/projects/{identifier}",
                       headers=csrf(bob), json=payload).status_code == 404
        assert bob.delete(f"/api/v1/projects/{identifier}",
                          headers=csrf(bob)).status_code == 404
        assert alice.delete(f"/api/v1/projects/{identifier}",
                            headers=csrf(alice)).status_code == 204
        assert alice.get(f"/api/v1/projects/{identifier}").status_code == 404

def test_logout_revokes_session(client):
    assert register(client).status_code == 200
    token = client.cookies.get("swipelab_session")
    assert token
    assert client.post("/api/v1/auth/logout", headers=csrf(client)).status_code == 204
    assert client.get("/api/v1/auth/me").status_code == 401
    # A stolen old token cannot be used once revoked.
    client.cookies.set("swipelab_session", token, path="/api/v1")
    assert client.get("/api/v1/auth/me").status_code == 401

def test_projects_reject_oversized_or_malformed_payload(client):
    assert register(client).status_code == 200
    identifier = str(uuid4())
    assert client.put(f"/api/v1/projects/{identifier}", headers=csrf(client),
                      json={"draft": {"topic": "Hi", "slides": [None] * 31}}).status_code == 422
    assert client.put(f"/api/v1/projects/{identifier}", headers=csrf(client),
                      json={"draft": {"topic": "Hi", "slides": [], "blob": "A" * 4_600_000}}
                      ).status_code == 422
    assert client.put("/api/v1/projects/not-a-uuid", headers=csrf(client),
                      json={"draft": {"slides": []}}).status_code == 422

def test_unauthenticated_api_is_not_anonymous_project_store(client):
    assert client.get("/api/v1/projects").status_code == 401
    assert client.get("/api/v1/auth/me").status_code == 401

def test_session_expiry(client):
    assert register(client).status_code == 200
    db_gen = app.dependency_overrides[get_db]()
    session = next(db_gen)
    try:
        token = session.scalar(select(LoginSession))
        token.expires_at = utc_timestamp() - 1
        session.commit()
    finally:
        db_gen.close()
    assert client.get("/api/v1/auth/me").status_code == 401

def test_accounts_are_disabled_by_default_without_impacting_existing_app(monkeypatch):
    monkeypatch.delenv("CARUSEL_ACCOUNTS_ENABLED", raising=False)
    app.dependency_overrides.clear()
    with TestClient(app) as anonymous:
        assert anonymous.get("/api/v1/health").json() == {"status": "ok"}
        assert anonymous.get("/api/v1/auth/me").status_code == 503
        assert anonymous.get("/api/v1/projects").status_code == 503


def test_existing_anonymous_generator_survives(client):
    response = client.post("/api/v1/carousels/generate", json={
        "topic": "Hello world", "source_text": "One: Details of the thing.", "slide_count": 3,
    })
    assert response.status_code == 200

def test_account_features_hidden_until_explicit_local_enablement(client, monkeypatch):
    monkeypatch.setenv("CARUSEL_DATABASE_URL", "sqlite:///dev-test.db")
    assert client.get("/api/v1/features").json() == {"accounts_enabled": True}
    monkeypatch.setenv("CARUSEL_ENV", "production")
    assert client.get("/api/v1/features").json() == {"accounts_enabled": False}
    # Existing unit-test fixture injects a DB directly. Test the real guarded
    # dependency here so an accidental production rollout fails closed.
    override = app.dependency_overrides.pop(get_db)
    try:
        assert client.get("/api/v1/projects").status_code == 503
    finally:
        app.dependency_overrides[get_db] = override
    # The public rollout flag alone is intentionally insufficient. In production
    # we also require PostgreSQL, HTTPS origin, SMTP TLS and a rate-limit secret.
    # The complete positive/negative production matrix is tested separately.
    monkeypatch.setenv("CARUSEL_ACCOUNTS_PUBLIC_READY", "1")
    assert client.get("/api/v1/features").json() == {"accounts_enabled": False}
    monkeypatch.delenv("CARUSEL_ACCOUNTS_PUBLIC_READY", raising=False)
    monkeypatch.delenv("CARUSEL_ENV", raising=False)


def test_cloud_backup_precondition_prevents_silent_overwrite(client):
    assert register(client).status_code == 200
    identifier = str(uuid4())
    initial = {"draft": {"topic": "Original", "slides": []}}
    modified = {"draft": {"topic": "Danger: stale tab", "slides": []}}
    create_only = {**csrf(client), "If-None-Match": "*"}
    assert client.put(f"/api/v1/projects/{identifier}", headers=create_only,
                      json=initial).status_code == 200
    conflict = client.put(f"/api/v1/projects/{identifier}", headers=create_only,
                          json=modified)
    assert conflict.status_code == 412
    stored = client.get(f"/api/v1/projects/{identifier}")
    assert stored.status_code == 200
    assert stored.json()["draft"] == initial["draft"]


def test_create_only_precondition_cannot_leak_other_accounts_data(client):
    with TestClient(app) as alice, TestClient(app) as bob:
        assert register(alice).status_code == 200
        assert register(bob, "bob@example.com").status_code == 200
        identifier = str(uuid4())
        payload = {"draft": {"topic": "Alice secret", "slides": []}}
        assert alice.put(f"/api/v1/projects/{identifier}",
                         headers={**csrf(alice), "If-None-Match": "*"},
                         json=payload).status_code == 200
        result = bob.put(f"/api/v1/projects/{identifier}",
                         headers={**csrf(bob), "If-None-Match": "*"},
                         json=payload)
        assert result.status_code == 404
        assert bob.get(f"/api/v1/projects/{identifier}").status_code == 404


def test_email_verification_must_precede_login(client):
    response = client.post("/api/v1/auth/register", json={
        "email":"pending@example.test", "password":PASSWORD
    })
    assert response.status_code == 202
    assert client.get("/api/v1/auth/me").status_code == 401
    assert client.post("/api/v1/auth/login", json={
        "email":"pending@example.test", "password":PASSWORD
    }).status_code == 403
    raw = MAILBOX[-1][2]
    assert client.post("/api/v1/auth/verify-email", json={"token":raw}).status_code == 200
    # One click on the email link creates a valid HttpOnly browser session.
    assert client.get("/api/v1/auth/me").status_code == 200
    assert client.post("/api/v1/auth/verify-email", json={"token":raw}).status_code == 400


def test_password_recovery_is_one_use_and_revokes_sessions(client):
    register(client)
    not_found = client.post("/api/v1/auth/request-password-reset",
                            json={"email":"absent@example.test"})
    found = client.post("/api/v1/auth/request-password-reset",
                        json={"email":"alice@example.com"})
    assert found.status_code == not_found.status_code == 202
    assert found.json() == not_found.json()
    raw = MAILBOX[-1][2]
    assert MAILBOX[-1][1] == "reset"
    changed = client.post("/api/v1/auth/reset-password",
                          json={"token":raw,"password":"New-Password-2026-ok"})
    assert changed.status_code == 200
    assert client.get("/api/v1/auth/me").status_code == 401
    assert client.post("/api/v1/auth/reset-password",
                       json={"token":raw,"password":"New-Password-2026-ok"}).status_code == 400
    assert client.post("/api/v1/auth/login", json={
        "email":"alice@example.com","password":"New-Password-2026-ok"
    }).status_code == 200


def test_login_attempt_limit_is_durable(client):
    register(client)
    for _ in range(10):
        wrong = client.post("/api/v1/auth/login", json={
            "email":"alice@example.com","password":"Another-wrong-password"
        })
        assert wrong.status_code == 401
    response = client.post("/api/v1/auth/login",json={
        "email":"alice@example.com","password":PASSWORD
    })
    assert response.status_code == 429
    assert response.headers.get("retry-after")


def test_failed_smtp_does_not_create_unverified_account(client, monkeypatch):
    from fastapi import HTTPException
    def fail_delivery(*args):
        raise HTTPException(status_code=503, detail="Mail unavailable")
    monkeypatch.setattr(security, "send_account_email", fail_delivery)
    response = client.post("/api/v1/auth/register",json={
        "email":"smtp-unavailable@example.test","password":PASSWORD
    })
    assert response.status_code == 503
    db_gen = app.dependency_overrides[get_db]()
    session = next(db_gen)
    try:
        from app.database import Account
        assert session.scalar(select(Account).where(
            Account.email == "smtp-unavailable@example.test")) is None
    finally:
        db_gen.close()


def test_resending_verification_invalidates_previous_link(client):
    created = client.post("/api/v1/auth/register",json={
        "email":"confirm-again@example.test","password":PASSWORD
    })
    assert created.status_code == 202
    first = MAILBOX[-1][2]
    resent = client.post("/api/v1/auth/resend-verification",json={
        "email":"confirm-again@example.test"
    })
    assert resent.status_code == 202
    newer = MAILBOX[-1][2]
    assert newer != first
    assert client.post("/api/v1/auth/verify-email",json={"token":first}).status_code == 400
    assert client.post("/api/v1/auth/verify-email",json={"token":newer}).status_code == 200


def test_expired_or_wrong_purpose_tokens_are_rejected(client):
    register(client)
    result = client.post("/api/v1/auth/request-password-reset",json={
        "email":"alice@example.com"
    })
    assert result.status_code == 202
    raw = MAILBOX[-1][2]
    assert client.post("/api/v1/auth/verify-email",json={"token":raw}).status_code == 400
    from app.database import AccountActionToken
    gen = app.dependency_overrides[get_db]()
    session = next(gen)
    try:
        token = session.scalar(select(AccountActionToken))
        token.expires_at = utc_timestamp() - 1
        session.commit()
    finally:
        gen.close()
    assert client.post("/api/v1/auth/reset-password",json={
        "token":raw,"password":"New-Password-2026-ok"
    }).status_code == 400


def test_duplicate_registration_does_not_reveal_account_existence(client):
    first = client.post("/api/v1/auth/register",json={
        "email":"private@example.test","password":PASSWORD
    })
    previous_mail_count = len(MAILBOX)
    duplicate = client.post("/api/v1/auth/register",json={
        "email":"private@example.test","password":PASSWORD
    })
    assert first.status_code == duplicate.status_code == 202
    assert first.json() == duplicate.json()
    assert len(MAILBOX) == previous_mail_count


def test_accounts_are_not_advertised_without_smtp(client, monkeypatch):
    monkeypatch.setenv("CARUSEL_DATABASE_URL", "sqlite:///dev-accounts.db")
    assert client.get("/api/v1/features").json()["accounts_enabled"] is True
    monkeypatch.delenv("CARUSEL_SMTP_HOST")
    assert client.get("/api/v1/features").json()["accounts_enabled"] is False
    response = client.post("/api/v1/auth/register",json={
        "email":"missing-smtp@example.test","password":PASSWORD
    })
    assert response.status_code == 503


def test_local_proxy_origin_allowed_without_disabling_csrf(client, monkeypatch):
    """Vite should preserve Host instead of rewriting it to backend address."""
    monkeypatch.delenv("CARUSEL_TRUSTED_ORIGINS", raising=False)
    accepted = client.post("/api/v1/auth/register", headers={
        "Host": "localhost:5173", "Origin": "http://localhost:5173",
        "Sec-Fetch-Site": "same-origin",
    }, json={"email": "local-vite@example.test", "password": PASSWORD})
    assert accepted.status_code == 202, accepted.text
    assert MAILBOX[-1][0] == "local-vite@example.test"
    attacker = client.post("/api/v1/auth/register", headers={
        "Host": "localhost:5173", "Origin": "https://attacker.invalid",
        "Sec-Fetch-Site": "cross-site",
    }, json={"email": "evil@example.test", "password": PASSWORD})
    assert attacker.status_code == 403


def test_trusted_origins_support_legacy_proxy_and_reject_others(client, monkeypatch):
    """Existing changeOrigin-style proxy needs explicit, narrow trusted origins."""
    monkeypatch.delenv("CARUSEL_TRUSTED_ORIGINS", raising=False)
    request_headers = {"Host": "127.0.0.1:8000", "Origin": "http://localhost:5173"}
    blocked = client.post("/api/v1/auth/register", headers=request_headers,
                          json={"email": "legacy-proxy@example.test", "password": PASSWORD})
    assert blocked.status_code == 403
    monkeypatch.setenv("CARUSEL_TRUSTED_ORIGINS", "http://localhost:5173")
    accepted = client.post("/api/v1/auth/register", headers=request_headers,
                           json={"email": "legacy-proxy@example.test", "password": PASSWORD})
    assert accepted.status_code == 202
    denied = client.post("/api/v1/auth/register", headers={
        **request_headers, "Origin": "https://untrusted.invalid"
    }, json={"email": "third-party@example.test", "password": PASSWORD})
    assert denied.status_code == 403


def test_public_account_flag_fails_closed_until_db_mail_tls_and_origin_ready(client, monkeypatch):
    """Showing 'Войти' must require a deployable public auth configuration."""
    monkeypatch.setenv("CARUSEL_ENV", "production")
    monkeypatch.setenv("CARUSEL_ACCOUNTS_ENABLED", "1")
    monkeypatch.setenv("CARUSEL_ACCOUNTS_PUBLIC_READY", "1")
    monkeypatch.setenv("CARUSEL_DATABASE_URL", "postgresql+psycopg://tester:demo@example.invalid/swipelab")
    monkeypatch.setenv("CARUSEL_AUTH_RATE_SECRET", "a" * 48)
    monkeypatch.setenv("CARUSEL_SMTP_HOST", "smtp.example.invalid")
    monkeypatch.setenv("CARUSEL_SMTP_FROM", "no-reply@example.invalid")
    monkeypatch.setenv("CARUSEL_SMTP_USER", "mailer")
    monkeypatch.setenv("CARUSEL_SMTP_PASSWORD", "placeholder")
    monkeypatch.setenv("CARUSEL_SMTP_SECURITY", "ssl")
    monkeypatch.setenv("CARUSEL_APP_PUBLIC_URL", "http://example.invalid")
    monkeypatch.setenv("CARUSEL_TRUSTED_ORIGINS", "http://example.invalid")
    assert client.get("/api/v1/features").json()["accounts_enabled"] is False

    monkeypatch.setenv("CARUSEL_APP_PUBLIC_URL", "https://example.invalid")
    assert client.get("/api/v1/features").json()["accounts_enabled"] is False

    monkeypatch.setenv("CARUSEL_TRUSTED_ORIGINS", "https://example.invalid")
    assert client.get("/api/v1/features").json()["accounts_enabled"] is True

    monkeypatch.setenv("CARUSEL_SMTP_SECURITY", "none")
    assert client.get("/api/v1/features").json()["accounts_enabled"] is False
    monkeypatch.setenv("CARUSEL_SMTP_SECURITY", "ssl")

    monkeypatch.delenv("CARUSEL_SMTP_PASSWORD")
    assert client.get("/api/v1/features").json()["accounts_enabled"] is False
    monkeypatch.setenv("CARUSEL_SMTP_PASSWORD", "placeholder")

    monkeypatch.setenv("CARUSEL_DATABASE_URL", "sqlite:///unsafe.db")
    assert client.get("/api/v1/features").json()["accounts_enabled"] is False
    monkeypatch.setenv("CARUSEL_DATABASE_URL", "postgresql+psycopg://tester:demo@example.invalid/swipelab")

    monkeypatch.setenv("CARUSEL_AUTH_RATE_SECRET", "short")
    assert client.get("/api/v1/features").json()["accounts_enabled"] is False

    monkeypatch.setenv("CARUSEL_AUTH_RATE_SECRET", "a" * 48)
    monkeypatch.setenv("CARUSEL_ACCOUNTS_PUBLIC_READY", "0")
    assert client.get("/api/v1/features").json()["accounts_enabled"] is False


def test_public_account_endpoints_fail_closed_before_environment_ready(client, monkeypatch):
    """An accidental public flag cannot bypass the real DB dependency guard."""
    monkeypatch.setenv("CARUSEL_ENV", "production")
    monkeypatch.setenv("CARUSEL_ACCOUNTS_ENABLED", "1")
    monkeypatch.setenv("CARUSEL_ACCOUNTS_PUBLIC_READY", "1")
    monkeypatch.setenv("CARUSEL_DATABASE_URL", "postgresql+psycopg://fake:fake@example.invalid/test")
    monkeypatch.delenv("CARUSEL_AUTH_RATE_SECRET", raising=False)
    original = app.dependency_overrides.pop(get_db)
    try:
        assert client.get("/api/v1/auth/me").status_code == 503
        assert client.get("/api/v1/projects").status_code == 503
        assert client.get("/api/v1/features").json()["accounts_enabled"] is False
    finally:
        app.dependency_overrides[get_db] = original


def test_resend_delivery_over_https_can_verify_account(client, monkeypatch):
    """Exercise the real Resend request construction with a fake HTTP response."""
    import json
    monkeypatch.setenv("CARUSEL_EMAIL_PROVIDER", "resend")
    monkeypatch.setenv("CARUSEL_RESEND_API_KEY", "re_test-account-send-123456")
    monkeypatch.setenv("CARUSEL_EMAIL_FROM", "SwipeLab <verify@example.test>")
    monkeypatch.setenv("CARUSEL_DATABASE_URL", "sqlite:///dev-test.db")
    requests = []

    class FakeResponse:
        status = 200

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    def fake_urlopen(request, timeout):
        requests.append((request, timeout))
        return FakeResponse()

    monkeypatch.setattr(security, "urlopen", fake_urlopen)
    monkeypatch.setattr(security, "send_account_email", real_send_account_email)

    assert client.get("/api/v1/features").json()["accounts_enabled"] is True
    created = client.post("/api/v1/auth/register", json={
        "email": "resend@example.test", "password": PASSWORD,
    })
    assert created.status_code == 202, created.text
    assert len(requests) == 1

    request, timeout = requests[0]
    assert request.full_url == "https://api.resend.com/emails"
    assert request.get_method() == "POST"
    assert timeout == 12
    assert request.get_header("Authorization") == "Bearer re_test-account-send-123456"
    payload = json.loads(request.data)
    assert payload["from"] == "SwipeLab <verify@example.test>"
    assert payload["to"] == ["resend@example.test"]
    assert "verify-email=" in payload["text"]
    token = payload["text"].split("#verify-email=", 1)[1].split()[0]
    assert client.post("/api/v1/auth/verify-email", json={"token": token}).status_code == 200
    assert client.get("/api/v1/auth/me").status_code == 200


def test_resend_http_error_fails_closed_without_credentials_or_token_leak(monkeypatch):
    from urllib.error import HTTPError
    from fastapi import HTTPException

    monkeypatch.setenv("CARUSEL_ENV", "production")
    monkeypatch.setenv("CARUSEL_EMAIL_PROVIDER", "resend")
    monkeypatch.setenv("CARUSEL_RESEND_API_KEY", "re_test-account-send-123456")
    monkeypatch.setenv("CARUSEL_EMAIL_FROM", "SwipeLab <verify@example.test>")
    monkeypatch.setenv("CARUSEL_APP_PUBLIC_URL", "https://swipelab-staging.onrender.com")
    assert security.email_ready() is True

    def fail(*args, **kwargs):
        raise HTTPError("https://api.resend.com/emails", 422,
                        "invalid sender", {}, None)

    monkeypatch.setattr(security, "urlopen", fail)
    with pytest.raises(HTTPException) as failed:
        real_send_account_email("somebody@example.test", "reset", "private-reset-token")
    assert failed.value.status_code == 503
    assert "private-reset-token" not in str(failed.value.detail)
    assert "re_test-account-send-123456" not in str(failed.value.detail)


def test_resend_incomplete_configuration_cannot_advertise_public_auth(client, monkeypatch):
    monkeypatch.setenv("CARUSEL_ENV", "production")
    monkeypatch.setenv("CARUSEL_ACCOUNTS_PUBLIC_READY", "1")
    monkeypatch.setenv("CARUSEL_DATABASE_URL", "postgresql+psycopg://u:p@example.invalid/db")
    monkeypatch.setenv("CARUSEL_AUTH_RATE_SECRET", "a" * 48)
    monkeypatch.setenv("CARUSEL_EMAIL_PROVIDER", "resend")
    monkeypatch.setenv("CARUSEL_APP_PUBLIC_URL", "https://swipelab-staging.onrender.com")
    monkeypatch.setenv("CARUSEL_TRUSTED_ORIGINS", "https://swipelab-staging.onrender.com")
    monkeypatch.setenv("CARUSEL_EMAIL_FROM", "SwipeLab <verify@example.test>")
    monkeypatch.delenv("CARUSEL_RESEND_API_KEY", raising=False)
    assert client.get("/api/v1/features").json()["accounts_enabled"] is False
    monkeypatch.setenv("CARUSEL_RESEND_API_KEY", "re_test-account-send-123456")
    assert client.get("/api/v1/features").json()["accounts_enabled"] is True
    monkeypatch.setenv("CARUSEL_APP_PUBLIC_URL", "http://swipelab-staging.onrender.com")
    assert client.get("/api/v1/features").json()["accounts_enabled"] is False


def test_premium_request_requires_valid_session_csrf_and_server_prices(client, monkeypatch):
    from urllib.parse import urlsplit, parse_qs
    from app import premium_requests_api as premium_requests
    notified = []
    monkeypatch.setenv("CARUSEL_PREMIUM_CONTACT_EMAIL", "billing@example.test")
    monkeypatch.setattr(premium_requests, "notify_owner_telegram",
                        lambda text: notified.append(text) or True)
    payload = {"period":"yearly","currency":"rub"}

    assert client.post("/api/v1/premium/requests", json=payload).status_code == 401
    assert register(client).status_code == 200
    assert client.post("/api/v1/premium/requests", json=payload).status_code == 403
    forged = client.post("/api/v1/premium/requests", headers=csrf(client),
                         json={**payload, "email":"attacker@evil.test", "amount":1})
    assert forged.status_code == 200
    result = forged.json()
    assert result["telegram_notified"] is True
    url = urlsplit(result["mailto_url"])
    assert url.scheme == "mailto"
    assert url.path == "billing@example.test"
    query = parse_qs(url.query)
    assert "alice@example.com" in query["body"][0]
    assert "9 600 ₽" in query["body"][0]
    assert "attacker@evil.test" not in query["body"][0]
    assert notified and "9 600 ₽" in notified[0]
    assert "alice@example.com" in notified[0]
    assert "отправки НЕ подтверждён" in notified[0]
    assert client.get("/api/v1/auth/me").json()["plan"] == "free"


def test_premium_request_rejects_invalid_plans_and_foreign_origins(client, monkeypatch):
    from app import premium_requests_api as premium_requests
    monkeypatch.setenv("CARUSEL_PREMIUM_CONTACT_EMAIL", "billing@example.test")
    monkeypatch.setattr(premium_requests, "notify_owner_telegram",
                        lambda text: (_ for _ in ()).throw(AssertionError("should not alert")))
    assert register(client).status_code == 200
    for payload in [
        {"period":"lifetime","currency":"usd"},
        {"period":"monthly","currency":"btc"},
        {"period":"monthly","currency":"usd","amount":0},
    ]:
        if "amount" in payload:
            continue  # extra fields are ignored, but server prices remain fixed
        assert client.post("/api/v1/premium/requests", headers=csrf(client),
                           json=payload).status_code == 422
    denied = client.post("/api/v1/premium/requests",
                         headers={**csrf(client),"Origin":"https://attacker.invalid"},
                         json={"period":"monthly","currency":"usd"})
    assert denied.status_code == 403


def test_premium_request_is_rate_limited_and_uses_current_account(client, monkeypatch):
    from app import premium_requests_api as premium_requests
    monkeypatch.setenv("CARUSEL_PREMIUM_CONTACT_EMAIL", "billing@example.test")
    monkeypatch.setattr(premium_requests, "notify_owner_telegram", lambda text: False)
    assert register(client, "customer@example.com").status_code == 200
    for _ in range(3):
        response = client.post("/api/v1/premium/requests", headers=csrf(client),
                               json={"period":"monthly","currency":"usd"})
        assert response.status_code == 200
        assert response.json()["telegram_notified"] is False
        assert "%2410" in response.json()["mailto_url"]
    fourth = client.post("/api/v1/premium/requests", headers=csrf(client),
                         json={"period":"monthly","currency":"usd"})
    assert fourth.status_code == 429
    assert "Retry-After" in fourth.headers


def test_premium_contact_must_be_configured_and_existing_premium_does_not_rebuy(client, monkeypatch):
    from app.database import Account
    from app import premium_requests_api as premium_requests
    monkeypatch.delenv("CARUSEL_PREMIUM_CONTACT_EMAIL", raising=False)
    monkeypatch.setattr(premium_requests, "notify_owner_telegram",
                        lambda text: (_ for _ in ()).throw(AssertionError("no alert expected")))
    assert register(client).status_code == 200
    request = {"period":"yearly","currency":"usd"}
    assert client.post("/api/v1/premium/requests", headers=csrf(client),
                       json=request).status_code == 503
    monkeypatch.setenv("CARUSEL_PREMIUM_CONTACT_EMAIL", "billing@example.test")
    gen = app.dependency_overrides[get_db]()
    session = next(gen)
    try:
        account = session.scalar(select(Account))
        account.plan = "premium"
        session.commit()
    finally:
        gen.close()
    assert client.post("/api/v1/premium/requests", headers=csrf(client),
                       json=request).status_code == 409


def test_telegram_notification_uses_server_secrets_and_fails_safely(monkeypatch):
    import json
    from app import premium_requests_api as premium_requests
    bot_token = "123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij"
    monkeypatch.setenv("CARUSEL_PREMIUM_TELEGRAM_BOT_TOKEN", bot_token)
    monkeypatch.setenv("CARUSEL_PREMIUM_TELEGRAM_CHAT_ID", "-1001234567890")

    class FakeResponse:
        status = 200
        def __enter__(self):
            return self
        def __exit__(self, *args):
            return False
        def read(self, length):
            return b'{"ok":true,"result":{}}'

    def fake_urlopen(request, timeout):
        assert request.full_url.endswith("/sendMessage")
        assert bot_token in request.full_url
        assert timeout == 7
        payload = json.loads(request.data)
        assert payload["chat_id"] == "-1001234567890"
        assert payload["text"] == "a genuine subscription enquiry"
        assert request.get_header("Content-type") == "application/json"
        return FakeResponse()
    monkeypatch.setattr(premium_requests, "urlopen", fake_urlopen)
    assert premium_requests.notify_owner_telegram("a genuine subscription enquiry") is True
    monkeypatch.setattr(premium_requests, "urlopen", lambda *a,**k: (_ for _ in ()).throw(OSError("offline")))
    assert premium_requests.notify_owner_telegram("test") is False
    monkeypatch.setenv("CARUSEL_PREMIUM_TELEGRAM_BOT_TOKEN", "invalid token")
    assert premium_requests.notify_owner_telegram("test") is False
