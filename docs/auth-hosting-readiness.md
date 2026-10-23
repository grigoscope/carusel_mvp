# SwipeLab — авторизация: подготовка к внешнему хостингу

## Что уже есть в коде

- Регистрация по email + паролю (минимум 12 символов).
- Подтверждение адреса одноразовой ссылкой, после которого выполняется вход.
- Вход, выход, cookie-сессия HttpOnly и отдельный CSRF-токен.
- Восстановление пароля с отзывом существующих сессий.
- Persistent PostgreSQL/SQLite (только dev) rate limiting, защита от подбора.
- Личный кабинет, ручные облачные копии проектов (это **не** автоматическая синхронизация).

В шапке отображается «Войти». На хосте без настроенной авторизации открывается честное уведомление с кнопкой повторной проверки. Ни новый аккаунт, ни email, ни проект не создаются без работающего backend.

## Почему на Raspberry вход пока не работает

Текущий `carusel.service` не задаёт PostgreSQL, SMTP или флаги авторизации. Это ожидаемое состояние: публикация PR с интерфейсом **сама по себе не включает регистрацию**. Не включайте публичные аккаунты на Raspberry, пока не подготовлен отдельный HTTPS-домен, PostgreSQL, почта и миграции. Локальные проекты остаются доступными и не удаляются.

## Пример необходимых переменных окружения (НЕ записывать секреты в Git)

```dotenv
CARUSEL_ENV=production
CARUSEL_ACCOUNTS_ENABLED=1
CARUSEL_ACCOUNTS_PUBLIC_READY=1
CARUSEL_DATABASE_URL=postgresql+psycopg://USER:PASSWORD@DB_HOST:5432/swipelab?sslmode=require
CARUSEL_TRUSTED_ORIGINS=https://YOUR-APP.example
CARUSEL_APP_PUBLIC_URL=https://YOUR-APP.example
CARUSEL_AUTH_RATE_SECRET=PASTE_UNIQUE_RANDOM_SECRET_OF_AT_LEAST_32_CHARACTERS
CARUSEL_SMTP_HOST=YOUR_SMTP_HOST
CARUSEL_SMTP_PORT=587
CARUSEL_SMTP_SECURITY=starttls
CARUSEL_SMTP_USER=YOUR_SMTP_USER
CARUSEL_SMTP_PASSWORD=YOUR_SMTP_PASSWORD
CARUSEL_SMTP_FROM=YOUR_VERIFIED_SENDER_ADDRESS
```

Use a strong independently generated random rate-limit secret and unique DB and mail credentials. Set these in the hosting provider's private Environment/Secrets UI — never commit a populated .env.

### Before turning public auth on

1. Prepare a separate hosting/staging instance and trusted HTTPS hostname (all frontend and API routes should use **one origin**, served through FastAPI or a correctly configured reverse proxy).
2. Create a persistent PostgreSQL database and test connectivity through `postgresql+psycopg://...`.
3. Configure **real SMTP** with verified sender and TLS; test delivery to at least one inbox and spam folder.
4. Run schema migrations on the target DB **before enabling traffic**:

   ```bash
   cd backend
   python -m app.db_setup
   ```

   This performs `alembic upgrade head` on an empty DB; back up any existing DB. **Do not run create_all on production.**
5. Set environment variables listed above, including `CARUSEL_ACCOUNTS_PUBLIC_READY=1` **last**.
6. Launch FastAPI with `CARUSEL_ENV=production` and proper proxy header/TLS configuration.
7. Visit `https://YOUR-APP.example/api/v1/features` — expect `{"accounts_enabled":true}`. If false, check env, database driver, TLS sender and origins.
8. Test full browser flow: register -> email -> verify -> automatically logged in -> reload -> logout -> login -> reset password -> login again; verify that sessions are revoked on reset.
9. Test one project manually transferred to the account and restored to another browser. Do not assume autosync.
10. Check real production logs without recording secrets or password-reset tokens.

### Minimum deployment requirements
- Auth fails closed if `CARUSEL_ACCOUNTS_ENABLED` or `CARUSEL_ACCOUNTS_PUBLIC_READY` is missing.
- On production, features only advertises accounts after PostgreSQL driver URL, trusted public origin, valid HTTPS email link base, TLS SMTP user/password, and >=32-character rate-limit secret have been configured.
- A positive `/features` means the environment is configured, not that SMTP delivery and DB migrations are guaranteed. Test them end to end.

## Free deployment providers reviewed in October 2026
- **Koyeb + Neon:** one free Koyeb web instance and free Neon PostgreSQL. Koyeb docs say port 25 is blocked; encrypted SMTP on **587** is supported. Free instance has limited CPU and sleep behaviour.
- **Render Free + Neon:** technically supports Python app + PostgreSQL, but **Render Free blocks outbound SMTP on ports 25, 465 and 587**. Current SwipeLab email flow won't work there unless SMTP provider supports an available alternative port or email is migrated to an HTTPS transactional email API.
- **Oracle Cloud Always Free:** more involved VPS administration, but VM can host frontend/backend and SMTP relay (subject to outbound email restrictions of the provider and chosen service).
- **Railway Free:** $1 monthly usage credit after trial; not guaranteed to cover always-on FastAPI + DB. Hobby has a monthly fee.

No deployment has been made in this PR. The search dialog and account entry can be tested locally, and Raspberry must remain auth-disabled until a dedicated rollout decision.
