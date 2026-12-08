"""Real-time pipeline health diagnostics for AtmoSync Command Centre.

Reports read-only health across Docker, Kafka broker/topic/lag, sensor simulator,
Kafka consumer, Snowflake ingestion freshness, dbt run status, Superset, and FastAPI.
Never exposes credentials, connection strings, or environment secrets.
"""
from __future__ import annotations

import json
import os
import socket
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

PROJECT_ROOT = Path(__file__).resolve().parents[3]
PIDS_FILE = PROJECT_ROOT / "logs" / "atmosync_pids.json"
DBT_RUN_RESULTS = PROJECT_ROOT / "dbt_analytics" / "target" / "run_results.json"


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_iso_dt(value: Any) -> datetime | None:
    if not value:
        return None
    text = str(value).strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError:
        return None


def _is_pid_running(pid: int | None) -> bool:
    if not pid or pid <= 0:
        return False
    try:
        if os.name == "nt":
            import ctypes

            PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
            handle = ctypes.windll.kernel32.OpenProcess(
                PROCESS_QUERY_LIMITED_INFORMATION, False, int(pid)
            )
            if not handle:
                return False
            try:
                exit_code = ctypes.c_ulong()
                if ctypes.windll.kernel32.GetExitCodeProcess(handle, ctypes.byref(exit_code)):
                    return exit_code.value == 259  # STILL_ACTIVE
                return False
            finally:
                ctypes.windll.kernel32.CloseHandle(handle)
        os.kill(pid, 0)
        return True
    except Exception:
        return False


def _load_tracked_pids() -> dict[str, dict[str, Any]]:
    if not PIDS_FILE.is_file():
        return {}
    try:
        raw = json.loads(PIDS_FILE.read_text(encoding="utf-8-sig"))
        return raw if isinstance(raw, dict) else {}
    except Exception:
        return {}


def _check_docker() -> dict[str, Any]:
    try:
        proc = subprocess.run(
            ["docker", "info", "--format", "{{.ServerVersion}}"],
            capture_output=True,
            text=True,
            timeout=8,
        )
        if proc.returncode == 0:
            return {
                "status": "LIVE",
                "ownership": "external",
                "detail": f"Docker Engine {proc.stdout.strip()}",
            }
        return {
            "status": "OFFLINE",
            "ownership": "external",
            "detail": "Docker daemon not responding",
        }
    except Exception as exc:
        return {
            "status": "OFFLINE",
            "ownership": "external",
            "detail": f"Docker CLI unavailable: {exc}",
        }


def _check_kafka_and_lag(topic: str, group_id: str) -> tuple[dict[str, Any], dict[str, Any], int | None]:
    bootstrap = os.getenv("KAFKA_BOOTSTRAP_SERVERS", "localhost:9092")
    host, _, port_str = bootstrap.split(",")[0].partition(":")
    port = int(port_str or 9092)

    # Quick TCP reachability check first
    try:
        with socket.create_connection((host, port), timeout=1.5):
            pass
    except OSError:
        return (
            {"status": "OFFLINE", "ownership": "docker", "detail": f"Broker unreachable at {host}:{port}"},
            {"status": "OFFLINE", "ownership": "docker", "detail": f"Topic {topic} unreachable"},
            None,
        )

    try:
        from confluent_kafka import Consumer, TopicPartition
        from confluent_kafka.admin import AdminClient

        admin = AdminClient({"bootstrap.servers": bootstrap, "socket.timeout.ms": 2000})
        md = admin.list_topics(timeout=2.0)
        broker_info = {
            "status": "LIVE",
            "ownership": "docker",
            "detail": f"Broker connected ({len(md.brokers)} node(s))",
        }

        topic_md = md.topics.get(topic)
        if topic_md is None or topic_md.error is not None:
            return (
                broker_info,
                {"status": "ERROR", "ownership": "docker", "detail": f"Topic '{topic}' missing or errored"},
                None,
            )

        partitions = list(topic_md.partitions.keys())
        topic_info = {
            "status": "LIVE",
            "ownership": "docker",
            "detail": f"Topic '{topic}' active ({len(partitions)} partition(s))",
        }

        # Compute read-only consumer lag without committing offsets
        lag_total: int | None = None
        try:
            probe_consumer = Consumer(
                {
                    "bootstrap.servers": bootstrap,
                    "group.id": group_id,
                    "enable.auto.commit": False,
                    "socket.timeout.ms": 2000,
                }
            )
            try:
                tps = [TopicPartition(topic, p) for p in partitions]
                committed = probe_consumer.committed(tps, timeout=2.0)
                lag_sum = 0
                for tp in committed:
                    _low, high = probe_consumer.get_watermark_offsets(tp, timeout=2.0)
                    pos = tp.offset if tp.offset >= 0 else 0
                    lag_sum += max(0, high - pos)
                lag_total = lag_sum
            finally:
                probe_consumer.close()
        except Exception:
            lag_total = None

        return broker_info, topic_info, lag_total
    except Exception as exc:
        return (
            {"status": "LIVE", "ownership": "docker", "detail": f"TCP listening at {host}:{port}"},
            {"status": "DELAYED", "ownership": "docker", "detail": f"Metadata check unavailable: {exc}"},
            None,
        )


