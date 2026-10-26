# Stage 1: React production bundle (frontend and API served from ONE origin).
FROM node:22-alpine AS frontend-builder
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# Stage 2: tiny Python runtime; Node and dev dependencies remain in builder.
FROM python:3.12-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    CARUSEL_ENV=production \
    PYTHONPATH=/app/backend \
    PORT=8000
WORKDIR /app
COPY backend/requirements.txt /app/backend/requirements.txt
RUN python -m pip install --no-cache-dir -r /app/backend/requirements.txt
COPY backend/app/ /app/backend/app/
COPY backend/alembic.ini /app/backend/alembic.ini
COPY backend/migrations/ /app/backend/migrations/
COPY --from=frontend-builder /build/frontend/dist/ /app/frontend/dist/
COPY scripts/deploy/entrypoint.sh /app/scripts/deploy/entrypoint.sh
RUN chmod 755 /app/scripts/deploy/entrypoint.sh \
    && useradd --uid 10001 --create-home swipelab \
    && chown -R swipelab:swipelab /app
USER swipelab
EXPOSE 8000
CMD ["/app/scripts/deploy/entrypoint.sh"]
