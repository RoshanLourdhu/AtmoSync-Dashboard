# AtmoSync — Phase 6 Verification & Final Review Evidence Report

**Date:** 2026-12-03  
**Branch:** `main`  
**Repository:** `D:\Infotach Internship\Project-1-AtmoSync`

---

## Overall Phase 6 Status: **BLOCKED (Environment / Windows Application Control)**

Core Docker infrastructure (Kafka + Superset), FastAPI backend service, routing/API unit tests, frontend TypeScript checks, and frontend navigation tests **PASS**, while live Snowflake ingestion, live Kafka Python producer/consumer execution, `dbt.exe`, and Vite production bundling are **BLOCKED** by Windows Application Control on unsigned native binaries in the current runtime session.

---

## Verification Matrix

| Area | Status | Evidence & Details |
| :--- | :--- | :--- |
| **1. Environment & Dependency Diagnostics** | **PASS** | Python `3.11.9` (`64bit, WindowsPE`), `snowflake-connector-python 5.2.0`, Node.js `v24.14.1`, `npm 11.11.0`, Docker `29.3.1 (linux/x86_64)`. |
| **2. Application Control Blockers** | **BLOCKED** | Unsigned native binaries blocked by Windows Application Control (`Status: NotSigned`):<br>1. `.venv\Lib\site-packages\snowflake\connector\_core\sf_core_python.cp311-win_amd64.pyd`<br>2. `.venv\Lib\site-packages\confluent_kafka\cimpl.cp311-win_amd64.pyd`<br>3. `.venv\Scripts\dbt.exe`<br>4. `frontend\node_modules\@rollup\rollup-win32-x64-msvc\rollup.win32-x64-msvc.node` |
| **3. Docker & Service Recovery** | **PASS** | `atmosync-kafka` (`Healthy`, `:9092`), `dashboard-postgres-1` (`Healthy`), `dashboard-redis-1` (`Started`), `dashboard-superset-1` (`Started`, `:8088`), FastAPI (`http://127.0.0.1:8000`, `PID 18704`). |
| **4. Kafka Broker & Topic** | **PASS** | `kafka-topics.sh --describe --topic container-sensor-data` confirmed `TopicId: M1Uz689tSQSoOuOTQpFPpg`, `PartitionCount: 3`, `ReplicationFactor: 1`, `Leader: 1`, `Isr: 1` on partitions `0, 1, 2`. |
| **5. New Event Ingestion (Simulator → Kafka → Consumer → Snowflake)** | **BLOCKED** | Blocked because `confluent_kafka.cimpl` and `snowflake.connector._core.sf_core_python` are blocked by Windows Application Control in this session. |
| **6. Snowflake Connectivity & Freshness** | **BLOCKED** | `sf_core_python` blocked by Windows Application Control (`ImportError: DLL load failed while importing sf_core_python`). |
| **7. dbt Analytics (`parse` / `compile` / `run` / `test`)** | **BLOCKED** | `.\.venv\Scripts\dbt.exe parse` blocked by Windows Application Control (`ApplicationFailedException`). |
| **8. Backend API Endpoints (11 routes)** | **PASS** | Verified live on `http://127.0.0.1:8000`:<br>• `/api/health` → `200` (`status: "degraded"`, `snowflake_connected: false`)<br>• `/api/data-quality/artifacts` → `200`<br>• `/api/pipeline/health` → `200` (`overall_status: "ERROR"`, Kafka & Superset `LIVE`, Snowflake `ERROR`)<br>• `/api/superset/health` → `200` (`status: "LIVE"`, `dashboard_reachable: true`, `auth_required: true`)<br>• `/api/overview`, `/api/containers`, `/api/routes`, `/api/routes/recommendations`, `/api/alerts`, `/api/data-quality`, `/api/routes/navigation` → `503` (honestly reporting Snowflake unavailable). |
| **9. Frontend Tests & TypeScript (`navigation.test.mjs`, `tsc --noEmit`)** | **PASS** | `node frontend/tests/navigation.test.mjs` → `FRONTEND_NAVIGATION_TESTS_PASSED`; `npx tsc --noEmit` → exit `0`. |
| **10. Frontend Production Build (`npm run build`)** | **BLOCKED** | `vite build` failed with `ERR_DLOPEN_FAILED` on unsigned `rollup.win32-x64-msvc.node` due to Windows Application Control. |
| **11. Manual Browser Verification (8 React Pages)** | **NOT VERIFIED** | Vite dev server cannot start in this session (`rollup.win32-x64-msvc.node` blocked), and Chrome remote debugging (`DevToolsActivePort`) is not active. |
| **12. Superset Integration** | **PASS** | `http://localhost:8088/health` returned `200 OK`; `/api/superset/health` confirmed dashboard reachability and login redirect (`auth_required: true`). |
| **13. Regression Unit Tests** | **PASS (Scoped) / BLOCKED (Legacy Imports)** | `pytest tests/test_routing_provider.py tests/test_backend_api.py -v` → **5 passed** (`18.37s`).<br>5 legacy test files (`test_pipeline_smoke.py`, `test_kafka_consumer.py`, `test_kafka_producer.py`, `test_snowflake_batch_ingestion.py`, `test_snowflake_ingestion.py`) failed collection due to top-level `sf_core_python` Application Control block. |
| **14. Git & Change Control** | **PASS** | `git diff --check` → exit `0`; `.gitignore` modified (`+5` lines); canonical 7-field Kafka schema preserved; no commits or pushes performed. |

---

## Remaining Limitations & Prototype Scope

- **Internship Prototype Scope:** Route traffic (`SIMULATED`), fuel/toll costs (`ESTIMATED`), market prices (`SIMULATED_REFERENCE_DATA`), and heuristic spoilage scoring are reference/simulation layers — not live GPS, live traffic, or biologically calibrated models.
- **Public OSRM Demo Server:** Road polylines use OSRM / OpenStreetMap (`osrm_route_cache.json` fallback cache); production deployments require a self-hosted OSRM instance or commercial SLA.

---

## Exact Commands to Start & Stop AtmoSync (From an Approved Windows PowerShell Session)

```powershell
# Start all services in dependency order
cd "D:\Infotach Internship\Project-1-AtmoSync"
powershell -ExecutionPolicy Bypass -File .\scripts\start_atmosync.ps1

# Stop launcher-tracked processes (preserves Docker volumes & data)
powershell -ExecutionPolicy Bypass -File .\scripts\stop_atmosync.ps1
```

## Required Next Action

An authorized Windows administrator / developer policy approval is needed to allow the 4 unsigned local workspace binaries (`sf_core_python.cp311-win_amd64.pyd`, `cimpl.cp311-win_amd64.pyd`, `dbt.exe`, and `rollup.win32-x64-msvc.node`), or run `.\scripts\start_atmosync.ps1` and `npm run build` in an approved terminal/environment where Application Control permits `.venv` and `node_modules` native extensions.
