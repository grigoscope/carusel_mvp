# Guest mode and pristine draft behavior

Sign-in is **optional**. Guests create, open, duplicate, edit, export and
back up projects; everything is stored in this browser's localStorage.
An account only adds cloud copies (and, later, Premium).

## Expected UI flow

1. Open the main screen without an account. «Создать карусель» opens the editor immediately; no login dialog.
2. If `/api/v1/features` reports `accounts_enabled:false`, the header shows no «Войти» button at all — only the quiet «Сохраняется в этом браузере» hint.
3. The editor shows blank cover/closing templates, but **nothing is saved yet**. Click back immediately → no new card. Reload → still no new card.
4. Type into a title, change a theme, add a card or insert a photo → the project is saved at the first meaningful change and survives reload.
5. The empty dashboard offers a small «Есть сохранённая копия? Загрузить» link; with projects, «Сохранить копию» / «Загрузить копию» appear next to «Мои проекты».
6. With accounts enabled, signing in or out never closes the open editor and never touches local projects.
7. Premium and AI generation still require an account (unchanged).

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