def _check_dbt_status(tracked_pids: dict[str, Any]) -> dict[str, Any]:
    sched_info = tracked_pids.get("dbt_scheduler", {})
    sched_pid = sched_info.get("pid")
    sched_alive = _is_pid_running(sched_pid)

    latest_run_at: str | None = None
    run_status = "UNKNOWN"
    if DBT_RUN_RESULTS.is_file():
        try:
            rr = json.loads(DBT_RUN_RESULTS.read_text(encoding="utf-8"))
            latest_run_at = rr.get("metadata", {}).get("generated_at")
            results = rr.get("results", [])
            failed = sum(1 for r in results if r.get("status") not in ("success", "pass", "skipped"))
            run_status = "PASS" if failed == 0 and results else f"{failed} failed"
        except Exception:
            run_status = "UNREADABLE"

    if sched_alive:
        return {
            "status": "LIVE",
            "ownership": "launcher",
            "pid": sched_pid,
            "latest_run_at": latest_run_at,
            "detail": f"Scheduler PID {sched_pid} active; last dbt run: {run_status}",
        }
    if latest_run_at:
        return {
            "status": "DELAYED",
            "ownership": "external",
            "pid": None,
            "latest_run_at": latest_run_at,
            "detail": f"Scheduler offline; last dbt run ({run_status}) at {latest_run_at}",
        }
    return {
        "status": "OFFLINE",
        "ownership": "none",
        "pid": None,
        "latest_run_at": None,
        "detail": "dbt scheduler not running",
    }


def _check_superset(superset_url: str) -> dict[str, Any]:
    internal_base = os.getenv("SUPERSET_INTERNAL_URL", "").strip().rstrip("/")
    base_url = internal_base or superset_url.split("/superset/")[0].rstrip("/")
    health_url = base_url + "/health"
    dash_probe_url = base_url + "/superset/dashboard/1/"
    try:
        resp = httpx.get(health_url, timeout=2.0)
        if resp.status_code != 200:
            return {
                "status": "ERROR",
                "ownership": "docker",
                "url": superset_url,
                "dashboard_reachable": False,
                "auth_required": False,
                "detail": f"Superset returned HTTP {resp.status_code}",
            }
        dash_resp = httpx.get(dash_probe_url, follow_redirects=False, timeout=2.0)
        auth_required = dash_resp.status_code in (301, 302, 401, 403)
        return {
            "status": "LIVE",
            "ownership": "docker",
            "url": superset_url,
            "dashboard_reachable": dash_resp.status_code in (200, 301, 302, 401, 403),
            "auth_required": auth_required,
            "detail": (
                "Superset healthy (login required on first visit)"
                if auth_required
                else "Superset health & dashboard returned 200 OK"
            ),
        }
    except Exception as exc:
        return {
            "status": "OFFLINE",
            "ownership": "docker",
            "url": superset_url,
            "dashboard_reachable": False,
            "auth_required": False,
            "detail": f"Superset unreachable: {exc}",
        }


