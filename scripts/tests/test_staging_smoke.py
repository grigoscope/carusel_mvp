import importlib.util
import os
import subprocess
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

    def test_staging_migration_does_not_use_pooled_url(self):
        entrypoint = str(ROOT / "scripts" / "deploy" / "entrypoint.sh")
        env = {
            "PATH": os.environ.get("PATH", ""),
            "CARUSEL_MIGRATE_ON_START": "1",
            "CARUSEL_DEPLOYMENT_STAGE": "staging",
            "CARUSEL_DATABASE_URL": "postgresql+psycopg://test:pass@pooled.example/swipelab",
            "CARUSEL_MIGRATION_DATABASE_URL": "postgresql+psycopg://test:pass@pooled-pooler.example/swipelab",
        }
        rejected = subprocess.run(["sh", entrypoint], env=env,
                                  text=True, capture_output=True, timeout=5)
        self.assertNotEqual(rejected.returncode, 0)
        self.assertIn("Refusing pooled URL", rejected.stderr)

        del env["CARUSEL_MIGRATION_DATABASE_URL"]
        missing = subprocess.run(["sh", entrypoint], env=env,
                                 text=True, capture_output=True, timeout=5)
        self.assertNotEqual(missing.returncode, 0)
        self.assertIn("Both CARUSEL_DATABASE_URL", missing.stderr)

    def test_automatic_migrations_refuse_non_staging_mode(self):
        entrypoint = str(ROOT / "scripts" / "deploy" / "entrypoint.sh")
        env = {
            "PATH": os.environ.get("PATH", ""),
            "CARUSEL_MIGRATE_ON_START": "1",
            "CARUSEL_DEPLOYMENT_STAGE": "production",
        }
        rejected = subprocess.run(["sh", entrypoint], env=env,
                                  text=True, capture_output=True, timeout=5)
        self.assertNotEqual(rejected.returncode, 0)
        self.assertIn("Refusing automatic migrations", rejected.stderr)

    def test_render_blueprint_does_not_reset_private_account_rollout_flags(self):
        """Missing opt-in flags are safely disabled; an env override must survive Blueprint sync."""
        blueprint = (ROOT / "render.yaml").read_text()
        self.assertIn("plan: free", blueprint)
        self.assertIn("autoDeployTrigger: off", blueprint)
        self.assertNotIn("key: CARUSEL_ACCOUNTS_ENABLED", blueprint)
        self.assertNotIn("key: CARUSEL_ACCOUNTS_PUBLIC_READY", blueprint)
        self.assertNotIn("key: CARUSEL_MIGRATE_ON_START", blueprint)
