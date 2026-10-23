import importlib.util
from pathlib import Path
from unittest import TestCase, mock

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location("swipelab_staging_smoke", ROOT / "scripts" / "smoke-staging.py")
assert SPEC and SPEC.loader
smoke = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(smoke)


class SmokeContractTests(TestCase):
    def test_auth_disabled_does_not_hide_protected_routes(self):
        replies = {
            "/api/v1/health": (200, '{"status":"ok"}'),
            "/": (200, '<div id="root"></div>'),
            "/api/v1/features": (200, '{"accounts_enabled":false}'),
            "/api/v1/auth/me": (503, "disabled"),
            "/api/v1/projects": (503, "disabled"),
        }
        with mock.patch.object(smoke, "fetch", side_effect=lambda _, path: replies[path]):
            smoke.check("https://staging.example.test", "off")
            with self.assertRaises(AssertionError):
                smoke.check("https://staging.example.test", "on")

    def test_auth_enabled_rejects_anonymous_access(self):
        replies = {
            "/api/v1/health": (200, '{"status":"ok"}'),
            "/": (200, '<div id="root"></div>'),
            "/api/v1/features": (200, '{"accounts_enabled":true}'),
            "/api/v1/auth/me": (401, "unauthorized"),
            "/api/v1/projects": (401, "unauthorized"),
        }
        with mock.patch.object(smoke, "fetch", side_effect=lambda _, path: replies[path]):
            smoke.check("https://staging.example.test", "on")

    def test_auth_enabled_cannot_be_anonymous_project_store(self):
        def responses(_, path):
            if path == "/api/v1/health":
                return 200, '{"status":"ok"}'
            if path == "/":
                return 200, '<div id="root"></div>'
            if path == "/api/v1/features":
                return 200, '{"accounts_enabled":true}'
            return 200, "leaked"
        with mock.patch.object(smoke, "fetch", side_effect=responses):
            with self.assertRaises(AssertionError):
                smoke.check("https://staging.example.test", "on")

    def test_docker_container_has_assets_migrations_and_no_dev_db(self):
        dockerfile = (ROOT / "Dockerfile").read_text()
        ignored = (ROOT / ".dockerignore").read_text()
        self.assertIn("COPY frontend/package.json frontend/package-lock.json", dockerfile)
        self.assertIn("npm ci", dockerfile)
        self.assertIn("npm run build", dockerfile)
        self.assertIn("COPY backend/migrations/", dockerfile)
        self.assertIn("COPY --from=frontend-builder", dockerfile)
        self.assertIn("USER swipelab", dockerfile)
        self.assertIn("**/.env", ignored)
        self.assertIn("**/*.db", ignored)
        self.assertIn("**/.venv/", ignored)
