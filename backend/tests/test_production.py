"""Smoke tests for the Raspberry Pi single-port production setup."""

import os
import subprocess
import sys


def test_production_serves_api_and_built_frontend(tmp_path):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text(
        "<!doctype html><html><body><h1>SwipeLab smoke test</h1></body></html>",
        encoding="utf-8",
    )
    env = os.environ.copy()
    env["CARUSEL_ENV"] = "production"
    env["CARUSEL_WEB_DIST"] = str(dist)

    # Separate Python process: imports configuration from a clean environment.
    program = """
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)
assert client.get("/api/v1/health").json() == {"status": "ok"}
assert "SwipeLab smoke test" in client.get("/").text
assert client.get("/docs").status_code == 404
response = client.post(
    "/api/v1/carousels/generate",
    json={
        "topic": "Python tips",
        "source_text": "First: This is a valid source point.",
        "slide_count": 3,
        "language": "en",
    },
)
assert response.status_code == 200, response.text
assert len(response.json()["slides"]) == 3
"""
    result = subprocess.run(
        [sys.executable, "-c", program],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr


def test_production_fails_if_frontend_build_is_missing(tmp_path):
    env = os.environ.copy()
    env["CARUSEL_ENV"] = "production"
    env["CARUSEL_WEB_DIST"] = str(tmp_path / "missing-dist")

    result = subprocess.run(
        [sys.executable, "-c", "from app.main import app"],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode != 0
    assert "Frontend build missing" in result.stderr
