"""Runtime configuration, loaded from environment variables / .env."""
from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Clinova EDC"
    environment: str = "development"

    # PostgreSQL is the production database. SQLite is accepted for local demos only.
    database_url: str = "postgresql+psycopg://clinova:clinova@localhost:5432/clinova"

    secret_key: str = "change-me-in-production-use-a-64-char-random-string"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 30  # 21 CFR 11.300 — session limits

    # Password / account controls (21 CFR 11.300)
    password_min_length: int = 10
    password_expiry_days: int = 90
    max_failed_logins: int = 5
    lockout_minutes: int = 30

    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    frontend_url: str = "http://localhost:5173"
    upload_dir: str = "uploads"

    # Outbound mail. When smtp_host is blank, mail is written to the outbox table only.
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = "Clinova EDC <no-reply@clinova.com>"
    smtp_tls: bool = True

    # AI (CRF drafting from protocol text, AI-assisted data entry). Groq's OpenAI-compatible API is used.
    # Leave GROQ_API_KEY blank to use the built-in rule-based parser and extractor instead.
    groq_api_key: str = ""
    groq_model: str = "llama-3.3-70b-versatile"
    groq_base_url: str = "https://api.groq.com/openai/v1"
    ai_timeout_seconds: int = 60

    seed_demo_data: bool = True

    @field_validator("database_url")
    @classmethod
    def _psycopg_driver(cls, v: str) -> str:
        # Render / Heroku hand out postgres:// or postgresql:// URLs; SQLAlchemy needs the psycopg 3 driver name.
        for prefix in ("postgres://", "postgresql://"):
            if v.startswith(prefix):
                return "postgresql+psycopg://" + v[len(prefix):]
        return v


@lru_cache
def get_settings() -> Settings:
    return Settings()
