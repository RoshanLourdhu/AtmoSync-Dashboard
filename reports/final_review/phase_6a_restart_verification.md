# AtmoSync — Phase 6A Environment Restart & Recovery Verification Report

**Date:** 2026-12-03  
**Repository:** `D:\Infotach Internship\Project-1-AtmoSync`  
**Trigger:** Post-restart inspection after running `scripts/start_atmosync.ps1`

---

## Overall Phase 6A Status: **BLOCKED (Windows Application Control on Unsigned Native Binaries)**

Docker Desktop, Kafka broker & 3-partition topic, Apache Superset, and FastAPI backend are running and healthy. However, the Python Kafka producer/consumer, Snowflake connector, `dbt.exe`, and Vite/Rollup frontend are **BLOCKED** by Windows Application Control policies on unsigned local binaries, so live end-to-end sensor ingestion cannot proceed in this host state.

---

## Service-by-Service Verification Matrix

| Component | Classification | Observed State & Evidence |
| :--- | :--- | :--- |
| **Docker Desktop & Daemon** | **PASS** | `Docker 29.3.1 (linux/x86_64)` running (`logs/startup_latest.json`: `LIVE`). |
| **Docker Containers** | **PASS** | `atmosync-kafka` (`Up 10 minutes (healthy)`, `:9092`), `atmosync-kafka-init` (`Exited (0)`), `dashboard-superset-1` (`Up 9 minutes (healthy)`, `:8088`), `dashboard-postgres-1` (`Up 10 minutes (healthy)`), `dashboard-redis-1` (`Up 10 minutes`). |
| **Kafka Broker & Topic** | **PASS** | `kafka-topics.sh --describe --topic container-sensor-data` confirmed `TopicId: M1Uz689tSQSoOuOTQpFPpg`, `PartitionCount: 3`, `ReplicationFactor: 1`, `Leader: 1`, `Isr: 1` on partitions `0, 1, 2`. |
| **Kafka Consumer & Lag** | **BLOCKED** | `kafka_consumer` exited on startup (`logs/kafka_consumer.err.log`): `confluent_kafka.cimpl` blocked by Windows Application Control (`ImportError: DLL load failed while importing cimpl`). Consumer lag reported `null` on `/api/pipeline/health` for the same reason. |
| **Python Sensor Simulator** | **BLOCKED** | `sensor_simulator` exited on startup (`logs/sensor_simulator.err.log`): `confluent_kafka.cimpl` blocked by Windows Application Control. |
| **Snowflake Connectivity & Freshness** | **BLOCKED** | `sf_core_python.cp311-win_amd64.pyd` (`Status: NotSigned`) blocked by Windows Application Control. No new sensor events are reaching Snowflake (`raw_row_count: 0`, `latest_event_at: null`, `freshness_age_seconds: null`). |
| **dbt Scheduler & Models** | **BLOCKED** | `dbt_scheduler` process (`PID 12816`) is running, but every scheduled `dbt.exe` execution fails immediately with `[WinError 4551] An Application Control policy has blocked this file` (`logs/dbt_scheduler.err.log`). |
| **FastAPI Backend (`:8000`)** | **PASS** | Listening on `127.0.0.1:8000` (`PID 18704`).<br>• `/api/health` → `200` (`status: "degraded"`, `snowflake_connected: false`)<br>• `/api/pipeline/health` → `200` (`overall_status: "ERROR"`)<br>• `/api/superset/health` → `200` (`status: "LIVE"`, `dashboard_reachable: true`, `auth_required: true`)<br>• `/api/data-quality/artifacts` → `200` (local schema, YAML & JSON report artifacts)<br>• `/api/data-quality`, `/api/overview`, `/api/routes/navigation` → `503` (honestly reporting `sf_core_python` blocked; no mocked live responses). |
| **Superset (`:8088`)** | **PASS** | `dashboard-superset-1` healthy; `/api/superset/health` confirmed `status: "LIVE"`, `dashboard_reachable: true`, `auth_required: true`. |
| **React / Vite Frontend (`:5173`)** | **BLOCKED** | `vite_frontend` exited on startup (`logs/vite_frontend.err.log`): `rollup.win32-x64-msvc.node` (`Status: NotSigned`) failed with `ERR_DLOPEN_FAILED: An Application Control policy has blocked this file`. Port `5173` is not listening. |
| **Live vs. Preview Data Status** | **PASS (Honest Degradation)** | Snowflake-backed endpoints return `503` rather than fake live data; local `/api/data-quality/artifacts` returns `200` from disk artifacts. React UI preview mode cannot render in browser until Vite starts. |

---

## Exact Remaining Actions

1. **Allow Unsigned Workspace Binaries (Authorized Admin / Policy Action):**
   Permit the 4 unsigned workspace files in Windows Application Control / Smart App Control:
   - `D:\Infotach Internship\Project-1-AtmoSync\.venv\Lib\site-packages\snowflake\connector\_core\sf_core_python.cp311-win_amd64.pyd`
   - `D:\Infotach Internship\Project-1-AtmoSync\.venv\Lib\site-packages\confluent_kafka\cimpl.cp311-win_amd64.pyd`
   - `D:\Infotach Internship\Project-1-AtmoSync\.venv\Scripts\dbt.exe`
   - `D:\Infotach Internship\Project-1-AtmoSync\frontend\node_modules\@rollup\rollup-win32-x64-msvc\rollup.win32-x64-msvc.node`
2. **Restart Tracked Services & Re-verify:**
   ```powershell
   cd "D:\Infotach Internship\Project-1-AtmoSync"
   powershell -ExecutionPolicy Bypass -File .\scripts\stop_atmosync.ps1
   powershell -ExecutionPolicy Bypass -File .\scripts\start_atmosync.ps1
   ```
3. **Confirm End-to-End Live Flow:**
   - Verify `http://127.0.0.1:8000/api/pipeline/health` reports `overall_status: "LIVE"` with `freshness_age_seconds <= 120`.
   - Run `dbt test` in `dbt_analytics/` and `npm run build` in `frontend/`.
   - Visually inspect all 8 React pages at `http://127.0.0.1:5173/`.
