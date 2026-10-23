# SwipeLab Premium AI: staging and release checklist

## Implemented
- Dashboard mic CTA with premium sparkles.
- Independently sampled 10 percent promo hint on full page load. Auto-dismiss in 8 seconds.
- Russian browser speech recognition (where supported) and text input fallback; slide count 3–12; four structure modes.
- Non-Premium gets the existing Premium preview, NOT generation.
- Server route POST /api/v1/ai/carousels/generate requires valid session, CSRF, Account.plan=premium, the AI feature flag and server-held provider key.
- Provider receives the user text prompt, mode and count (not raw microphone audio), responds with strict JSON. Backend verifies number, lengths and content roles; no fabricated fallback.
- On success, a new local project is saved atomically and opened at stage 2 (Slide details). Failed generation never creates a project.
- Simple per-worker 30s throttling. This is NOT a cross-worker accounting or billing system.

## Backend environment (only on private staging for now)
CARUSEL_ACCOUNTS_ENABLED=1
CARUSEL_DATABASE_URL=<private configured database>
CARUSEL_AI_ENABLED=1
CARUSEL_OPENAI_API_KEY=<secret, backend only>
CARUSEL_OPENAI_MODEL=gpt-4.1-mini

The model can be changed to an available model supporting JSON schema structured output.
Never commit provider keys or expose them to the frontend. Requests to the OpenAI Chat Completions endpoint set store=false.

## Important limitations
The service does not yet have a real paid checkout, reliable subscription activation, revocation or lifecycle. New accounts have plan=free. Only an internal trusted staging test account may be set to premium in the DB. Do not add an unguarded upgrade endpoint and do not present this as a functioning subscription purchase.

The client's browser speech recognition may send AUDIO to its own speech service. The text the user submits is sent to our backend and then to the configured AI provider. Inform users in the product privacy policy before public launch.

This initial limit is per process. Production requires persistent generation quotas, multi-worker rate limits, reliable metering, abuse monitoring, billing and cost caps before making AI publicly purchasable.

## Smoke after local CI
1. Open dashboard: mic button and Premium badge visible. Refresh repeatedly; hint appears with probability 1/10 per load, disappears after ~8s.
2. Free user: mic -> text prompt -> choose 6 -> Generate. Opens Premium preview, does NOT generate or create project.
3. Speech recognition (supported Chromium): mic permission, Russian dictation, Stop, edit text; fallback without support still allows typing.
4. Internal Premium staging account + configured provider: generate 6 slides, confirm first cover/last closing, correct number and topic; adjust content in stage 2; design and export.
5. Reload: new project persists. Broken/no provider config -> error, no phantom project.
6. Test anonymous, free, CSRF mismatch, disabled feature, invalid count and prompt, per-user throttling; no provider calls for unauthorized requests.
7. After integrating auth and cloud branches, rerun full local CI, signup/login and cloud backup smoke. Do not deploy Raspberry before this.

Command: bash scripts/local-ci.sh

This document describes implemented feature-gating infrastructure; it does NOT claim billing integration or external API smoke passed.
