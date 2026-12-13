"""Unit tests for the AtmoSync FastAPI Command Centre backend."""
from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.core.exceptions import DataSourceUnavailableError
from backend.app.main import app
from backend.app.routers.api import get_service
from backend.app.services.command_centre_service import CommandCentreService


class _FakeRepo:
    def check_health(self):
        return True, "Connected to ATMOSYNC_DB (COMPUTE_WH)"

    def get_latest_ingestion_timestamps(self):
        return {
            "latest_event_at": "2026-12-02T05:00:00+00:00",
            "latest_ingested_at": "2026-12-02T05:00:05+00:00",
            "raw_row_count": 96,
        }

    def get_arbitrage_containers(self):
        return [
            {
                "container_id": "C003",
                "shipment_id": "SHIP-1003",
                "commodity": "Bananas",
                "temperature": 15.2,
                "humidity": 87.0,
                "vibration": 0.19,
                "recorded_at": "2026-11-30T10:37:46+00:00",
                "risk_level": "CRITICAL",
                "spoilage_score": 0.7,
                "estimated_time_to_spoilage_hours": 65.4,
                "estimated_remaining_shelf_life": 54.5,
                "origin_city": "Hosur",
                "recommended_destination": "Chennai",
                "distance_km": 310.0,
                "transit_hours": 7.0,
                "is_route_feasible": True,
                "expected_gross_revenue": 318000.0,
                "estimated_transport_cost": 36000.0,
                "estimated_net_revenue": 282000.0,
                "estimated_net_benefit": 3000.0,
                "financial_opportunity_status": "PROFITABLE_REROUTE",
                "logistics_action_recommendation": "REROUTE_TO_CHENNAI",
                "is_reroute_candidate": True,
                "data_source_label": "SIMULATED_REFERENCE_DATA",
            }
        ]

    def get_container_by_id(self, cid: str):
        for c in self.get_arbitrage_containers():
            if c["container_id"] == cid:
                return c
        return None

    def get_container_sensors(self, cid: str, limit: int = 100):
        if cid != "C003":
            return []
        return [
            {
                "container_id": "C003",
                "shipment_id": "SHIP-1003",
                "commodity": "Bananas",
                "temperature": 15.2,
                "humidity": 87.0,
                "vibration": 0.19,
                "recorded_at": "2026-11-30T10:37:46+00:00",
                "ingested_at": "2026-11-30T02:37:44-08:00",
            }
        ]

    def get_total_sensor_readings_count(self):
        return 93

    def get_container_risk_history(self, cid: str, limit: int = 100):
        if cid != "C003":
            return []
        return [
            {
                "container_id": "C003",
                "shipment_id": "SHIP-1003",
                "commodity": "Bananas",
                "temperature": 15.2,
                "humidity": 87.0,
                "vibration": 0.19,
                "recorded_at": "2026-11-30T10:37:46+00:00",
                "spoilage_score": 0.7,
                "risk_level": "CRITICAL",
                "estimated_time_to_spoilage_hours": 65.4,
                "estimated_remaining_shelf_life": 54.5,
            }
        ]

    def get_route_options(self, container_id=None):
        rows = [
            {
                "container_id": "C003",
                "shipment_id": "SHIP-1003",
                "commodity": "Bananas",
                "risk_level": "CRITICAL",
                "spoilage_score": 0.7,
                "estimated_time_to_spoilage_hours": 65.4,
                "origin_city": "Hosur",
                "destination_city": "Chennai",
                "is_baseline_destination": False,
                "market_price_per_kg": 53.0,
                "shipment_quantity_kg": 6000.0,
                "distance_km": 310.0,
                "transit_hours": 7.0,
                "transportation_cost_per_kg": 6.0,
                "safety_margin_hours": 4.0,
                "is_route_feasible": True,
                "expected_gross_revenue": 318000.0,
                "estimated_transport_cost": 36000.0,
                "estimated_net_revenue": 282000.0,
                "estimated_net_benefit": 3000.0,
                "financial_opportunity_status": "PROFITABLE_REROUTE",
                "data_source_label": "SIMULATED_REFERENCE_DATA",
            }
        ]
        if container_id:
            return [r for r in rows if r["container_id"] == container_id]
        return rows

    def get_data_quality_summary(self, limit: int = 50, include_details: bool = True):
        return {
            "total_events": 93,
            "pass_count": 92,
            "warning_count": 1,
            "fail_count": 0,
            "pass_rate_pct": 98.92,
            "duplicate_events": 0,
            "temp_anomalies": 1,
            "vibration_alerts": 0,
            "recent_records": [],
        }


