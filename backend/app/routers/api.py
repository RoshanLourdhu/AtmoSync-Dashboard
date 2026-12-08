"""Read-only REST API routes for the AtmoSync Command Centre."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from backend.app.schemas.models import (
    AlertItem,
    ContainerSummary,
    DataQualityArtifactsResponse,
    DataQualityOverview,
    HealthResponse,
    OverviewResponse,
    PipelineHealthResponse,
    RouteMarketOption,
    RouteNavigationResponse,
    SensorReadingPoint,
    SpoilageRiskPoint,
)
from backend.app.services.command_centre_service import CommandCentreService
from backend.app.services.data_quality_artifacts import load_data_quality_artifacts

router = APIRouter(prefix="/api", tags=["atmosync"])


def get_service() -> CommandCentreService:
    return CommandCentreService()


@router.get("/health", response_model=HealthResponse)
def health(svc: CommandCentreService = Depends(get_service)):
    return svc.get_health()


@router.get("/pipeline/health", response_model=PipelineHealthResponse)
def pipeline_health(svc: CommandCentreService = Depends(get_service)):
    return svc.get_pipeline_health()


@router.get("/superset/health")
def superset_health(svc: CommandCentreService = Depends(get_service)):
    return svc.get_superset_health()


@router.get("/overview", response_model=OverviewResponse)
def overview(svc: CommandCentreService = Depends(get_service)):
    return svc.get_overview()


@router.get("/containers", response_model=list[ContainerSummary])
def list_containers(svc: CommandCentreService = Depends(get_service)):
    return svc.list_containers()


@router.get("/containers/{container_id}", response_model=ContainerSummary)
def get_container(container_id: str, svc: CommandCentreService = Depends(get_service)):
    return svc.get_container(container_id)


@router.get("/containers/{container_id}/sensors", response_model=list[SensorReadingPoint])
def get_container_sensors(
    container_id: str,
    limit: int = Query(default=100, ge=1, le=500),
    svc: CommandCentreService = Depends(get_service),
):
    return svc.get_container_sensors(container_id, limit=limit)


@router.get("/containers/{container_id}/risk", response_model=list[SpoilageRiskPoint])
def get_container_risk(
    container_id: str,
    limit: int = Query(default=100, ge=1, le=500),
    svc: CommandCentreService = Depends(get_service),
):
    return svc.get_container_risk(container_id, limit=limit)


@router.get("/routes", response_model=list[RouteMarketOption])
def list_routes(
    container_id: str | None = Query(default=None),
    svc: CommandCentreService = Depends(get_service),
):
    return svc.list_routes(container_id=container_id)


@router.get("/routes/recommendations", response_model=list[ContainerSummary])
def route_recommendations(svc: CommandCentreService = Depends(get_service)):
    return svc.get_route_recommendations()


@router.get("/routes/navigation", response_model=RouteNavigationResponse)
def routes_navigation(
    container_id: str | None = Query(default=None),
    svc: CommandCentreService = Depends(get_service),
):
    return svc.get_routes_navigation(container_id=container_id)


@router.get("/alerts", response_model=list[AlertItem])
def list_alerts(svc: CommandCentreService = Depends(get_service)):
    return svc.get_alerts()


@router.get("/data-quality", response_model=DataQualityOverview)
def data_quality(
    limit: int = Query(default=50, ge=1, le=200),
    svc: CommandCentreService = Depends(get_service),
):
    return svc.get_data_quality(limit=limit)


@router.get("/data-quality/artifacts", response_model=DataQualityArtifactsResponse)
def data_quality_artifacts():
    return load_data_quality_artifacts()
