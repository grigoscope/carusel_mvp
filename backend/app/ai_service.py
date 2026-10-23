"""Provider-backed carousel text generation; never simulate success or log prompts."""
import json
import os
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from fastapi import HTTPException
from pydantic import BaseModel, Field, field_validator
from typing import Literal

Mode = Literal["auto", "steps", "case", "list"]
Role = Literal["cover", "content", "closing"]

class AiGenerateRequest(BaseModel):
    prompt: str = Field(min_length=15, max_length=3000)
    slide_count: int = Field(ge=3, le=12)
    mode: Mode = "auto"

    @field_validator("prompt")
    @classmethod
    def validate_prompt(cls, text: str) -> str:
        text = text.strip()
        if len(text) < 15:
            raise ValueError("Опишите идею подробнее")
        return text

class AiSlide(BaseModel):
    role: Role
    eyebrow: str = Field(max_length=100)
    title: str = Field(min_length=3, max_length=250)
    body: str = Field(max_length=1100)

class AiGenerateResponse(BaseModel):
    slides: list[AiSlide] = Field(min_length=3, max_length=12)

SYSTEM_INSTRUCTIONS = (
    "You are an editor creating a useful, engaging Russian-language social-media carousel "
    "from a person's own idea. Return exactly the requested number of slides. "
    "First slide is a compelling cover; final slide is a thoughtful conclusion or call to action. "
    "For each slide return short eyebrow (up to 100 chars), title (3-250 chars) and "
    "clear body (up to 1100 chars). Keep wording concise, practical, and specific. "
    "Never invent statistics, testimonials, prices, sources or personal experiences; "
    "if missing concrete facts, explain generally without fabricated details. "
    "Follow the chosen structure without forcing facts not supplied. "
    "Output only the specified JSON, with no Markdown."
)

def _provider_payload(input: AiGenerateRequest) -> dict:
    mode_labels = {
        "auto": "choose the best structure",
        "steps": "step-by-step instructions",
        "case": "case study: context, problem, solution, outcome",
        "list": "a list of practical ideas",
    }
    schema = {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "slides": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "properties": {key: {"type": "string"}
                                   for key in ("eyebrow", "title", "body")},
                    "required": ["eyebrow", "title", "body"],
                },
            }
        },
        "required": ["slides"],
    }
    return {
        "model": os.getenv("CARUSEL_OPENAI_MODEL", "gpt-4.1-mini"),
        "messages": [
            {"role": "developer", "content": SYSTEM_INSTRUCTIONS},
            {"role": "user", "content": (
                f"Slide count (includes cover and closing): {input.slide_count}. "
                f"Structure: {mode_labels[input.mode]}.\n"
                f"User's carousel brief:\n{input.prompt}"
            )},
        ],
        "response_format": {"type": "json_schema", "json_schema": {
            "name": "swipelab_carousel", "strict": True, "schema": schema
        }},
        "max_completion_tokens": 4000,
        "store": False,
    }

def generate_cards(payload: AiGenerateRequest) -> AiGenerateResponse:
    key = os.getenv("CARUSEL_OPENAI_API_KEY", "").strip()
    if not key:
        raise HTTPException(status_code=503, detail="ИИ пока не настроен")
    data = json.dumps(_provider_payload(payload)).encode("utf-8")
    request = Request(
        "https://api.openai.com/v1/chat/completions", data=data, method="POST",
        headers={
            "Authorization": "Bearer " + key,
            "Content-Type": "application/json",
        }
    )
    try:
        with urlopen(request, timeout=45) as response:
            raw = response.read(128 * 1024 + 1)
        if len(raw) > 128 * 1024:
            raise ValueError("Provider response too large")
        result = json.loads(raw)
        message = result["choices"][0]["message"]
        if message.get("refusal"):
            raise ValueError("Provider declined generation")
        document = json.loads(message["content"])
        output = document["slides"]
        if not isinstance(output, list) or len(output) != payload.slide_count:
            raise ValueError("Provider returned wrong number of cards")
        slides = [
            AiSlide(
                role=("cover" if index == 0 else "closing"
                      if index == payload.slide_count - 1 else "content"),
                eyebrow=str(card["eyebrow"]).strip(),
                title=str(card["title"]).strip(),
                body=str(card["body"]).strip(),
            )
            for index, card in enumerate(output)
        ]
        return AiGenerateResponse(slides=slides)
    except (HTTPError, URLError, TimeoutError, ValueError, TypeError,
            KeyError, IndexError, AttributeError, json.JSONDecodeError) as exc:
        # Do not expose provider API response body or credentials to the client.
        raise HTTPException(status_code=502, detail="ИИ не смог подготовить карусель. Попробуйте ещё раз.") from None
