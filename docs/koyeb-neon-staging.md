# SwipeLab: Koyeb + Neon isolated staging

This guide deploys the existing React/Vite UI and FastAPI API as **one container and one HTTPS origin**, using a disposable Koyeb free web instance and persistent Neon PostgreSQL. **It does not deploy anything by itself.** Nothing touches the existing Raspberry Pi.

The root Dockerfile builds frontend with Node 22, installs production backend packages using Python 3.12, and serves the built React files with FastAPI on `0.0.0.0:$PORT`, default 8000. The app exposes `/api/v1/health`. Its staging entrypoint does not migrate the database unless deliberately opted in.

## 0. Prerequisites

- Koyeb account and connection to the **private** GitHub repository `grigoscope/carusel_mvp`.
- Connected Neon project **swipelab-staging** (project ID `square-darkness-84756703`, Frankfurt, database `swipelab`). Created and verified on 2026-10-23; PostgreSQL 17 answered and the database had **0 public tables**. Keep production/user data out of staging.
- SMTP sender/relay that supports authenticated SMTP with SSL/TLS. The existing application sends actual confirmation and reset emails; no mock credentials work.
- Do not copy real secrets into chat, GitHub, a ticket, or a screenshot.

## 1. Neon database

The separate `swipelab-staging` Neon project already exists in Frankfurt; open it in Neon Console and select database `swipelab`. Obtain **two** connection strings from Connection Details: *Pooled connection* for normal app queries, and *Direct connection* (turn off pooling) for Alembic migrations. Store each in a distinct Koyeb secret, and adapt the scheme:

```text
CARUSEL_DATABASE_URL=postgresql+psycopg://USER:URL_ENCODED_PASSWORD@POOLED_NEON_HOST/swipelab?sslmode=require
CARUSEL_MIGRATION_DATABASE_URL=postgresql+psycopg://USER:URL_ENCODED_PASSWORD@DIRECT_NEON_HOST/swipelab?sslmode=require
```

The `postgresql+psycopg://` prefix is required by SwipeLab's production security gate. The app URL is normally pooled (hostname includes `-pooler`); **the Alembic URL must be direct (no `-pooler` hostname)**. The staging entrypoint refuses to migrate over a pooled connection. Preserve TLS options. Keep passwords confidential.

## 2. Koyeb web service

1. Koyeb → **Create Web Service** → **GitHub**, connect the repo `grigoscope/carusel_mvp`. Use the integration branch `feat/koyeb-neon-staging` during review or `main` only **after merge**.
2. Builder: **Dockerfile**, path `Dockerfile` at repository root, context root.
3. Region: **Frankfurt** when available, instance type **Free (512 MiB, 0.1 vCPU)**. This is a hobby/test instance and scales to zero after inactivity; cold starts can be slow.
4. Exposed port **8000**, HTTP; route `/` to this port. Koyeb will terminate HTTPS.
5. **Disable automatic deploy on push** while testing. Don't deploy unreleased branches automatically.
6. Set environment variable `PORT=8000` if required; Dockerfile already defaults to 8000.
7. Store confidential values as **Koyeb Secrets** and reference them by variable, not raw git files.

### First startup: migrate empty Neon DB, but keep accounts CLOSED

Use these staging environment values on the new Koyeb service:

```dotenv
CARUSEL_ENV=production
CARUSEL_DEPLOYMENT_STAGE=staging
CARUSEL_ACCOUNTS_ENABLED=0
CARUSEL_ACCOUNTS_PUBLIC_READY=0
CARUSEL_MIGRATE_ON_START=1
CARUSEL_DATABASE_URL=<Koyeb secret reference to pooled Neon psycopg URL>
CARUSEL_MIGRATION_DATABASE_URL=<Koyeb secret reference to direct Neon psycopg URL>
PORT=8000
```

The opt-in staging entrypoint runs `python -m app.db_setup`, which applies Alembic migrations to the empty Neon database **before** serving requests. On success, edit `CARUSEL_MIGRATE_ON_START=0` and redeploy to avoid a migration on every cold start. NEVER use this convenience switch against an existing production DB: back up production data and perform controlled explicit migrations instead.

Check the URL you receive from Koyeb:

```bash
python3 scripts/smoke-staging.py https://YOUR-APP.koyeb.app --auth off
```

Expected: health and SPA pass; auth `false`; protected routes return **503**.

### Then enable and test real authentication

Configure **all** of the following first, using secret references for passwords and DB URL:

