from typing import Literal

from pydantic import BaseModel, Field, field_validator

Platform = Literal[
    "instagram_portrait", "instagram_square", "instagram_stories", "linkedin",
    "telegram_post", "telegram_stories", "threads_post", "facebook_post",
    "facebook_stories", "youtube_thumbnail", "youtube_shorts", "custom"
]
Language = Literal["ru", "en"]
SlideRole = Literal["cover", "content", "closing"]


class GenerateRequest(BaseModel):
    topic: str = Field(min_length=3, max_length=180)
    source_text: str = Field(min_length=10, max_length=10_000)
    slide_count: int = Field(default=7, ge=3, le=12)
    platform: Platform = "instagram_portrait"
    language: Language = "ru"
    closing_title: str | None = Field(default=None, max_length=250)
    closing_body: str | None = Field(default=None, max_length=1100)

    @field_validator("topic", "source_text")
    @classmethod
    def strip_and_validate(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank")
        return value


class Slide(BaseModel):
    id: str
    order: int
    role: SlideRole
    eyebrow: str
    title: str
    body: str


class GenerateResponse(BaseModel):
    topic: str
    platform: Platform
    language: Language
    slides: list[Slide]
    warnings: list[str] = Field(default_factory=list)
    generator: Literal["outline_v1"] = "outline_v1"
