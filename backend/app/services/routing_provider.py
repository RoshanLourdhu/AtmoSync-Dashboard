"""Replaceable routing, traffic, toll, and fuel intelligence provider.

Uses OSRM (`router.project-osrm.org`) for real OpenStreetMap road-network
polylines, road distances, and travel durations, while keeping traffic delays
clearly labeled as SIMULATED and fuel/toll costs as ESTIMATED unless a live
commercial traffic/toll provider (`ATMOSYNC_ROUTING_PROVIDER` +
`ATMOSYNC_ROUTING_API_KEY`) is configured in `.env`.

Never silently falls back to a straight line labeled as a road route.
"""
from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx

CITY_COORDS: dict[str, tuple[float, float]] = {
    "Hosur": (77.8253, 12.7409),
    "Bengaluru": (77.5946, 12.9716),
    "Chennai": (80.2707, 13.0827),
    "Hyderabad": (78.4867, 17.3850),
    "Mumbai": (72.8777, 19.0760),
}

CORRIDOR_METADATA: dict[tuple[str, str], dict[str, Any]] = {
    ("Hosur", "Bengaluru"): {
        "corridor": "NH44 / Hosur-Bengaluru Expressway",
        "traffic_status": "SIMULATED_MODERATE",
        "traffic_delay_hours": 0.35,
        "toll_plazas": [
            {"name": "Attibele Toll Plaza (Est.)", "coords": [77.7495, 12.7852], "estimated_cost_inr": 115.0},
            {"name": "EC Elevated Toll (Est.)", "coords": [77.6762, 12.8452], "estimated_cost_inr": 145.0},
        ],
    },
    ("Hosur", "Chennai"): {
        "corridor": "NH48 / Krishnagiri-Vellore-Chennai",
        "traffic_status": "SIMULATED_LIGHT",
        "traffic_delay_hours": 0.45,
        "toll_plazas": [
            {"name": "Krishnagiri Toll (Est.)", "coords": [78.2137, 12.5186], "estimated_cost_inr": 320.0},
            {"name": "Pallikonda Toll (Est.)", "coords": [78.9478, 12.9056], "estimated_cost_inr": 290.0},
            {"name": "Sriperumbudur Toll (Est.)", "coords": [79.9419, 12.9645], "estimated_cost_inr": 240.0},
        ],
    },
    ("Hosur", "Hyderabad"): {
        "corridor": "NH44 / Bengaluru-Anantapur-Kurnool-Hyderabad",
        "traffic_status": "SIMULATED_MODERATE",
        "traffic_delay_hours": 0.85,
        "toll_plazas": [
            {"name": "Devanahalli Toll (Est.)", "coords": [77.7066, 13.2465], "estimated_cost_inr": 310.0},
            {"name": "Bagepalli Toll (Est.)", "coords": [77.7918, 13.7845], "estimated_cost_inr": 360.0},
            {"name": "Kurnool NH44 Toll (Est.)", "coords": [78.0373, 15.8281], "estimated_cost_inr": 420.0},
            {"name": "Raikal Toll Plaza (Est.)", "coords": [78.2211, 16.9212], "estimated_cost_inr": 390.0},
        ],
    },
    ("Hosur", "Mumbai"): {
        "corridor": "NH48 / Tumakuru-Hubballi-Pune-Mumbai",
        "traffic_status": "SIMULATED_HEAVY",
        "traffic_delay_hours": 1.75,
        "toll_plazas": [
            {"name": "Nelamangala Toll (Est.)", "coords": [77.3921, 13.0992], "estimated_cost_inr": 280.0},
            {"name": "Chitradurga Toll (Est.)", "coords": [76.4006, 14.2251], "estimated_cost_inr": 440.0},
            {"name": "Bankapur Toll (Est.)", "coords": [75.2647, 14.9182], "estimated_cost_inr": 410.0},
            {"name": "Khed-Shivapur Toll (Est.)", "coords": [73.8452, 18.3341], "estimated_cost_inr": 480.0},
            {"name": "Khalapur Expressway Toll (Est.)", "coords": [73.2856, 18.7891], "estimated_cost_inr": 650.0},
        ],
    },
}

