FROM node:24-bookworm-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=secret,id=build_ca,target=/etc/ssl/certs/ca-certificates.crt NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt npm ci --no-audit --no-fund
COPY frontend/index.html frontend/vite.config.js ./
COPY frontend/src ./src
COPY frontend/public ./public
RUN VITE_API_BASE=/api VITE_DEMO=false npm run build

FROM python:3.13-slim
ENV ENVIRONMENT=production ZZU_DEBUG=false AUTO_CREATE_SCHEMA=false \
    FRONTEND_DIST=/app/dist PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY backend/pyproject.toml backend/alembic.ini ./
COPY backend/app ./app
COPY backend/alembic ./alembic
RUN --mount=type=secret,id=build_ca,target=/etc/ssl/certs/ca-certificates.crt PIP_CERT=/etc/ssl/certs/ca-certificates.crt pip install --no-cache-dir ".[postgres,s3]" && mkdir uploads && chown 10001 uploads
COPY --from=web /web/dist ./dist
RUN chmod -R a+rX app alembic alembic.ini dist
USER 10001
EXPOSE 10000
CMD ["python", "-m", "app.serve"]
