"""Deterministic outline builder. No LLM calls and no invented source facts."""

import re
from uuid import uuid4

from .models import GenerateRequest, GenerateResponse, Slide


def _points(text: str) -> list[str]:
    rows = []
    for line in text.splitlines():
        cleaned = re.sub(r"^\s*(?:[-*•]|\d+[.)])\s+", "", line).strip()
        if cleaned:
            rows.append(cleaned)
    return rows


def _heading_and_body(point: str) -> tuple[str, str]:
    head, separator, tail = point.partition(":")
    if separator and 3 <= len(head) <= 90:
        return head.strip()[:110], tail.strip()[:700]
    # Keep the author's text rather than inventing a summary.
    return point[:110].strip(), point[110:810].strip()


def generate_carousel(data: GenerateRequest) -> GenerateResponse:
    points = _points(data.source_text)
    capacity = data.slide_count - 2
    selected = points[:capacity]
    warnings: list[str] = []

    if len(points) > capacity:
        warnings.append(
            "Some source points were not included. Increase slide_count or shorten the input."
            if data.language == "en"
            else "Часть тезисов не вошла. Увеличьте количество слайдов или сократите текст."
        )
    if len(points) < capacity:
        warnings.append(
            "Fewer slides generated because the source has fewer points. No filler text was invented."
            if data.language == "en"
            else "Слайдов меньше запрошенного: в исходном тексте недостаточно тезисов. Лишний текст не придумывался."
        )

    slides = [
        Slide(
            id=str(uuid4()),
            order=1,
            role="cover",
            eyebrow="CAROUSEL" if data.language == "en" else "КАРУСЕЛЬ",
            title=data.topic,
            body="Swipe to explore →" if data.language == "en" else "Листайте дальше →",
        )
    ]
    for i, point in enumerate(selected, start=1):
        title, body = _heading_and_body(point)
        slides.append(
            Slide(
                id=str(uuid4()),
                order=i + 1,
                role="content",
                eyebrow=f"POINT {i:02d}" if data.language == "en" else f"ПУНКТ {i:02d}",
                title=title,
                body=body,
            )
        )
    slides.append(
        Slide(
            id=str(uuid4()),
            order=len(slides) + 1,
            role="closing",
            eyebrow="YOUR TURN" if data.language == "en" else "ВАШ ХОД",
            title=data.closing_title or ("What will you try first?" if data.language == "en" else "Что попробуете первым?"),
            body=data.closing_body or ("Save this post for later." if data.language == "en" else "Сохраните пост, чтобы не потерять."),
        )
    )
    return GenerateResponse(
        topic=data.topic,
        platform=data.platform,
        language=data.language,
        slides=slides,
        warnings=warnings,
    )