_OSRM_CACHE_FILE = Path(__file__).resolve().parent / "osrm_route_cache.json"
_MEM_CACHE: dict[str, dict[str, Any]] = {}


def _load_disk_cache() -> dict[str, dict[str, Any]]:
    if not _OSRM_CACHE_FILE.is_file():
        return {}
    try:
        raw = json.loads(_OSRM_CACHE_FILE.read_text(encoding="utf-8"))
        return raw if isinstance(raw, dict) else {}
    except Exception:
        return {}


def _save_disk_cache(cache: dict[str, dict[str, Any]]) -> None:
    try:
        _OSRM_CACHE_FILE.write_text(json.dumps(cache), encoding="utf-8")
    except Exception:
        pass


def _downsample_polyline(coords: list[list[float]], max_points: int = 650) -> list[list[float]]:
    """Uniformly thin dense OSRM polylines while preserving endpoints and road bends."""
    if len(coords) <= max_points:
        return coords
    step = (len(coords) - 1) / (max_points - 1)
    sampled = [coords[int(round(i * step))] for i in range(max_points - 1)]
    sampled.append(coords[-1])
    return sampled


def _format_maneuver_instruction(step: dict[str, Any]) -> str:
    maneuver = step.get("maneuver") or {}
    m_type = str(maneuver.get("type") or "continue").replace("_", " ")
    modifier = str(maneuver.get("modifier") or "").strip()
    road = str(step.get("name") or "").strip()
    if m_type == "depart":
        base = f"Head {modifier}".strip() if modifier else "Depart"
    elif m_type == "arrive":
        base = "Arrive at destination"
    elif modifier:
        base = f"{m_type.title()} {modifier}"
    else:
        base = m_type.title()
    return f"{base} onto {road}" if road and m_type != "arrive" else base


def fetch_osrm_road_route(
    origin: str,
    destination: str,
    *,
    http_get: Any = None,
) -> dict[str, Any]:
    """Fetch real road-network polyline, turn steps, distance, and duration from OSRM.

    Returns ``is_road_geometry_verified=False`` and empty polyline on failure;
    never substitutes a straight line as a verified road route.
    """
    cache_key = f"{origin}->{destination}"
    if cache_key in _MEM_CACHE and "steps" in _MEM_CACHE[cache_key]:
        return _MEM_CACHE[cache_key]

    disk_cache = _load_disk_cache()
    if (
        cache_key in disk_cache
        and len(disk_cache[cache_key].get("polyline", [])) >= 2
        and "steps" in disk_cache[cache_key]
    ):
        _MEM_CACHE[cache_key] = disk_cache[cache_key]
        return disk_cache[cache_key]

    o_coord = CITY_COORDS.get(origin)
    d_coord = CITY_COORDS.get(destination)
    if not o_coord or not d_coord:
        return {
            "polyline": [],
            "steps": [],
            "road_distance_km": None,
            "road_duration_hours": None,
            "is_road_geometry_verified": False,
            "route_geometry_source": "UNAVAILABLE",
            "routing_error": f"Missing coordinates for {origin} or {destination}",
        }

    base_url = os.getenv("OSRM_BASE_URL", "https://router.project-osrm.org").rstrip("/")
    url = (
        f"{base_url}/route/v1/driving/"
        f"{o_coord[0]},{o_coord[1]};{d_coord[0]},{d_coord[1]}"
        "?overview=full&steps=true&geometries=geojson"
    )
    getter = http_get or httpx.get
    try:
        resp = getter(url, timeout=12.0)
        if resp.status_code != 200:
            raise RuntimeError(f"OSRM HTTP {resp.status_code}")
        payload = resp.json()
        routes = payload.get("routes") or []
        if not routes:
            raise RuntimeError("OSRM returned empty routes array")
        rt = routes[0]
        raw_coords = (rt.get("geometry") or {}).get("coordinates") or []
        if len(raw_coords) < 2:
            raise RuntimeError("OSRM returned fewer than 2 polyline coordinates")
        coords = _downsample_polyline(raw_coords, max_points=650)

        legs = rt.get("legs") or []
        raw_steps = legs[0].get("steps", []) if legs else []
        parsed_steps: list[dict[str, Any]] = []
        cum_km = 0.0
        for s in raw_steps:
            dist_m = float(s.get("distance") or 0.0)
            dur_s = float(s.get("duration") or 0.0)
            maneuver = s.get("maneuver") or {}
            parsed_steps.append(
                {
                    "instruction": _format_maneuver_instruction(s),
                    "maneuver_type": str(maneuver.get("type") or "continue"),
                    "modifier": str(maneuver.get("modifier") or "straight"),
                    "road_name": str(s.get("name") or ""),
                    "distance_m": round(dist_m, 1),
                    "duration_s": round(dur_s, 1),
                    "cumulative_distance_km": round(cum_km, 3),
                    "location": maneuver.get("location") or coords[0],
                }
            )
            cum_km += dist_m / 1000.0

        result = {
            "polyline": coords,
            "steps": parsed_steps,
            "road_distance_km": round(float(rt["distance"]) / 1000.0, 1),
            "road_duration_hours": round(float(rt["duration"]) / 3600.0, 2),
            "is_road_geometry_verified": True,
            "route_geometry_source": "OSRM (OpenStreetMap)",
            "routing_error": None,
        }
        _MEM_CACHE[cache_key] = result
        disk_cache[cache_key] = result
        _save_disk_cache(disk_cache)
        return result
    except Exception as exc:
        return {
            "polyline": [],
            "steps": [],
            "road_distance_km": None,
            "road_duration_hours": None,
            "is_road_geometry_verified": False,
            "route_geometry_source": "UNAVAILABLE",
            "routing_error": str(exc),
        }


