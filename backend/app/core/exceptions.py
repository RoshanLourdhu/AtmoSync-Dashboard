"""Custom domain exceptions and FastAPI error handlers."""
from __future__ import annotations

import logging
from fastapi import Request
from fastapi.responses import JSONResponse

logger = logging.getLogger("atmosync.backend")


class ResourceNotFoundError(Exception):
    """Raised when a requested container or resource does not exist."""


class DataSourceUnavailableError(Exception):
    """Raised when Snowflake is unreachable or misconfigured."""


async def not_found_handler(_request: Request, exc: ResourceNotFoundError) -> JSONResponse:
    return JSONResponse(status_code=404, content={"detail": str(exc)})


async def datasource_error_handler(
    _request: Request, exc: DataSourceUnavailableError
) -> JSONResponse:
    logger.error("Data source error: %s", exc)
    return JSONResponse(status_code=503, content={"detail": str(exc)})
