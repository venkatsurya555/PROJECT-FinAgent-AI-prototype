import os
from functools import lru_cache
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "FinAgent AI"
    APP_TAGLINE: str = "Detect. Investigate. Explain. Decide."
    ENVIRONMENT: str = "development"
    DEBUG: bool = True
    SECRET_KEY: str = "finagent-dev-secret-key-change-in-production-9f8e7d6c5b4a"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720

    DATABASE_URL: str = "sqlite:///./finagent.db"
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000"

    # Optional LLM provider config (never exposed to frontend)
    LLM_PROVIDER: str = "none"
    LLM_API_KEY: str = ""
    LLM_MODEL: str = "gpt-4o-mini"
    LLM_BASE_URL: str = ""

    # Detection engine defaults
    DETECTION_CONTAMINATION: float = 0.12
    DETECTION_LARGE_TX_MULTIPLIER: float = 3.5
    DETECTION_RAPID_WINDOW_MINUTES: int = 15
    DETECTION_RAPID_TX_COUNT: int = 3
    DETECTION_SPLIT_WINDOW_HOURS: int = 24
    DETECTION_SPLIT_MIN_COUNT: int = 3

    REPORTS_DIR: str = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "generated_reports")

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def llm_enabled(self) -> bool:
        return self.LLM_PROVIDER.lower() not in ("", "none", "disabled", "rule_based") and bool(
            self.LLM_API_KEY or self.LLM_PROVIDER.lower() == "ollama"
        )


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    os.makedirs(settings.REPORTS_DIR, exist_ok=True)
    return settings