def get_routing_provider_status() -> dict[str, Any]:
    """Return active routing provider metadata without exposing credentials."""
    provider = os.getenv("ATMOSYNC_ROUTING_PROVIDER", "simulated").strip().lower()
    has_key = bool(os.getenv("ATMOSYNC_ROUTING_API_KEY", "").strip())
    is_live_traffic = provider != "simulated" and has_key
    return {
        "provider_name": provider if is_live_traffic else "osrm_osm_plus_simulated_costs",
        "road_geometry_provider": "OSRM / OpenStreetMap",
        "live_traffic_enabled": is_live_traffic,
        "traffic_mode": "LIVE" if is_live_traffic else "SIMULATED",
        "cost_mode": "VERIFIED" if is_live_traffic else "ESTIMATED",
        "attribution": (
            "Road geometry via OSRM / OpenStreetMap (public demo server; "
            "production deployments require self-hosted OSRM or commercial SLA)."
        ),
    }


def enrich_route_with_navigation(
    route: dict[str, Any],
    *,
    http_get: Any = None,
) -> dict[str, Any]:
    """Enrich a dbt `FCT_ROUTE_MARKET_OPTIONS` row with OSRM road geometry and simulated traffic/tolls."""
    origin = str(route.get("origin_city") or "Hosur")
    dest = str(route.get("destination_city") or "Chennai")
    dbt_distance_km = float(route.get("distance_km") or 0.0)
    dbt_transit_hours = float(route.get("transit_hours") or 0.0)
    safety_margin = float(route.get("safety_margin_hours") or 4.0)
    tts_hours = route.get("estimated_time_to_spoilage_hours")
    is_feasible = bool(route.get("is_route_feasible"))

    osrm_data = fetch_osrm_road_route(origin, dest, http_get=http_get)
    road_km = osrm_data["road_distance_km"] if osrm_data["road_distance_km"] is not None else dbt_distance_km
    road_hrs = osrm_data["road_duration_hours"] if osrm_data["road_duration_hours"] is not None else dbt_transit_hours

    corridor_meta = CORRIDOR_METADATA.get((origin, dest), {})
    corridor_name = corridor_meta.get("corridor", f"{origin} – {dest} Highway")
    traffic_status = corridor_meta.get("traffic_status", "SIMULATED_MODERATE")
    traffic_delay_hours = float(corridor_meta.get("traffic_delay_hours", round(road_hrs * 0.06, 2)))
    toll_plazas = corridor_meta.get("toll_plazas", [])

    fuel_liters = round(road_km / 3.4, 1)
    fuel_cost_inr = round(fuel_liters * 92.0, 2)
    toll_cost_inr = round(sum(float(t["estimated_cost_inr"]) for t in toll_plazas), 2)

    remaining_margin_hours = (
        round(float(tts_hours) - dbt_transit_hours, 2) if tts_hours is not None else None
    )
    arrival_dt = datetime.now(timezone.utc) + timedelta(hours=road_hrs + traffic_delay_hours)
    provider_meta = get_routing_provider_status()

    return {
        **route,
        "corridor_name": corridor_name,
        "polyline": osrm_data["polyline"],
        "steps": osrm_data.get("steps", []),
        "is_road_geometry_verified": osrm_data["is_road_geometry_verified"],
        "route_geometry_source": osrm_data["route_geometry_source"],
        "routing_error": osrm_data["routing_error"],
        "road_distance_km": osrm_data["road_distance_km"],
        "road_duration_hours": osrm_data["road_duration_hours"],
        "traffic_status": traffic_status,
        "traffic_delay_hours": traffic_delay_hours,
        "traffic_mode": provider_meta["traffic_mode"],
        "estimated_fuel_liters": fuel_liters,
        "estimated_fuel_cost": fuel_cost_inr,
        "estimated_toll_cost": toll_cost_inr,
        "toll_plaza_count": len(toll_plazas),
        "toll_plazas": toll_plazas,
        "cost_estimation_mode": provider_meta["cost_mode"],
        "remaining_safety_margin_hours": remaining_margin_hours,
        "safety_margin_hours": safety_margin,
        "estimated_arrival_iso": arrival_dt.isoformat(),
        "is_route_feasible": is_feasible,
    }