def _client() -> TestClient:
    app.dependency_overrides[get_service] = lambda: CommandCentreService(repo=_FakeRepo())
    return TestClient(app)


def test_all_10_read_only_endpoints() -> None:
    client = _client()
    try:
        assert client.get("/api/health").json()["snowflake_connected"] is True
        ov = client.get("/api/overview").json()
        assert ov["containers_monitored"] == 1
        assert ov["critical_risk_containers"] == 1
        assert ov["total_net_arbitrage_benefit"] == 3000.0

        assert len(client.get("/api/containers").json()) == 1
        assert client.get("/api/containers/C003").status_code == 200
        assert client.get("/api/containers/MISSING").status_code == 404
        assert len(client.get("/api/containers/C003/sensors").json()) == 1
        assert len(client.get("/api/containers/C003/risk").json()) == 1
        assert len(client.get("/api/routes").json()) == 1
        assert len(client.get("/api/routes/recommendations").json()) == 1

        alerts = client.get("/api/alerts").json()
        assert len(alerts) == 1
        assert alerts[0]["risk_level"] == "CRITICAL"

        dq = client.get("/api/data-quality").json()
        assert dq["pass_rate_pct"] == 98.92

        artifacts = client.get("/api/data-quality/artifacts").json()
        assert artifacts["yaml_config_validation"]["status"] == "Passed"
        assert artifacts["json_report_status"] == "loaded"
        assert len(artifacts["schema_validation"]["required_fields"]) == 7

        pipe = client.get("/api/pipeline/health").json()
        assert pipe["overall_status"] in ("LIVE", "DELAYED", "OFFLINE", "ERROR")
        assert set(["docker", "kafka", "kafka_topic", "sensor_simulator", "kafka_consumer", "snowflake", "dbt", "fastapi", "superset", "react_frontend"]).issubset(pipe["services"].keys())

        sup = client.get("/api/superset/health").json()
        assert sup["status"] in ("LIVE", "OFFLINE", "ERROR")
        assert "dashboard_reachable" in sup

        nav = client.get("/api/routes/navigation").json()
        assert nav["provider"]["traffic_mode"] in ("SIMULATED", "LIVE")
        assert len(nav["routes"]) == 1
        assert len(nav["routes"][0]["polyline"]) >= 2
        assert nav["containers"][0]["decision"] in (
            "CONTINUE CURRENT ROUTE",
            "REROUTE TO ALTERNATIVE MARKET",
            "HOLD / REVIEW",
        )
    finally:
        app.dependency_overrides.clear()


def test_datasource_unavailable_returns_503() -> None:
    class _BrokenRepo(_FakeRepo):
        def get_arbitrage_containers(self):
            raise DataSourceUnavailableError("Snowflake offline")

    app.dependency_overrides[get_service] = lambda: CommandCentreService(repo=_BrokenRepo())
    client = TestClient(app)
    try:
        resp = client.get("/api/containers")
        assert resp.status_code == 503
        assert "Snowflake offline" in resp.json()["detail"]
    finally:
        app.dependency_overrides.clear()


