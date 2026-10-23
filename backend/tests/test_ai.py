"""Premium AI route must never run a model for free/anonymous clients."""
import json
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app import ai_api, ai_service, account_security
from app.database import Account, Base, get_db
from app.main import app

BODY = {
    "prompt": "Объясни на примерах как работает Python FastAPI для новичков",
    "slide_count": 4,
    "mode": "steps",
}

MAILBOX = []

@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("CARUSEL_ACCOUNTS_ENABLED", "1")
    monkeypatch.setenv("CARUSEL_AI_ENABLED", "1")
    monkeypatch.setenv("CARUSEL_OPENAI_API_KEY", "fake-test-key")
    monkeypatch.delenv("CARUSEL_ENV", raising=False)
    monkeypatch.delenv("CARUSEL_TRUSTED_ORIGINS", raising=False)
    monkeypatch.setenv("CARUSEL_SMTP_HOST", "localhost")
    monkeypatch.setenv("CARUSEL_SMTP_FROM", "hello@example.test")
    monkeypatch.setenv("CARUSEL_APP_PUBLIC_URL", "http://localhost:5173")
    MAILBOX.clear()
    monkeypatch.setattr(account_security, "send_account_email",
                        lambda address, purpose, token: MAILBOX.append(token))
    ai_api._last_attempt.clear()
    engine = create_engine("sqlite+pysqlite:///:memory:",
                           connect_args={"check_same_thread": False},
                           poolclass=StaticPool)
    Base.metadata.create_all(engine)

    def override():
        with Session(engine, expire_on_commit=False) as session:
            yield session

    app.dependency_overrides[get_db] = override
    try:
        with TestClient(app) as test_client:
            yield test_client, engine
    finally:
        app.dependency_overrides.clear()
        engine.dispose()
        ai_api._last_attempt.clear()

def register(client):
    response=client.post("/api/v1/auth/register",json={
        "email":"ai-test@example.com","password":"long-and-safe-password-2026"
    })
    assert response.status_code==202, response.text
    assert client.get("/api/v1/auth/me").status_code == 401
    verified = client.post("/api/v1/auth/verify-email", json={"token": MAILBOX[-1]})
    assert verified.status_code == 200, verified.text
    return verified.json()["id"]

def csrf(client):
    return {"X-CSRF-Token":client.cookies.get("swipelab_csrf","")}

def grant_premium(engine, id):
    with Session(engine) as db:
        account=db.get(Account,id)
        account.plan="premium"
        db.commit()

def fake_cards(payload):
    return ai_service.AiGenerateResponse(slides=[
        ai_service.AiSlide(role=("cover" if i==0 else "closing"
                                if i==payload.slide_count-1 else "content"),
                           eyebrow="ШАГ",title="Полезный пример",body="Проверяем реальные данные")
        for i in range(payload.slide_count)
    ])

def test_unconfigured_ai_fails_closed(client, monkeypatch):
    api,engine=client
    register(api)
    monkeypatch.delenv("CARUSEL_AI_ENABLED")
    assert api.post("/api/v1/ai/carousels/generate",json=BODY,headers=csrf(api)).status_code==503

def test_anonymous_and_free_accounts_cannot_spend_tokens(client,monkeypatch):
    api,engine=client
    monkeypatch.setattr(ai_api,"generate_cards",lambda p: (_ for _ in ()).throw(AssertionError("provider called")))
    assert api.post("/api/v1/ai/carousels/generate",json=BODY).status_code==401
    register(api)
    assert api.post("/api/v1/ai/carousels/generate",json=BODY,headers=csrf(api)).status_code==403
    assert api.post("/api/v1/ai/carousels/generate",json={**BODY,"plan":"premium"},
                    headers=csrf(api)).status_code==403

def test_premium_requires_csrf_and_valid_origin(client,monkeypatch):
    api,engine=client
    account_id=register(api)
    grant_premium(engine,account_id)
    monkeypatch.setattr(ai_api,"generate_cards",fake_cards)
    assert api.post("/api/v1/ai/carousels/generate",json=BODY).status_code==403
    assert api.post("/api/v1/ai/carousels/generate",json=BODY,
                    headers={**csrf(api),"Origin":"https://attacker.invalid"}).status_code==403
    accepted=api.post("/api/v1/ai/carousels/generate",json=BODY,headers=csrf(api))
    assert accepted.status_code==200,accepted.text
    assert [s["role"] for s in accepted.json()["slides"]]==[
        "cover","content","content","closing"
    ]

def test_premium_requires_provider_secret(client,monkeypatch):
    api,engine=client
    grant_premium(engine,register(api))
    monkeypatch.delenv("CARUSEL_OPENAI_API_KEY")
    assert api.post("/api/v1/ai/carousels/generate",json=BODY,headers=csrf(api)).status_code==503

def test_rate_limit_blocks_repeat_premium_generation(client,monkeypatch):
    api,engine=client
    grant_premium(engine,register(api))
    monkeypatch.setattr(ai_api,"generate_cards",fake_cards)
    assert api.post("/api/v1/ai/carousels/generate",json=BODY,headers=csrf(api)).status_code==200
    assert api.post("/api/v1/ai/carousels/generate",json=BODY,headers=csrf(api)).status_code==429

def test_input_validation_rejects_oversize_and_invalid_count(client,monkeypatch):
    api,engine=client
    grant_premium(engine,register(api))
    for bad in [{**BODY,"slide_count":2},{**BODY,"slide_count":13},
                {**BODY,"prompt":"too short"},{**BODY,"prompt":"x"*3001}]:
        assert api.post("/api/v1/ai/carousels/generate",
                        json=bad,headers=csrf(api)).status_code==422

def test_provider_uses_structured_json_and_assigns_fixed_endpoint_roles(monkeypatch):
    monkeypatch.setenv("CARUSEL_OPENAI_API_KEY","provider-test-token")
    class FakeResponse:
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def read(self,limit):
            content={"choices":[{"message":{"content":json.dumps({
                "slides":[{"eyebrow":"УРОК","title":"Python API","body":"Факты из промпта"}]
                *BODY["slide_count"]
            })}}]}
            return json.dumps(content).encode()
    captures={}
    def mock_open(request,timeout):
        captures["request"]=request
        captures["timeout"]=timeout
        return FakeResponse()
    monkeypatch.setattr(ai_service,"urlopen",mock_open)
    output=ai_service.generate_cards(ai_service.AiGenerateRequest(**BODY))
    assert len(output.slides)==4
    assert [x.role for x in output.slides]==["cover","content","content","closing"]
    outbound=json.loads(captures["request"].data)
    assert outbound["response_format"]["type"]=="json_schema"
    assert outbound["response_format"]["json_schema"]["strict"] is True
    assert outbound["store"] is False
    assert captures["request"].headers["Authorization"]=="Bearer provider-test-token"
    assert captures["timeout"] <=45

def test_provider_bad_count_fails_without_invented_filler(monkeypatch):
    monkeypatch.setenv("CARUSEL_OPENAI_API_KEY","fake-key")
    class FakeResponse:
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def read(self,limit):
            return json.dumps({"choices":[{"message":{"content":
                json.dumps({"slides":[{"eyebrow":"X","title":"Title","body":""}]})
            }}]}).encode()
    monkeypatch.setattr(ai_service,"urlopen",lambda *args,**kw:FakeResponse())
    with pytest.raises(Exception) as result:
        ai_service.generate_cards(ai_service.AiGenerateRequest(**BODY))
    assert result.value.status_code==502
