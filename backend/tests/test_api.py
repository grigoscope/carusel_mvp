from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

EXAMPLE = {
    "topic": "5 ошибок новичков",
    "source_text": (
        "Не писать тесты: Без тестов сложно менять код.\n"
        "Игнорировать Git: Коммиты помогают находить ошибки.\n"
        "Сразу строить огромный сервис: Разбивайте работу на этапы.\n"
        "Забывать о документации: Записывайте важные решения.\n"
        "Не просить обратную связь: Код-ревью ускоряет рост."
    ),
    "slide_count": 7,
}


def test_health():
    assert client.get("/api/v1/health").json() == {"status": "ok"}


def test_generate_preserves_source_points():
    response = client.post("/api/v1/carousels/generate", json=EXAMPLE)
    assert response.status_code == 200
    data = response.json()
    assert len(data["slides"]) == 7
    assert [slide["order"] for slide in data["slides"]] == list(range(1, 8))
    assert data["slides"][0]["role"] == "cover"
    assert data["slides"][-1]["role"] == "closing"
    assert data["slides"][1]["title"] == "Не писать тесты"
    assert "Без тестов" in data["slides"][1]["body"]
    assert data["generator"] == "outline_v1"
    assert data["warnings"] == []


def test_not_enough_source_points_does_not_invent_content():
    response = client.post(
        "/api/v1/carousels/generate",
        json={**EXAMPLE, "source_text": "Единственный тезис: Подробное объяснение.", "slide_count": 9},
    )
    data = response.json()
    assert len(data["slides"]) == 3
    assert len(data["warnings"]) == 1


def test_truncated_source_is_reported():
    response = client.post(
        "/api/v1/carousels/generate",
        json={**EXAMPLE, "slide_count": 3},
    )
    data = response.json()
    assert len(data["slides"]) == 3
    assert data["warnings"]


def test_reject_invalid_slide_count_and_blank_topic():
    for payload in [
        {**EXAMPLE, "slide_count": 13},
        {**EXAMPLE, "slide_count": 2},
        {**EXAMPLE, "topic": "   "},
        {**EXAMPLE, "platform": "tiktok"},
    ]:
        assert client.post("/api/v1/carousels/generate", json=payload).status_code == 422


def test_english_metadata():
    response = client.post("/api/v1/carousels/generate", json={
        **EXAMPLE, "language": "en", "platform": "linkedin"
    })
    data = response.json()
    assert data["language"] == "en"
    assert data["platform"] == "linkedin"
    assert data["slides"][-1]["eyebrow"] == "YOUR TURN"


def test_bullets_and_numbered_lists():
    response = client.post("/api/v1/carousels/generate", json={
        **EXAMPLE,
        "source_text": "- First idea: This is the body.\n2) Second idea: Other details.",
        "slide_count": 4,
    })
    data = response.json()
    assert data["slides"][1]["title"] == "First idea"
    assert data["slides"][2]["title"] == "Second idea"

def test_social_platforms_and_custom_conclusion():
    for platform in [
        "instagram_stories", "telegram_post", "telegram_stories", "threads_post",
        "facebook_post", "facebook_stories", "youtube_thumbnail", "youtube_shorts", "custom",
    ]:
        response = client.post("/api/v1/carousels/generate", json={
            **EXAMPLE, "platform": platform,
            "closing_title": "Спасибо за прочтение", "closing_body": "Поделитесь с другом!",
        })
        assert response.status_code == 200, response.text
        payload = response.json()
        assert payload["platform"] == platform
        assert payload["slides"][-1]["title"] == "Спасибо за прочтение"
        assert payload["slides"][-1]["body"] == "Поделитесь с другом!"


def test_reject_oversized_conclusion_text():
    response = client.post("/api/v1/carousels/generate", json={
        **EXAMPLE, "closing_title": "X" * 251,
    })
    assert response.status_code == 422
