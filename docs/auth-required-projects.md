# Auth-required project creation and pristine draft behavior

## Expected UI flow

1. Open the main screen **without an active account**. Click **Новый проект** or the empty-state **Начать** button. No project is inserted into local storage; the login/register dialog opens.
2. If `/api/v1/features` still reports `accounts_enabled:false`, the dialog explicitly explains that the server must be configured. **Project creation remains blocked**. Old browser projects are preserved.
3. With backend auth enabled, log in or sign up and confirm the email. After successful login in the same browser session, the requested new project opens automatically. Closing login cancels the pending action.
4. The editor shows blank cover/closing templates, but **nothing is saved yet**. Click back immediately → dashboard has no new card. Reload → still no new card.
5. Create a project again; type into cover title/body, change a theme, add a card or insert a photo → a real project is saved at the first meaningful change. Go back and reload: the project remains.
6. Existing saved projects are **never deleted**, even if older versions stored empty drafts. Opening/duplicating old projects also asks for login when signed out. Importing a JSON backup prompts for login rather than introducing new anonymous projects.
7. Logout while editing → returns to dashboard. A fresh login is required to open or create more projects; local browser storage remains intact.
8. A failed registration (SMTP/Resend/DB offline) does not create a usable fake session; no guest mode is re-enabled.

## Server rollout on Render

This PR includes client-side gating, not a change to Render environment secrets. The existing Render Free service `swipelab-staging` uses branch `feat/koyeb-neon-staging` with `autoDeployTrigger:off`.

Before testing actual accounts:
- Neon **swipelab-staging**: database `swipelab` still needs a one-time **Alembic** schema migration using the **direct** Neon URL. First set the pooled app URL and separate direct migration URL as Render Secrets, then run a manual deploy with `CARUSEL_DEPLOYMENT_STAGE=staging` and `CARUSEL_MIGRATE_ON_START=1` **while accounts stay disabled**. Afterwards set migration flag back to `0` and deploy again. Do not run migrations against another project's database.
- Resend: create API key, verify a sender domain (or limited test sender for owner only) and set `CARUSEL_EMAIL_PROVIDER=resend`, `CARUSEL_EMAIL_FROM`, `CARUSEL_RESEND_API_KEY` as private Render env.
- Set `CARUSEL_APP_PUBLIC_URL=https://swipelab-staging.onrender.com` and matching `CARUSEL_TRUSTED_ORIGINS`, `CARUSEL_AUTH_RATE_SECRET` (at least 32 chars), `CARUSEL_DATABASE_URL` (pooled), `CARUSEL_ACCOUNTS_ENABLED=1`, `CARUSEL_ACCOUNTS_PUBLIC_READY=1`.
- Verify `/api/v1/features` changes from false to true and **real** confirmation mail arrives. Test signup, verify, login, reload, logout, password reset and manual cloud project backup/restore. A true feature flag does *not* prove working mail or migrations.
- **No keys or database credentials** belong in chat or GitHub.

## Merge/deploy order

- This is a **stacked PR** on `feat/koyeb-neon-staging` (PR #44). Test it locally before merging.
- Merge this PR into the staging branch only after local CI. Then manually redeploy that staging branch to Render; there is no auto deploy. For `main` release, merge PR #44 afterwards.
- Raspberry and `deploy/raspberry` are unchanged.

```bash
git fetch origin
git switch --track origin/feat/auth-required-pristine-projects
bash scripts/local-ci.sh
```

New `test:lifecycle` covers blank drafts, generated UUIDs, changing/reverting content and real authored changes.
