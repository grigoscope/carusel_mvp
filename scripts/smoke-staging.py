#!/usr/bin/env python3
"""Read-only staging smoke: does not create accounts, projects, or charge AI calls."""
import argparse
import json
import sys
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from urllib.parse import urlsplit


def fetch(base: str, path: str) -> tuple[int, str]:
    request = Request(base + path, headers={"Accept": "application/json",
                                           "User-Agent": "SwipeLab-Staging-Smoke/1.0"})
    try:
        with urlopen(request, timeout=25) as response:
            return response.status, response.read(16384).decode("utf-8")
    except HTTPError as exc:
        return exc.code, exc.read(16384).decode("utf-8", errors="replace")


def check(base: str, expect_auth: str) -> None:
    health_status, health_body = fetch(base, "/api/v1/health")
    if health_status != 200 or json.loads(health_body) != {"status": "ok"}:
        raise AssertionError(f"/api/v1/health: HTTP {health_status} {health_body[:200]}")
    print("PASS health endpoint")

    home_status, home_body = fetch(base, "/")
    if home_status != 200 or 'id="root"' not in home_body:
        raise AssertionError(f"/: HTTP {home_status}, React root absent")
    print("PASS React SPA at /")

    feature_status, feature_body = fetch(base, "/api/v1/features")
    if feature_status != 200:
        raise AssertionError(f"/features: HTTP {feature_status}")
    flags = json.loads(feature_body)
    enabled = flags.get("accounts_enabled")
    if type(enabled) is not bool:
        raise AssertionError("/features did not return a boolean accounts_enabled")
    if expect_auth != "any" and enabled != (expect_auth == "on"):
        raise AssertionError(f"Auth expected {expect_auth}, got {enabled}")
    print(f"PASS feature response: auth {'enabled' if enabled else 'disabled'}")

    for path in ("/api/v1/auth/me", "/api/v1/projects"):
        actual, _ = fetch(base, path)
        expected = 401 if enabled else 503
        if actual != expected:
            raise AssertionError(f"{path} unauthenticated: HTTP {actual}, expected {expected}")
        print(f"PASS unauthenticated access {path}: HTTP {actual}")

    print("\nAll non-destructive staging smoke checks passed.")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base_url", help="Public HTTPS URL, e.g. https://your-app.koyeb.app")
    parser.add_argument("--auth", choices=("off", "on", "any"), default="any")
    options = parser.parse_args()
    base = options.base_url.rstrip("/")
    parts = urlsplit(base)
    if parts.scheme != "https" or not parts.hostname or parts.username or parts.password or parts.query or parts.fragment or parts.path:
        parser.error("Pass a HTTPS origin only (no credentials, paths or URL query)")
    try:
        check(base, options.auth)
    except (AssertionError, ValueError, KeyError, URLError, TimeoutError) as error:
        print(f"FAIL: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