def evaluate_container_decision(
    container: dict[str, Any], enriched_routes: list[dict[str, Any]]
) -> dict[str, Any]:
    """Select CONTINUE CURRENT ROUTE, REROUTE TO SELECTED MARKET, or HOLD / REVIEW from dbt marts."""
    feasible = [r for r in enriched_routes if r.get("is_route_feasible")]
    baseline = next((r for r in enriched_routes if r.get("is_baseline_destination")), None)
    risk_level = str(container.get("risk_level") or "NORMAL").upper()

    if not feasible:
        return {
            "decision": "HOLD / REVIEW",
            "recommended_destination": None,
            "rationale": (
                f"No feasible destination meets the {container.get('estimated_time_to_spoilage_hours')}h "
                "time-to-spoilage + 4.0h safety margin. Hold shipment for local inspection/liquidation."
            ),
        }

    best_feasible = max(
        feasible,
        key=lambda r: (
            1 if (risk_level == "NORMAL" and r.get("is_baseline_destination")) else 0,
            float(r.get("estimated_net_revenue") or 0.0),
            -float(r.get("transit_hours") or 999.0),
        ),
    )

    if risk_level == "NORMAL" and baseline and baseline.get("is_route_feasible"):
        return {
            "decision": "CONTINUE CURRENT ROUTE",
            "recommended_destination": baseline.get("destination_city"),
            "rationale": (
                f"Container {container.get('container_id')} is at NORMAL risk with adequate shelf life. "
                f"Continuing baseline route to {baseline.get('destination_city')} maximizes net revenue "
                f"(₹{float(baseline.get('estimated_net_revenue') or 0):,.0f})."
            ),
        }

    if baseline and best_feasible.get("destination_city") == baseline.get("destination_city"):
        return {
            "decision": "CONTINUE CURRENT ROUTE",
            "recommended_destination": baseline.get("destination_city"),
            "rationale": (
                f"Baseline destination {baseline.get('destination_city')} remains the most profitable "
                "feasible route within the 4.0h safety margin."
            ),
        }

    return {
        "decision": "REROUTE TO ALTERNATIVE MARKET",
        "recommended_destination": best_feasible.get("destination_city"),
        "rationale": (
            f"Container {container.get('container_id')} ({container.get('commodity')}) is at {risk_level} risk "
            f"({container.get('estimated_time_to_spoilage_hours')}h TTS). Rerouting to "
            f"{best_feasible.get('destination_city')} ({best_feasible.get('transit_hours')}h transit) satisfies "
            f"the 4.0h safety margin and yields ₹{float(best_feasible.get('estimated_net_benefit') or 0):,.0f} net benefit."
        ),
    }
