<div align="center">

<img src="frontend/public/favicon.svg" width="72" alt="SwipeLab logo" />

# SwipeLab

**A focused studio for social-media carousels.**
Write your points, pick a style, edit right on the slide and export ready-to-post images.

![React](https://img.shields.io/badge/React_19-20232a?logo=react&logoColor=61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646cff?logo=vite&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169e1?logo=postgresql&logoColor=white)

<img src="docs/assets/editor.jpg" alt="SwipeLab slide editor" width="100%" />

</div>

## What it does

Carousels are one of the best-performing post formats on Instagram, LinkedIn, Threads and Telegram, but making them in a general-purpose design tool is slow. SwipeLab turns the job into a short guided flow:

1. **Idea.** Pick a structure: step-by-step guide, case study, list of tips, or start from scratch.
2. **Slides.** Fill in a cover, the middle cards and a closing slide. Reorder cards by dragging.
3. **Style.** Choose one of 14 themes, a platform format and your @handle.
4. **Editor.** Click any text on the slide to type, drag and resize blocks, drop in photos, then export.

<img src="docs/assets/slides.jpg" alt="Example carousel exported from SwipeLab" width="100%" />

<sub>An example carousel exported straight from the editor (1080 × 1350 PNG).</sub>

## Features

**Editing on the canvas**
- Type directly on the slide; drag, resize and scale text blocks with handles and snap guides.
- Inline formatting: bold, italic, strikethrough and monospace, stored as safe Markdown.
- Photos: paste from the clipboard, drag and drop, or upload; move, resize, rotate, or use as a full-slide background.
- Custom fonts per text block, including fonts the user uploads.
- Undo / redo with grouped steps (`Ctrl+Z`, `Ctrl+Shift+Z`).

**Formats and export**
- Presets for Instagram (4:5, 1:1, Stories), LinkedIn, Threads, Telegram, Facebook and YouTube, plus any custom ratio.
- Export the current slide as PNG, the whole carousel as a ZIP of PNGs, or a multi-page PDF.
- One Canvas renderer is used for the preview and every export, so what you see is exactly what you download.

**Projects and accounts**
- Project library with search, favourites, renaming, duplication and JSON backups.
- Email/password accounts with email verification and password reset.
- Projects are stored in the cloud with optimistic concurrency, so two tabs never silently overwrite each other.

**AI (optional)**
- Describe an idea by voice or text and get a structured draft carousel. The prompt forbids invented facts, statistics and quotes.
- Disabled by default; requires a server-side OpenAI key and a Premium account.

<table>
  <tr>
    <td><img src="docs/assets/composer.jpg" alt="Slide composer" /></td>
    <td><img src="docs/assets/design.jpg" alt="Theme picker" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Slide composer</sub></td>
    <td align="center"><sub>Themes and formats</sub></td>
  </tr>
</table>

> The interface is currently in Russian; the code, API and this documentation are in English.

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, HTML Canvas rendering, no UI framework |
| Backend | Python 3.11+, FastAPI, Pydantic v2, SQLAlchemy 2, Alembic |
| Database | PostgreSQL (production), SQLite (local development) |
| Email | SMTP or Resend HTTPS API |
| AI | OpenAI Chat Completions with JSON-schema structured output |
| Packaging | Multi-stage Dockerfile: one container serves the API and the built frontend |

### Security notes

- Passwords are hashed with scrypt and a per-user salt.
- Sessions are random tokens in `HttpOnly`, `SameSite` cookies; only token hashes are stored.
- State-changing requests require a CSRF token and a trusted `Origin`.
- Rate limits on sign-up, sign-in, verification and password reset, keyed by HMAC-hashed IP and email.
- Verification and reset tokens are single-use and sent in the URL fragment, so they never reach server logs.

## Running locally

You need Python 3.11+, Node.js 20+ and Docker (only for the local mail catcher).

**1. Start a local mail catcher** so you can confirm the sign-up email:

```bash
docker run --rm -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit
```

**2. Start the API** in a second terminal:

```bash
cd backend
python -m venv .venv
.venv/bin/pip install -r requirements-dev.txt

export CARUSEL_ACCOUNTS_ENABLED=1
export CARUSEL_DATABASE_URL=sqlite:///./swipelab-dev.db
export CARUSEL_APP_PUBLIC_URL=http://localhost:5173
export CARUSEL_TRUSTED_ORIGINS=http://localhost:5173
export CARUSEL_SMTP_HOST=localhost
export CARUSEL_SMTP_PORT=1025
export CARUSEL_SMTP_SECURITY=none
export CARUSEL_SMTP_FROM=hello@swipelab.test

.venv/bin/python -m app.db_setup        # apply database migrations
.venv/bin/uvicorn app.main:app --reload --port 8000
```

**3. Start the web app** in a third terminal:

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173, sign up, and confirm your email from the Mailpit inbox at http://localhost:8025. The API documentation is at http://localhost:8000/docs.

To enable AI generation, also set `CARUSEL_AI_ENABLED=1` and `CARUSEL_OPENAI_API_KEY`, and mark your local account as `premium` in the database.

## Tests

```bash
bash scripts/local-ci.sh
```

This runs the backend test suite (pytest), the frontend unit tests (Node test runner), a TypeScript check and a production build.

## Project structure

```
backend/
  app/main.py            FastAPI app and static file serving
  app/accounts_api.py    sign-up, sign-in, sessions and cloud projects
  app/ai_service.py      AI carousel drafts with strict JSON validation
  migrations/            Alembic database migrations
  tests/
frontend/
  src/App.tsx            the editor and the guided flow
  src/canvas.ts          the single renderer for preview and export
  src/export.ts          PNG, ZIP and PDF export
  src/cloudWriteQueue.ts serialized autosave with revision checks
  tests/
docs/                    deployment and development notes (in Russian)
Dockerfile               production image
```

## Status

SwipeLab was built and run as a solo side project in 2026. The hosted version has been shut down, and the code is published here as a portfolio project. Pull requests are not actively reviewed, but issues and forks are welcome.

Built by [@grigoscope](https://github.com/grigoscope).