def _check_frontend(tracked_pids: dict[str, Any]) -> dict[str, Any]:
    frontend_url = os.getenv("ATMOSYNC_FRONTEND_URL", "http://127.0.0.1:5173/")
    pid = tracked_pids.get("vite_frontend", {}).get("pid")
    pid_alive = _is_pid_running(pid)
    try:
        resp = httpx.get(frontend_url, timeout=1.5)
        if resp.status_code == 200:
            return {
                "status": "LIVE",
                "ownership": "launcher" if pid_alive else "external",
                "pid": pid if pid_alive else None,
                "url": frontend_url,
                "detail": f"Frontend responding on {frontend_url}",
            }
    except Exception:
        pass
    return {
        "status": "OFFLINE",
        "ownership": "launcher" if pid else "none",
        "pid": pid if pid_alive else None,
        "url": frontend_url,
        "detail": "React frontend not responding on :5173",
    }


def build_pipeline_health(repo: Any, superset_url: str) -> dict[str, Any]:
    """Assemble full read-only pipeline health report."""
    freshness_threshold = int(os.getenv("ATMOSYNC_FRESHNESS_THRESHOLD_SECONDS", "120"))
    topic = os.getenv("KAFKA_TOPIC_SENSOR_DATA", "container-sensor-data")
    group_id = os.getenv("KAFKA_CONSUMER_GROUP", "atmosync-sensor-consumer")

    is_docker_runtime = os.getenv("ATMOSYNC_RUNTIME_MODE", "").strip().lower() == "docker"
    tracked_pids = _load_tracked_pids()
    docker_info = (
        {"status": "LIVE", "ownership": "docker", "detail": "Running inside Linux Docker runtime"}
        if is_docker_runtime
        else _check_docker()
    )
    kafka_info, topic_info, consumer_lag = _check_kafka_and_lag(topic, group_id)

    sim_pid = tracked_pids.get("sensor_simulator", {}).get("pid")
    sim_alive = _is_pid_running(sim_pid)

    cons_pid = tracked_pids.get("kafka_consumer", {}).get("pid")
    cons_alive = _is_pid_running(cons_pid)

    # Snowflake & data freshness check
    latest_event_at: str | None = None
    latest_ingested_at: str | None = None
    freshness_age_seconds: float | None = None
    raw_row_count: int = 0

    try:
        ok, sf_detail = repo.check_health()
        if ok:
            ts_row = repo.get_latest_ingestion_timestamps()
            latest_event_at = ts_row.get("latest_event_at")
            latest_ingested_at = ts_row.get("latest_ingested_at")
            raw_row_count = int(ts_row.get("raw_row_count") or 0)

            ref_dt = _parse_iso_dt(latest_ingested_at) or _parse_iso_dt(latest_event_at)
            if ref_dt is not None:
                freshness_age_seconds = round(
                    max(0.0, (datetime.now(timezone.utc) - ref_dt).total_seconds()), 1
                )

            if freshness_age_seconds is not None and freshness_age_seconds <= freshness_threshold:
                sf_status = "LIVE"
            else:
                sf_status = "DELAYED"
            snowflake_info = {
                "status": sf_status,
                "ownership": "cloud",
                "detail": sf_detail,
                "raw_row_count": raw_row_count,
            }
        else:
            snowflake_info = {
                "status": "ERROR",
                "ownership": "cloud",
                "detail": sf_detail,
                "raw_row_count": 0,
            }
    except Exception as exc:
        snowflake_info = {
            "status": "ERROR",
            "ownership": "cloud",
            "detail": f"Snowflake query error: {exc}",
            "raw_row_count": 0,
        }

    dbt_info = _check_dbt_status(tracked_pids)
    if is_docker_runtime and dbt_info.get("latest_run_at"):
        dbt_dt = _parse_iso_dt(dbt_info["latest_run_at"])
        if dbt_dt is not None:
            dbt_age = (datetime.now(timezone.utc) - dbt_dt).total_seconds()
            if dbt_age <= max(150, freshness_threshold * 2):
                dbt_info["status"] = "LIVE"
                dbt_info["ownership"] = "docker"
                dbt_info["detail"] = f"Docker dbt scheduler active; last run {int(dbt_age)}s ago"

    if is_docker_runtime:
        fresh_stream = freshness_age_seconds is not None and freshness_age_seconds <= freshness_threshold
        sim_alive = fresh_stream
        cons_alive = fresh_stream
        simulator_info = {
            "status": "LIVE" if fresh_stream else "DELAYED",
            "ownership": "docker",
            "pid": None,
            "detail": (
                f"Docker simulator streaming (latest event {freshness_age_seconds}s ago)"
                if fresh_stream
                else "No recent simulator events within freshness threshold"
            ),
        }
        consumer_info = {
            "status": "LIVE" if fresh_stream else "DELAYED",
            "ownership": "docker",
            "pid": None,
            "lag": consumer_lag,
            "detail": (
                "Docker consumer ingesting" + (f" (lag: {consumer_lag})" if consumer_lag is not None else "")
                if fresh_stream
                else "Consumer idle or delayed"
            ),
        }
    else:
        simulator_info = {
            "status": "LIVE" if sim_alive else "OFFLINE",
            "ownership": "launcher" if sim_pid else "none",
            "pid": sim_pid if sim_alive else None,
            "detail": f"Simulator PID {sim_pid} active" if sim_alive else "Sensor simulator not running",
        }
        consumer_info = {
            "status": "LIVE" if cons_alive else "OFFLINE",
            "ownership": "launcher" if cons_pid else "none",
            "pid": cons_pid if cons_alive else None,
            "lag": consumer_lag,
            "detail": (
                f"Consumer PID {cons_pid} active"
                + (f" (lag: {consumer_lag})" if consumer_lag is not None else "")
                if cons_alive
                else "Kafka consumer not running"
            ),
        }

    superset_info = _check_superset(superset_url)
    frontend_info = _check_frontend(tracked_pids)
    fastapi_info = {
        "status": "LIVE",
        "ownership": "docker" if is_docker_runtime else ("launcher" if tracked_pids.get("fastapi_backend", {}).get("pid") else "external"),
        "detail": "FastAPI backend responding",
    }

    # Overall status rules: never claim LIVE unless Snowflake has fresh recent data!
    if snowflake_info["status"] == "ERROR":
        overall = "ERROR"
    elif (
        snowflake_info["status"] == "LIVE"
        and kafka_info["status"] == "LIVE"
        and sim_alive
        and cons_alive
    ):
        overall = "LIVE"
    elif snowflake_info["status"] in ("LIVE", "DELAYED") and raw_row_count > 0:
        overall = "DELAYED"
    else:
        overall = "OFFLINE"

    return {
        "overall_status": overall,
        "checked_at": _utc_now_iso(),
        "freshness_threshold_seconds": freshness_threshold,
        "freshness_age_seconds": freshness_age_seconds,
        "latest_event_at": latest_event_at,
        "latest_ingested_at": latest_ingested_at,
        "consumer_lag": consumer_lag,
        "services": {
            "docker": docker_info,
            "kafka": kafka_info,
            "kafka_topic": topic_info,
            "sensor_simulator": simulator_info,
            "kafka_consumer": consumer_info,
            "snowflake": snowflake_info,
            "dbt": dbt_info,
            "fastapi": fastapi_info,
            "superset": superset_info,
            "react_frontend": frontend_info,
        },
    }
