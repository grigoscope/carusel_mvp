"""Small bounded schemas for the first account and cloud-project API."""
from typing import Any
import json
from pydantic import BaseModel, Field, field_validator

class Credentials(BaseModel):
    email: str = Field(min_length=5, max_length=320)
    password: str = Field(min_length=12, max_length=128)

class AccountView(BaseModel):
    id: str
    email: str
    plan: str

class ProjectPayload(BaseModel):
    draft: dict[str, Any]

    @field_validator("draft")
    @classmethod
    def validate_draft(cls, draft: dict[str, Any]) -> dict[str, Any]:
        try:
            data = json.dumps(draft, ensure_ascii=False, allow_nan=False)
        except (ValueError, TypeError) as exc:
            raise ValueError("Недопустимые данные проекта") from exc
        if len(data.encode("utf-8")) > 4_500_000:
            raise ValueError("Проект слишком большой")
        if not isinstance(draft.get("slides", []), list) or len(draft.get("slides", [])) > 30:
            raise ValueError("Недопустимое количество слайдов")
        return draft

class ProjectView(BaseModel):
    id: str
    topic: str
    created_at: int
    updated_at: int

class ProjectDetail(ProjectView):
    draft: dict[str, Any]
    revision: str

class EmailRequest(BaseModel):
    email: str = Field(min_length=5, max_length=320)


class TokenPayload(BaseModel):
    token: str = Field(min_length=32, max_length=256)


class ResetPasswordPayload(TokenPayload):
    password: str = Field(min_length=12, max_length=128)


class MessageView(BaseModel):
    message: str