def test_snowflake_repo_returns_latest_history_in_chronological_order() -> None:
    from backend.app.repositories.snowflake_repo import SnowflakeRepository

    captured_sql: list[str] = []

    class _MockRepo(SnowflakeRepository):
        def _query(self, sql: str, params=()):
            captured_sql.append(sql)
            return [
                {"recorded_at": "2026-12-04T12:00:10+00:00", "temperature": 14.2},
                {"recorded_at": "2026-12-04T12:00:05+00:00", "temperature": 14.0},
            ]

    repo = _MockRepo(db="ATMOSYNC_DB", staging="ANALYTICS_STAGING", marts="ANALYTICS_MARTS")
    sensors = repo.get_container_sensors("C003", limit=50)
    risk = repo.get_container_risk_history("C003", limit=50)

    assert "ORDER BY RECORDED_AT DESC" in captured_sql[0]
    assert "ORDER BY RECORDED_AT DESC" in captured_sql[1]
    assert [r["recorded_at"] for r in sensors] == ["2026-12-04T12:00:05+00:00", "2026-12-04T12:00:10+00:00"]
    assert [r["recorded_at"] for r in risk] == ["2026-12-04T12:00:05+00:00", "2026-12-04T12:00:10+00:00"]


def test_snowflake_repo_reuses_thread_connection_and_retries_stale_session(monkeypatch) -> None:
    from backend.app.repositories import snowflake_repo as sr

    sr.SnowflakeRepository._discard_thread_connection()
    connect_calls = 0

    class _FakeCursor:
        description = [("VAL",)]

        def __init__(self, fail_first: bool) -> None:
            self._fail_first = fail_first

        def execute(self, sql: str, params=()):
            if self._fail_first:
                raise RuntimeError("session expired")

        def fetchall(self):
            return [(42,)]

        def close(self):
            pass

    class _FakeConn:
        def __init__(self, fail_first: bool = False) -> None:
            self._fail_first = fail_first
            self.closed = False

        def is_closed(self) -> bool:
            return self.closed

        def cursor(self):
            fail = self._fail_first
            self._fail_first = False
            return _FakeCursor(fail)

        def close(self):
            self.closed = True

    def _fake_connect():
        nonlocal connect_calls
        connect_calls += 1
        return _FakeConn(fail_first=False)

    class _Err(Exception):
        pass

    monkeypatch.setattr(sr, "_load_snowflake_helpers", lambda: (_Err, _fake_connect))
    repo = sr.SnowflakeRepository(db="ATMOSYNC_DB", staging="ANALYTICS_STAGING", marts="ANALYTICS_MARTS")

    assert repo._query("SELECT 1 AS VAL") == [{"val": 42}]
    assert repo._query("SELECT 2 AS VAL") == [{"val": 42}]
    assert connect_calls == 1

    # Simulate stale session on the cached connection -> should discard, reconnect once, and succeed
    sr._thread_local.conn = _FakeConn(fail_first=True)
    assert repo._query("SELECT 3 AS VAL") == [{"val": 42}]
    assert connect_calls == 2
    sr.SnowflakeRepository._discard_thread_connection()


def test_cors_allows_render_frontend_even_when_env_adds_other_origins(monkeypatch) -> None:
    import importlib
    import backend.app.core.config as cfg
    import backend.app.main as main_mod

    monkeypatch.setenv("CORS_ORIGINS", "https://custom.example.com, *")
    importlib.reload(cfg)
    importlib.reload(main_mod)
    test_app = main_mod.create_app()
    test_app.dependency_overrides[get_service] = lambda: CommandCentreService(repo=_FakeRepo())
    client = TestClient(test_app)

    origin = "https://atmosync-dashboard-1.onrender.com"
    opt = client.options(
        "/api/overview",
        headers={"Origin": origin, "Access-Control-Request-Method": "GET"},
    )
    assert opt.status_code == 200
    assert opt.headers.get("access-control-allow-origin") == origin

    get_resp = client.get("/api/overview", headers={"Origin": origin})
    assert get_resp.status_code == 200
    assert get_resp.headers.get("access-control-allow-origin") == origin

    evil = client.get("/api/overview", headers={"Origin": "https://evil.example.com"})
    assert evil.headers.get("access-control-allow-origin") is None
