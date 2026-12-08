"""Application settings for the AtmoSync Command Centre FastAPI backend."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[3]
load_dotenv(PROJECT_ROOT / ".env", override=False)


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
    cors_origins: tuple[str, ...] = (
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
    )


settings = Settings()
