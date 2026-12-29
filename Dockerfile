# syntax=docker/dockerfile:1.20
FROM node:24-bookworm-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=secret,id=build_ca,target=/etc/ssl/certs/ca-certificates.crt NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt npm ci --no-audit --no-fund
COPY --parents frontend/./index.html frontend/./vite.config.js frontend/./src frontend/./public ./
RUN VITE_API_BASE=/api VITE_DEMO=false npm run build

FROM python:3.13-slim
ENV ENVIRONMENT=production ZZU_DEBUG=false AUTO_CREATE_SCHEMA=false \
    FRONTEND_DIST=/app/dist PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
ENV UV_PROJECT_ENVIRONMENT=/opt/venv PATH="/opt/venv/bin:$PATH"
COPY backend/pyproject.toml backend/uv.lock ./
RUN --mount=type=secret,id=build_ca,target=/etc/ssl/certs/ca-certificates.crt \
    PIP_CERT=/etc/ssl/certs/ca-certificates.crt pip install --no-cache-dir uv==0.13.9 && \
    uv sync --locked --system-certs --no-cache --no-python-downloads \
        --no-install-project --no-dev --extra postgres --extra s3 && \
    pip uninstall -y uv
COPY --parents backend/./alembic.ini backend/./app backend/./alembic ./
COPY --from=web /web/dist ./dist
RUN mkdir uploads && chown 10001 uploads && chmod -R a+rX app alembic alembic.ini dist
# app.backup uses pg_dump. Its major version must be at least the database's (render.yaml).
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client-17 && \
    rm -rf /var/lib/apt/lists/*
USER 10001
EXPOSE 10000
CMD ["python", "-m", "app.serve"]
