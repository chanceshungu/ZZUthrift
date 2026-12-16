# ZZU Thrift API
FROM python:3.13-slim
# Production-safe default. docker-compose.yml overrides for local development.
ENV ENVIRONMENT=production

WORKDIR /app
ENV UV_PROJECT_ENVIRONMENT=/opt/venv PATH="/opt/venv/bin:$PATH"
COPY pyproject.toml uv.lock ./
RUN --mount=type=secret,id=build_ca,target=/etc/ssl/certs/ca-certificates.crt \
    PIP_CERT=/etc/ssl/certs/ca-certificates.crt pip install --no-cache-dir uv==0.13.9 && \
    uv sync --locked --system-certs --no-cache --no-python-downloads \
        --no-install-project --no-dev --extra postgres --extra s3 && \
    pip uninstall -y uv
COPY alembic.ini ./
COPY app ./app
COPY alembic ./alembic

# WebSockets need >=1 persistent worker; a single uvicorn process is right
# for the in-process ConnectionManager. Scale vertically before horizontally.
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
