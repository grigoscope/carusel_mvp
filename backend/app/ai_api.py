"""Premium-only AI generation: server-side entitlement, CSRF and abuse throttling."""
import os
import threading
import time

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .ai_service import AiGenerateRequest, AiGenerateResponse, generate_cards
from .auth_service import enforce_mutation_security, require_session
from .database import get_db

router = APIRouter(prefix="/api/v1/ai", tags=["premium-ai"])
_lock = threading.Lock()
_last_attempt: dict[str, float] = {}
MIN_GENERATION_INTERVAL = 30

def ai_enabled() -> bool:
    return os.getenv("CARUSEL_AI_ENABLED", "").strip() == "1"

def _reserve_generation(account_id: str) -> None:
    """Best-effort per-worker throttle; production billing needs persistent quotas."""
    now = time.monotonic()
    with _lock:
        if now - _last_attempt.get(account_id, -1e10) < MIN_GENERATION_INTERVAL:
            raise HTTPException(status_code=429,
                                detail="Подождите немного перед новой генерацией")
        _last_attempt[account_id] = now
        if len(_last_attempt) > 1000:
            expired = now - MIN_GENERATION_INTERVAL
            for identifier in list(_last_attempt):
                if _last_attempt[identifier] < expired:
                    _last_attempt.pop(identifier, None)

@router.post("/carousels/generate", response_model=AiGenerateResponse)
def generate_premium_carousel(payload: AiGenerateRequest, request: Request,
                              db: Session = Depends(get_db)) -> AiGenerateResponse:
    if not ai_enabled():
        raise HTTPException(status_code=503, detail="ИИ-генерация пока недоступна")
    account, session = require_session(request, db)
    enforce_mutation_security(request, session)
    # The account plan comes exclusively from the DB, never a client claim.
    if account.plan != "premium":
        raise HTTPException(status_code=403, detail="Требуется активный Premium")
    if not os.getenv("CARUSEL_OPENAI_API_KEY", "").strip():
        raise HTTPException(status_code=503, detail="ИИ пока не настроен")
    _reserve_generation(account.id)
    return generate_cards(payload)
