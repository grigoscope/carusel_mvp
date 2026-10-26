# SwipeLab — Render Free + Neon + Resend staging

This is a **test-only** deployment. It uses the existing private repo `grigoscope/carusel_mvp`, FastAPI serving the built React SPA at a single origin, a separate PostgreSQL database in Neon, and HTTPS email delivery using Resend. **No Raspberry release is changed.**

## Existing prepared infrastructure

- Neon project `swipelab-staging`, id `square-darkness-84756703` (Frankfurt, PostgreSQL 17).
- Database `swipelab` exists and was checked to be empty (0 tables); never treat this as production data.
- Repo `render.yaml` defines a **Free** Docker Web Service `swipelab-staging` in **Frankfurt** with health check `/api/v1/health`, service port **8000**, auto-deploy **off**, and **auth disabled**.
- `Dockerfile` builds React separately and serves UI+API through FastAPI as an unprivileged user.
- The email implementation supports legacy SMTP (default) and `CARUSEL_EMAIL_PROVIDER=resend` (Render Free).

## Step 1 — Create a Render Free test service

From [Render Dashboard](https://dashboard.render.com), connect the GitHub repo `grigoscope/carusel_mvp`. Before PR #44 merges, select branch `feat/koyeb-neon-staging`; after merge, switch to `main`.

Use either:
- **New → Blueprint** with the repo's root `render.yaml`; verify it creates one **Free** web service (not a paid plan).
- **New → Web Service → GitHub** from the integration branch, choose **Docker**, root Dockerfile, **Frankfurt**, **Free**, exposed port **8000**, health check `/api/v1/health`, auto deploy **Off**. Same env settings as below.

The initial configuration intentionally starts without Neon credentials or auth; the UI should still work and `/api/v1/features` must return `{"accounts_enabled":false}`. The service URL will be `https://<generated-service>.onrender.com` — use the **actual** URL shown in Render, do not guess it. Render Free sleeps after 15 minutes of inactivity; the next request may take about a minute. Its filesystem is ephemeral, so the database must remain external.

Check:

```bash
python3 scripts/smoke-staging.py https://ACTUAL-RENDER-URL.onrender.com --auth off
```

## Step 2 — Attach Neon and migrate the empty staging DB ONCE

In Neon Console → `swipelab-staging` → Connect, copy connection strings using **pooled** for web traffic and **direct** for migration.

Convert the `postgresql://` scheme to `postgresql+psycopg://`, preserve the username/password, host, database and `sslmode=require`. If you paste a full URL into environment variables, preserve URL encoding of any special characters in its password.

In Render → Web Service → **Environment**, enter secrets privately:

```dotenv
CARUSEL_DATABASE_URL=postgresql+psycopg://...-pooler.../swipelab?sslmode=require
CARUSEL_MIGRATION_DATABASE_URL=postgresql+psycopg://.../swipelab?sslmode=require
```

**Never send these values into chat or commit them.** To migrate, temporarily set:

```dotenv
CARUSEL_DEPLOYMENT_STAGE=staging
CARUSEL_MIGRATE_ON_START=1
CARUSEL_ACCOUNTS_ENABLED=0
CARUSEL_ACCOUNTS_PUBLIC_READY=0
```

Trigger a **manual deploy**. Its entrypoint runs Alembic **using the direct URL only** and fails without both URLs, if migration is attempted outside staging, or if the migration hostname contains `-pooler`. Check logs for `SwipeLab accounts schema migrated to head.`

**Immediately set `CARUSEL_MIGRATE_ON_START=0` and deploy again.** The Web Service otherwise migrates on every cold start (not desired). Read-only Neon inspection can verify that tables `accounts`, `stored_projects`, `login_sessions`, `account_action_tokens`, `auth_throttles` and `alembic_version` exist.

## Step 3 — Configure Resend HTTPS mail for login

Render Free **blocks outbound SMTP on ports 25/465/587**; use the HTTPS API from [Resend](https://resend.com) instead. A free Resend plan currently allows up to 3,000 transactional emails/month, 100/day.

Create a Resend account and API key. For real emails to arbitrary test users, **verify a domain** in Resend and set `CARUSEL_EMAIL_FROM` to a sender at that verified domain. The `onboarding@resend.dev` test sender is restricted; don't treat a successful sandbox test as successful public delivery.

Set these Render **Environment** values (place secrets only in the dashboard):

```dotenv
CARUSEL_ENV=production
CARUSEL_DEPLOYMENT_STAGE=staging
CARUSEL_MIGRATE_ON_START=0
CARUSEL_ACCOUNTS_ENABLED=1
CARUSEL_ACCOUNTS_PUBLIC_READY=1
CARUSEL_EMAIL_PROVIDER=resend
CARUSEL_EMAIL_FROM=SwipeLab <no-reply@YOUR-VERIFIED-DOMAIN>
CARUSEL_RESEND_API_KEY=<RESEND_API_KEY_SECRET>
CARUSEL_DATABASE_URL=<POOLED_NEON_SECRET>
CARUSEL_AUTH_RATE_SECRET=<GENERATED_32+_CHAR_SECRET>
CARUSEL_APP_PUBLIC_URL=https://ACTUAL-RENDER-URL.onrender.com
CARUSEL_TRUSTED_ORIGINS=https://ACTUAL-RENDER-URL.onrender.com
```

`render.yaml` generates `CARUSEL_AUTH_RATE_SECRET` automatically. **Keep its value**, don't regenerate it on every deploy.

No SMTP secrets are required when `CARUSEL_EMAIL_PROVIDER=resend`. The server **fails closed** if the key/sender, HTTPS URL, origin, PostgreSQL URL, auth flags or rate-limit secret are missing. This configuration check does NOT verify delivery to the actual inbox, DNS, Resend quotas, or real database accessibility.

Enable auth **only after** migration, domain verification, and a real Resend inbox test.

Run:

```bash
python3 scripts/smoke-staging.py https://ACTUAL-RENDER-URL.onrender.com --auth on
```

Expected: `/features` returns `accounts_enabled:true`, anonymous `/auth/me` and `/projects` return **401**.

## Step 4 — End-to-end browser test (manual; not automated)

1. Vivaldi private window → Render app → **Войти → Регистрация**.
2. Use your own reachable email and strong unique password. Confirm Resend shows delivery and the email arrives.
3. Click verification link. The fragment token should be consumed and the app should show **Мой аккаунт**.
4. Reload; session remains. Log out, log in again.
5. Use **Забыл пароль**, confirm password reset invalidates earlier sessions and the old password.
6. Create a project with 3+ slides and one photo. In account menu use **Сохранить копии**.
7. In another browser profile log in to the same account, use **Загрузить копии**. Verify slide order, text, photo and no overwrite.
8. Check search modal, favorites, export/import JSON, new themes, editor drag-and-drop and disabled Premium path.
9. Verify unauthorized access cannot view another user's project ID, and anonymous users cannot access `/api/v1/projects`.

**Do not log passwords, DB URLs, Resend API keys or verification/reset tokens in shared screenshots.** Never turn on real AI billing or automatic backups as part of this staging check.

## Current status and local checks

- Neon project created and SQL connection verified.
- Code/Blueprint prepared in PR #44. **Render is not yet accessible via the ChatGPT connector**, so no Web Service has been created or deployed here.
- Tests for Resend transport are mocked (no actual emails sent by CI).

```bash
git fetch origin
git switch feat/koyeb-neon-staging   # or --track origin/... if no local branch
git pull --ff-only
bash scripts/local-ci.sh
# optional Docker smoke with auth still disabled
docker build -t swipelab-render-test .
docker run --rm -p 8000:8000 -e CARUSEL_ACCOUNTS_ENABLED=0 swipelab-render-test
```

Don't merge to `main` until CI is green and the new Render staging build is validated. Raspberry continues independently on `deploy/raspberry`.
