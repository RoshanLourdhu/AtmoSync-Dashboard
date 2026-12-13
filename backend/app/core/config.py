"""Application settings for the AtmoSync Command Centre FastAPI backend."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[3]
load_dotenv(PROJECT_ROOT / ".env", override=False)

DEFAULT_CORS_ORIGINS: tuple[str, ...] = (
    "https://atmosync-dashboard-1.onrender.com",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
)


def _parse_cors_origins() -> tuple[str, ...]:
    """Parse comma-separated CORS_ORIGINS, preserving default origins and rejecting wildcards."""
    raw = os.getenv("CORS_ORIGINS", "").strip()
    if not raw:
        return DEFAULT_CORS_ORIGINS
    extra = [
        origin.strip().rstrip("/")
        for origin in raw.split(",")
        if origin.strip() and origin.strip() != "*"
    ]
    return tuple(dict.fromkeys((*DEFAULT_CORS_ORIGINS, *extra)))


@dataclass(frozen=True)
class Settings:
    """Backend runtime settings (never exposes secrets)."""

    app_name: str = "AtmoSync – Intelligent Cold-Chain Command Centre API"
    app_version: str = "1.0.0"
    snowflake_database: str = os.getenv("SNOWFLAKE_DATABASE", "ATMOSYNC_DB")
    staging_schema: str = os.getenv("ATMOSYNC_STAGING_SCHEMA", "ANALYTICS_STAGING")
    marts_schema: str = os.getenv("ATMOSYNC_MARTS_SCHEMA", "ANALYTICS_MARTS")
    superset_url: str = os.getenv(
        "SUPERSET_DASHBOARD_URL", "http://localhost:8088/superset/dashboard/1/"
    )
    streamlit_url: str = os.getenv("STREAMLIT_UI_URL", "http://localhost:8501/")
    cors_origins: tuple[str, ...] = field(default_factory=_parse_cors_origins)


settings = Settings()