```dotenv
CARUSEL_ENV=production
CARUSEL_DEPLOYMENT_STAGE=staging
CARUSEL_ACCOUNTS_ENABLED=1
CARUSEL_ACCOUNTS_PUBLIC_READY=1
CARUSEL_MIGRATE_ON_START=0
CARUSEL_DATABASE_URL=postgresql+psycopg://... # pooled (runtime)
CARUSEL_MIGRATION_DATABASE_URL=postgresql+psycopg://... # direct (only used for staging Alembic)
CARUSEL_AUTH_RATE_SECRET=<independent secret at least 32 random characters>
CARUSEL_APP_PUBLIC_URL=https://YOUR-APP.koyeb.app
CARUSEL_TRUSTED_ORIGINS=https://YOUR-APP.koyeb.app
CARUSEL_SMTP_HOST=<SMTP host>
CARUSEL_SMTP_PORT=587
CARUSEL_SMTP_SECURITY=starttls
CARUSEL_SMTP_USER=<SMTP username>
CARUSEL_SMTP_PASSWORD=<SMTP secret>
CARUSEL_SMTP_FROM=<verified sender address>
```

Production cookies are `Secure`, `HttpOnly` (session) and `SameSite=Lax`. An email confirmation link returns to `CARUSEL_APP_PUBLIC_URL`; use the exact publicly served HTTPS origin without a path or trailing slash. SMTP provider configuration may differ, including port 465 + `CARUSEL_SMTP_SECURITY=ssl` where outbound networking permits it. Make sure real email delivery succeeds before advertising signup.

**Important:** The `/api/v1/features` gate checks *presence/shape* of environment variables, not the liveness of your Neon DB or SMTP relay. A successful `true` response is not proof that signup emails can be delivered. Run full registration verification end-to-end.

```bash
python3 scripts/smoke-staging.py https://YOUR-APP.koyeb.app --auth on
```

Expected: `{"accounts_enabled":true}`, unauthenticated `/auth/me` and `/projects` return **401**.

### Manual browser E2E test (do NOT use fake emails)

1. Open the Koyeb HTTPS URL in Vivaldi private window. Check first loading and cold-start behaviour.
2. Click **Войти → Регистрация**. Use an email inbox under your control and a strong unique password.
3. Check **real email receipt**. Click confirmation link; the page must consume the fragment token and show **Мой аккаунт** without a second login.
4. Reload. You should remain authenticated; log out; then log in again using password.
5. Use **Забыл пароль**, follow fresh email reset link; confirm old password fails, new password works and prior sessions are revoked.
6. Create a project with multiple cards and images. In the account dialog choose **Сохранить копии** (cloud backup).
7. Open another clean browser profile, sign into the same account, choose **Загрузить копии**. Verify text/images and card order. This is *manual* transfer, not automatic synchronization; existing same-ID local projects must not be overwritten.
8. Try to read another test user's projects through their ID; access must return 404.
9. Exercise dashboard search modal, filters, themes, imports and exports. Free account microphone should show Premium preview; **real AI calls are disabled** unless you explicitly configure a secure Premium staging test account and provider key.
10. Verify reload, session expiry, invalid/expired reset links, slow first request, mobile layout and clipboard photo paste. Screenshot UI only; never screenshot mail tokens/DB credentials.

### If something goes wrong

- Docker build: check Koyeb build logs for Node `npm ci`, TS `npm run build`, Python `pip install`.
- API health 502: ensure Koyeb route/port 8000 matches `PORT`, and inspect runtime logs.
- `/features` false: verify both flags and ALL required settings; inspect `docs/auth-hosting-readiness.md`.
- Signup 503: PostgreSQL connection, Alembic revision or SMTP credentials/TLS may be unavailable. Do not override the fail-closed gate.
- Login succeeds but reload logs out: check HTTPS and cookie settings. Frontend/API must share an origin.
- User projects aren't in the DB automatically. Browser localStorage remains unchanged until manual cloud backup.
- Koyeb Free is not intended for real production; consider paid hosting before onboarding users.

### Local validation before merging

```bash
git fetch origin
git switch --track origin/feat/koyeb-neon-staging
bash scripts/local-ci.sh
# optional if Docker is installed and enough RAM is available:
docker build -t swipelab-staging .
docker run --rm -p 8000:8000 -e CARUSEL_ACCOUNTS_ENABLED=0 -e CARUSEL_ACCOUNTS_PUBLIC_READY=0 swipelab-staging
# in another shell, using curl:
curl -fsS http://localhost:8000/api/v1/health
```

Do not set staging secrets in local command history or commit them to the repository. Keep `deploy/raspberry` deployment branch unchanged until staging passes.
