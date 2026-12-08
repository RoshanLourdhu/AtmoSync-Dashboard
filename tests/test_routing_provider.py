"""Unit tests for OSRM road routing, failure handling, and decision logic."""
from __future__ import annotations

from backend.app.services import routing_provider as rp


class _OkResponse:
    status_code = 200

    def json(self):
        return {
            "routes": [
                {
                    "distance": 314500.0,
                    "duration": 14652.0,
                    "legs": [
                        {
                            "steps": [
                                {
                                    "name": "NH48",
                                    "distance": 314500.0,
                                    "duration": 14652.0,
                                    "maneuver": {
                                        "type": "turn",
                                        "modifier": "right",
                                        "location": [78.2137, 12.5186],
                                    },
                                }
                            ]
                        }
                    ],
                    "geometry": {
                        "type": "LineString",
                        "coordinates": [
                            [77.8253, 12.7409],
                            [78.2137, 12.5186],
                            [80.2707, 13.0827],
                        ],
                    },
                }
            ]
        }


class _FailResponse:
    status_code = 503

    def json(self):
        return {}


def test_osrm_failure_never_returns_straight_line(monkeypatch, tmp_path) -> None:
    monkeypatch.setattr(rp, "_MEM_CACHE", {})
    monkeypatch.setattr(rp, "_OSRM_CACHE_FILE", tmp_path / "missing_cache.json")

    res = rp.fetch_osrm_road_route("Hosur", "Chennai", http_get=lambda *a, **kw: _FailResponse())
    assert res["is_road_geometry_verified"] is False
    assert res["route_geometry_source"] == "UNAVAILABLE"
    assert res["polyline"] == []
    assert "503" in (res["routing_error"] or "")


def test_osrm_success_returns_verified_road_polyline(monkeypatch, tmp_path) -> None:
    monkeypatch.setattr(rp, "_MEM_CACHE", {})
    monkeypatch.setattr(rp, "_OSRM_CACHE_FILE", tmp_path / "osrm_cache.json")

    res = rp.fetch_osrm_road_route("Hosur", "Chennai", http_get=lambda *a, **kw: _OkResponse())
    assert res["is_road_geometry_verified"] is True
    assert res["route_geometry_source"] == "OSRM (OpenStreetMap)"
    assert res["road_distance_km"] == 314.5
    assert res["road_duration_hours"] == 4.07
    assert len(res["polyline"]) == 3
    assert len(res["steps"]) == 1
    assert res["steps"][0]["modifier"] == "right"


def test_infeasible_high_revenue_route_never_recommended() -> None:
    container = {"container_id": "C003", "commodity": "Bananas", "risk_level": "CRITICAL", "estimated_time_to_spoilage_hours": 10.0}
    routes = [
        {"destination_city": "Mumbai", "is_baseline_destination": True, "is_route_feasible": False, "estimated_net_revenue": 999999.0, "transit_hours": 22.0, "estimated_net_benefit": 0.0},
        {"destination_city": "Chennai", "is_baseline_destination": False, "is_route_feasible": True, "estimated_net_revenue": 282000.0, "transit_hours": 7.0, "estimated_net_benefit": 3000.0},
    ]
    dec = rp.evaluate_container_decision(container, routes)
    assert dec["decision"] == "REROUTE TO ALTERNATIVE MARKET"
    assert dec["recommended_destination"] == "Chennai"

    hold_dec = rp.evaluate_container_decision(container, [routes[0]])
    assert hold_dec["decision"] == "HOLD / REVIEW"
    assert hold_dec["recommended_destination"] is None
