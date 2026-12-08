"""Service layer orchestrating AtmoSync Command Centre endpoints."""
from __future__ import annotations

from typing import Any

from backend.app.core.config import settings
from backend.app.core.exceptions import ResourceNotFoundError
from backend.app.repositories.snowflake_repo import SnowflakeRepository
from backend.app.services.pipeline_health import _check_superset, build_pipeline_health
from backend.app.services.routing_provider import (
    enrich_route_with_navigation,
    evaluate_container_decision,
    get_routing_provider_status,
)
from shared.alerting import ConsoleAlertNotifier, CriticalAlertManager


class CommandCentreService:
    """Thin orchestration layer over SnowflakeRepository and CriticalAlertManager."""

    def __init__(self, repo: SnowflakeRepository | None = None) -> None:
        self.repo = repo or SnowflakeRepository()

    def get_health(self) -> dict[str, Any]:
        ok, detail = self.repo.check_health()
        return {
            "status": "ok" if ok else "degraded",
            "service": settings.app_name,
            "version": settings.app_version,
            "snowflake_connected": ok,
            "snowflake_detail": detail,
            "superset_url": settings.superset_url,
            "streamlit_url": settings.streamlit_url,
        }

    def get_pipeline_health(self) -> dict[str, Any]:
        return build_pipeline_health(self.repo, settings.superset_url)

    def get_superset_health(self) -> dict[str, Any]:
        return _check_superset(settings.superset_url)

    def get_routes_navigation(self, container_id: str | None = None) -> dict[str, Any]:
        containers = self.repo.get_arbitrage_containers()
        if container_id:
            containers = [c for c in containers if c.get("container_id") == container_id]
        raw_routes = self.repo.get_route_options(container_id=container_id)
        enriched = [enrich_route_with_navigation(r) for r in raw_routes]

        container_decisions = []
        for c in containers:
            cid = c.get("container_id")
            c_routes = [r for r in enriched if r.get("container_id") == cid]
            decision = evaluate_container_decision(c, c_routes)
            container_decisions.append({**c, **decision})

        return {
            "provider": get_routing_provider_status(),
            "containers": container_decisions,
            "routes": enriched,
        }

    def get_overview(self) -> dict[str, Any]:
        containers = self.repo.get_arbitrage_containers()
        dq = self.repo.get_data_quality_summary(include_details=False)
        total_readings = self.repo.get_total_sensor_readings_count()

        critical = sum(1 for c in containers if c.get("risk_level") == "CRITICAL")
        warning = sum(1 for c in containers if c.get("risk_level") == "WARNING")
        normal = sum(1 for c in containers if c.get("risk_level") == "NORMAL")
        reroute = sum(1 for c in containers if c.get("is_reroute_candidate"))
        net_benefit = round(
            sum(
                float(c.get("estimated_net_benefit") or 0.0)
                for c in containers
                if c.get("is_reroute_candidate")
            ),
            2,
        )
        latest_ts = max(
            (str(c.get("recorded_at")) for c in containers if c.get("recorded_at")),
            default=None,
        )
        return {
            "containers_monitored": len(containers),
            "critical_risk_containers": critical,
            "warning_risk_containers": warning,
            "normal_risk_containers": normal,
            "reroute_candidates": reroute,
            "total_net_arbitrage_benefit": net_benefit,
            "total_sensor_readings": total_readings,
            "data_quality_pass_rate_pct": dq["pass_rate_pct"],
            "latest_recorded_at": latest_ts,
            "data_source_note": (
                "Telemetry & risk from Snowflake ATMOSYNC_DB; market prices, distances & "
                "transit durations are SIMULATED_REFERENCE_DATA (no live GPS)."
            ),
            "containers": containers,
        }

    def list_containers(self) -> list[dict[str, Any]]:
        return self.repo.get_arbitrage_containers()

    def get_container(self, container_id: str) -> dict[str, Any]:
        row = self.repo.get_container_by_id(container_id)
        if row is None:
            raise ResourceNotFoundError(f"Container '{container_id}' not found.")
        return row

    def get_container_sensors(self, container_id: str, limit: int = 100) -> list[dict[str, Any]]:
        rows = self.repo.get_container_sensors(container_id, limit=limit)
        if not rows:
            raise ResourceNotFoundError(f"No sensor readings found for '{container_id}'.")
        return rows

    def get_container_risk(self, container_id: str, limit: int = 100) -> list[dict[str, Any]]:
        rows = self.repo.get_container_risk_history(container_id, limit=limit)
        if not rows:
            raise ResourceNotFoundError(f"No spoilage risk history found for '{container_id}'.")
        return rows

    def list_routes(self, container_id: str | None = None) -> list[dict[str, Any]]:
        return self.repo.get_route_options(container_id=container_id)

    def get_route_recommendations(self) -> list[dict[str, Any]]:
        return self.repo.get_arbitrage_containers()

    def get_alerts(self) -> list[dict[str, Any]]:
        containers = self.repo.get_arbitrage_containers()
        mgr = CriticalAlertManager(
            notifier=ConsoleAlertNotifier(),
            trigger_levels=("CRITICAL", "WARNING"),
        )
        outcomes = mgr.evaluate_records(containers)
        return [
            {
                "container_id": o.alert.container_id,
                "shipment_id": o.alert.shipment_id,
                "commodity": o.alert.commodity,
                "risk_level": o.alert.risk_level,
                "timestamp": o.alert.timestamp,
                "spoilage_score": o.alert.spoilage_score,
                "estimated_time_to_spoilage_hours": o.alert.estimated_time_to_spoilage_hours,
                "recommended_destination": o.alert.recommended_destination,
                "status": o.status,
                "channel": o.channel,
                "message": o.alert.format_message(),
            }
            for o in outcomes
        ]

    def get_data_quality(self, limit: int = 50) -> dict[str, Any]:
        return self.repo.get_data_quality_summary(limit=limit)
