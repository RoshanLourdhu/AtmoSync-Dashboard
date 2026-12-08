"""FastAPI application entrypoint for AtmoSync Command Centre."""
from __future__ import annotations

import logging
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.app.core.config import settings
from backend.app.core.exceptions import (
    DataSourceUnavailableError,
    ResourceNotFoundError,
    datasource_error_handler,
    not_found_handler,
)
from backend.app.routers.api import router

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)


def create_app() -> FastAPI:
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description="Read-only operational API over AtmoSync Snowflake/dbt marts.",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_credentials=True,
        allow_methods=["GET"],
        allow_headers=["*"],
    )
    app.add_exception_handler(ResourceNotFoundError, not_found_handler)
    app.add_exception_handler(DataSourceUnavailableError, datasource_error_handler)
    app.include_router(router)
    return app


app = create_app()
