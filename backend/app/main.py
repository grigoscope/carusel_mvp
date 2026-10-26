import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .generator import generate_carousel
from .models import GenerateRequest, GenerateResponse
from .accounts_api import router as accounts_router
from .ai_api import router as ai_router
from .premium_requests_api import router as premium_requests_router
from .database import accounts_enabled
from .account_security import email_ready, production_auth_ready

IS_PRODUCTION = os.getenv("CARUSEL_ENV") == "production"

app = FastAPI(
    title="Carusel MVP API",
    description="API для генерации структуры каруселей из пользовательских тезисов.",
    version="0.1.0",
    docs_url=None if IS_PRODUCTION else "/docs",
    redoc_url=None if IS_PRODUCTION else "/redoc",
    openapi_url=None if IS_PRODUCTION else "/openapi.json",
)

if not IS_PRODUCTION:
    allowed_origins = [
        origin.strip()
        for origin in os.getenv(
            "CARUSEL_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
        ).split(",")
        if origin.strip()
    ]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
    )


@app.get("/api/v1/features")
def features() -> dict[str, bool]:
    """The UI only offers accounts after deliberate opt-in and DB configuration."""
    return {"accounts_enabled": (
        accounts_enabled()
        and bool(os.getenv("CARUSEL_DATABASE_URL"))
        and email_ready()
        and production_auth_ready()
    )}


@app.get("/api/v1/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/v1/carousels/generate", response_model=GenerateResponse)
def generate(payload: GenerateRequest) -> GenerateResponse:
    return generate_carousel(payload)


app.include_router(accounts_router)
app.include_router(ai_router)
app.include_router(premium_requests_router)

# In production, serve the already-built React SPA from this same service.
# API routes must be registered before this catch-all static mount.
WEB_DIST = Path(
    os.getenv(
        "CARUSEL_WEB_DIST",
        str(Path(__file__).resolve().parents[2] / "frontend" / "dist"),
    )
)
if WEB_DIST.is_dir():
    app.mount("/", StaticFiles(directory=str(WEB_DIST), html=True), name="web")
elif IS_PRODUCTION:
    raise RuntimeError(f"Frontend build missing: {WEB_DIST}")
