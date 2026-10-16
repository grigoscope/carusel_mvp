import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .generator import generate_carousel
from .models import GenerateRequest, GenerateResponse

app = FastAPI(
    title="Carusel MVP API",
    description="API для генерации структуры каруселей из пользовательских тезисов.",
    version="0.1.0",
)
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


@app.get("/api/v1/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/v1/carousels/generate", response_model=GenerateResponse)
def generate(payload: GenerateRequest) -> GenerateResponse:
    return generate_carousel(payload)
