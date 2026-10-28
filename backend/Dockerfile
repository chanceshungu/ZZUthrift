# ZZU Thrift API
FROM python:3.13-slim
# Production-safe default. docker-compose.yml overrides for local development.
ENV ENVIRONMENT=production

WORKDIR /app
COPY pyproject.toml .
COPY app ./app
COPY alembic.ini .
COPY alembic ./alembic
RUN pip install --no-cache-dir ".[postgres,s3]"

# WebSockets need >=1 persistent worker; a single uvicorn process is right
# for the in-process ConnectionManager. Scale vertically before horizontally.
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
