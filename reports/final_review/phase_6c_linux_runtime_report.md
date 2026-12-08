# AtmoSync Phase 6C — Linux Docker Runtime Migration & Final Verification Report

**Date:** 2026-12-04  
**Repository:** `D:\Infotach Internship\Project-1-AtmoSync` (`main` branch)  
**Runtime Strategy:** Linux Docker containers (`docker-compose.linux.yml`) preserving Windows Smart App Control (SAC) settings, existing Kafka (`atmosync-kafka`) and Superset (`dashboard-superset-1`) stacks, and all persistent volumes.

---

## Executive Summary

| Component / Check | Classification | Summary |
|---|---|---|
| Docker Desktop & WSL2 (`docker-desktop`) | **PASS** | `docker info` exit 0; WSL `docker-desktop` state `Running` (Version 2). |
| Linux Runtime Containers (`docker-compose.linux.yml`) | **PASS** | All 5 app containers (`atmosync-fastapi`, `atmosync-frontend`, `atmosync-consumer`, `atmosync-simulator`, `atmosync-dbt-scheduler`) running without duplication. |
| Kafka & Superset Infrastructure | **PASS** | `atmosync-kafka` (`Up 2 hours (healthy)`), `dashboard-superset-1` (`Up 2 hours (healthy)`), `dashboard-postgres-1` (`Up 2 hours (healthy)`), `dashboard-redis-1` (`Up 2 hours`). |
| Kafka Producer & Consumer (`atmosync-simulator`, `atmosync-consumer`) | **PASS** | Simulator publishing 3-container batches to `container-sensor-data` (partitions 0, 1, 2); consumer validating, batch-inserting to Snowflake, and committing offsets. |
| End-to-End Live Event Ingestion (Kafka → Snowflake → FastAPI) | **PASS** | `/api/overview` `total_sensor_readings` increased from `17955` (`2026-12-04T09:33:23+00:00`) to `17967` (`2026-12-04T09:34:23+00:00`) over 15s (`delta = +12`); `/api/pipeline/health` confirmed `raw_row_count = 17970`, `freshness_age_seconds = 2.0`. |
| dbt Core & Snowflake Adapter (`atmosync-dbt-scheduler`) | **PASS** | `dbt parse`, `dbt compile`, `dbt run` (`PASS=5 WARN=0 ERROR=0`), `dbt test` (`PASS=86 WARN=0 ERROR=0`). |
| Python Regression Suite (`atmosync-fastapi`) | **PASS** | `pytest` on 6 core suites: `97 passed, 1 warning in 2.91s`. |
| FastAPI Endpoints (Direct & Vite Proxy) | **PASS** | All 14 API endpoints returned `HTTP 200` via `http://127.0.0.1:5173/api/...`, confirming live backend data flow to React. |
| React Tests, TypeScript & Vite Production Build (`atmosync-frontend`) | **PASS** | `navigation.test.mjs` passed, `npx tsc --noEmit` exited 0, `npm run build` transformed 3129 modules in `19.06s`. |
| Refrigerated Truck GLB Asset (`/models/reefer-semi.glb`) | **PASS** | `HTTP/1.1 200 OK`, `Content-Length: 8055900`, `Content-Type: model/gltf-binary`. |
| Superset Health Integration | **PASS** | `/api/superset/health` returned `LIVE`, `dashboard_reachable: true`, `auth_required: true`. |
| Live Browser DOM & WebGL Rendering (`http://127.0.0.1:5173/`) | **NOT VERIFIED** | Host Chrome DevTools MCP failed (`DevToolsActivePort` not found at `C:\Users\ROSHAN\AppData\Local\Google\Chrome\User Data\DevToolsActivePort`). |
| Windows Host Native Binaries under SAC | **BLOCKED** | Unchanged by design: Windows SAC still blocks host `dbt.exe`, `sf_core_python`, `cimpl`, and `rollup.win32-x64-msvc.node`; mitigated by Linux Docker runtime. |

---

## 1. Docker & WSL2 Status

- **WSL Status (`wsl --list --verbose`):**
  - `docker-desktop`: `Running` (Version `2`)
- **Docker Engine (`docker info`):** Exit code `0` (Linux container mode active).
- **Note on earlier instability:** Prior to stabilization, Docker Desktop experienced transient daemon disconnections when launched from short-lived child shells. Once stabilized, all stacks ran continuously for 2+ hours.

---

## 2. Final Container Status (`docker ps -a` & `docker compose -f docker-compose.linux.yml ps`)

No duplicate AtmoSync, Kafka, or Superset containers exist.

| Container Name | Image | Status | Ports |
|---|---|---|---|
| `atmosync-frontend` | `project-1-atmosync-frontend` | `Up About a minute (healthy)` | `0.0.0.0:5173->5173/tcp` |
| `atmosync-fastapi` | `atmosync-python:latest` | `Up About a minute (healthy)` | `0.0.0.0:8000->8000/tcp` |
| `atmosync-simulator` | `atmosync-python:latest` | `Up 2 hours` | — |
| `atmosync-dbt-scheduler` | `atmosync-python:latest` | `Up 2 hours` | — |
| `atmosync-consumer` | `atmosync-python:latest` | `Up 2 hours` | — |
| `atmosync-kafka` | `apache/kafka:3.7.1` | `Up 2 hours (healthy)` | `0.0.0.0:9092->9092/tcp` |
| `atmosync-kafka-init` | — | `Exited (0) 2 hours ago` | — |
| `dashboard-superset-1` | — | `Up 2 hours (healthy)` | `0.0.0.0:8088->8088/tcp` |
| `dashboard-postgres-1` | — | `Up 2 hours (healthy)` | `5432/tcp` |
| `dashboard-redis-1` | — | `Up 2 hours` | `6379/tcp` |

*(Unrelated historical `deploymentawareaautoscalingplatform-*` containers remain `Exited (255) 3 weeks ago` and were left untouched.)*

---

## 3. Kafka Producer & Consumer Status

### Simulator (`docker logs atmosync-simulator --tail 10`) — **PASS**
- Actively producing 3-event batches every 5 seconds to topic `container-sensor-data` across partitions `0`, `1`, and `2` (`C001`, `C002`, `C003`).
- Observed log output:
  - `Kafka message delivered: topic='container-sensor-data', partition=2, offset=6224, container='C001'`
  - `Kafka message delivered: topic='container-sensor-data', partition=0, offset=6222, container='C003'`
  - `Kafka message delivered: topic='container-sensor-data', partition=1, offset=6224, container='C002'`
  - `Kafka producer flush completed cleanly: pending=0 (produced=3711, delivered=3711, failed=0).`

### Consumer (`docker logs atmosync-consumer --tail 10`) — **PASS**
- Actively polling batches, validating events, inserting into Snowflake `ATMOSYNC_DB.RAW.SENSOR_READINGS`, and committing Kafka offsets.
- Observed log output:
  - `Received batch of 3 message(s) from Kafka`
  - `Batch validation summary: 3 valid event(s), 0 invalid event(s)`
  - `Starting Snowflake batch ingestion for 3 valid event(s) into ATMOSYNC_DB.RAW.SENSOR_READINGS`
  - `Successfully inserted 3 event(s) into Snowflake table ATMOSYNC_DB.RAW.SENSOR_READINGS`
  - `Kafka offset commit succeeded: 3 valid record(s) persisted, 0 invalid record(s) safely handled`

---

## 4. New Event Ingestion & Snowflake Freshness Evidence — **PASS**

Measured live via React Vite proxy (`http://127.0.0.1:5173/api/overview`) over a 15-second window:
- **Baseline:** `total_sensor_readings = 17955`, `latest_recorded_at = 2026-12-04T09:33:23+00:00`, `containers = 3`
- **After 15s:** `total_sensor_readings = 17967`, `latest_recorded_at = 2026-12-04T09:34:23+00:00`, `delta = +12`

Measured via `http://127.0.0.1:5173/api/pipeline/health` immediately following:
- `overall_status`: `"LIVE"`
- `freshness_threshold_seconds`: `120`
- `freshness_age_seconds`: `2.0`
- `latest_event_at`: `"2026-12-04T09:34:53+00:00"`
- `latest_ingested_at`: `"2026-12-04T01:34:54.336000-08:00"`
- `snowflake.status`: `"LIVE"` (`Connected to ATMOSYNC_DB (COMPUTE_WH)`, `raw_row_count = 17970`)
- `dbt.status`: `"LIVE"` (`Docker dbt scheduler active; last run 23s ago`, `latest_run_at = 2026-12-04T09:34:32.618048Z`)
- `react_frontend.status`: `"LIVE"` (`Frontend responding on http://frontend:5173/`, verified after adding `allowedHosts: true` in `frontend/vite.config.ts`).

---

## 5. dbt Verification (`atmosync-dbt-scheduler`) — **PASS**

Command executed:
```sh
docker exec atmosync-dbt-scheduler sh -c "cd /app/dbt_analytics && dbt parse --profiles-dir . && dbt compile --profiles-dir . && dbt run --profiles-dir . && dbt test --profiles-dir ."
```
- **dbt version:** `1.13.0-b1`, **Snowflake adapter:** `1.12.6`
- `dbt parse` & `dbt compile`: **PASS** (`Found 5 models, 86 data tests, 1 seed, 1 source, 568 macros`)
- `dbt run`: **PASS** (`PASS=5 WARN=0 ERROR=0 SKIP=0 TOTAL=5` in `9.37s`)
  - `ANALYTICS_STAGING.stg_sensor_readings` (view)
  - `ANALYTICS_MARTS.fct_sensor_data_quality` (table, `17979` rows)
  - `ANALYTICS_MARTS.fct_spoilage_risk` (incremental, `27` rows)
  - `ANALYTICS_MARTS.fct_route_market_options` (table, `12` rows)
  - `ANALYTICS_MARTS.fct_arbitrage_opportunities` (table, `3` rows)
- `dbt test`: **PASS** (`PASS=86 WARN=0 ERROR=0 SKIP=0 TOTAL=86` in `10.60s`)

---

## 6. Python Regression Suite (`atmosync-fastapi`) — **PASS**

Command executed:
```sh
docker exec atmosync-fastapi pytest tests/test_routing_provider.py tests/test_backend_api.py tests/test_kafka_producer.py tests/test_kafka_consumer.py tests/test_snowflake_ingestion.py tests/test_snowflake_batch_ingestion.py -v
```
- **Result:** `97 passed, 1 warning in 2.91s` (Python `3.11.18` on Linux, `pytest 9.2.0`).

---

## 7. FastAPI Endpoint Probes (via Vite Proxy `:5173` & Direct `:8000`) — **PASS**

- Direct FastAPI health (`http://127.0.0.1:8000/api/health`): `HTTP 200` (`snowflake_connected: true`, `Connected to ATMOSYNC_DB (COMPUTE_WH)`).
- Vite proxy probes (`http://127.0.0.1:5173/api/...`) — confirms React dev server proxies live backend data:
  - `/api/health` → `200`
  - `/api/pipeline/health` → `200`
  - `/api/superset/health` → `200`
  - `/api/overview` → `200`
  - `/api/containers` → `200`
  - `/api/containers/C001` → `200`
  - `/api/containers/C001/sensors` → `200`
  - `/api/containers/C001/risk` → `200`
  - `/api/routes` → `200`
  - `/api/routes/recommendations` → `200`
  - `/api/routes/navigation?shipment_id=SHIP-1001` → `200`
  - `/api/alerts` → `200`
  - `/api/data-quality` → `200`
  - `/api/data-quality/artifacts` → `200`

---

## 8. React Frontend Build, Static Assets & GLB Verification — **PASS**

Executed inside `atmosync-frontend`:
```sh
docker exec atmosync-frontend sh -c "node tests/navigation.test.mjs && npx tsc --noEmit && npm run build"
```
- `node tests/navigation.test.mjs`: `FRONTEND_NAVIGATION_TESTS_PASSED`
- `npx tsc --noEmit`: Exit `0`
- `npm run build` (`tsc -b && vite build`): `✓ 3129 modules transformed`, `✓ built in 19.06s` (`dist/index.html`, CSS, JS bundle emitted)
- Static root (`GET http://127.0.0.1:5173/`): `HTTP 200`
- Refrigerated Truck GLB (`HEAD http://127.0.0.1:5173/models/reefer-semi.glb`): `HTTP/1.1 200 OK`, `Content-Length: 8055900`, `Content-Type: model/gltf-binary`
- `git diff --check`: Exit `0` (no whitespace/conflict markers).

---

## 9. Superset Integration Status — **PASS**

- Container `dashboard-superset-1` is `Up 2 hours (healthy)` on port `8088`.
- `GET http://127.0.0.1:5173/api/superset/health` returned `HTTP 200`:
  - `status`: `"LIVE"`, `ownership`: `"docker"`, `url`: `"http://localhost:8088/superset/dashboard/1/"`, `dashboard_reachable`: `true`, `auth_required`: `true`.

---

## 10. Failures & Unresolved Blockers

1. **Live Browser DOM/WebGL Inspection (`NOT VERIFIED`):**
   - Chrome DevTools MCP (`list_pages`) could not connect because `C:\Users\ROSHAN\AppData\Local\Google\Chrome\User Data\DevToolsActivePort` was not present.
   - Visual rendering of the React UI and 3D `reefer-semi.glb` scene in a live Chrome tab remains unverified in this session, though the Vite server, `/api/*` proxy, TypeScript/Vite production build, and `/models/reefer-semi.glb` HTTP delivery all passed.
2. **Windows Host Native Binaries (`BLOCKED` — mitigated by Linux Docker):**
   - Host Windows Smart App Control remains untouched and continues to block the 4 unsigned Windows native binaries (`dbt.exe`, `sf_core_python`, `cimpl`, `rollup.win32-x64-msvc.node`). All execution of those components now runs cleanly inside Linux Docker containers.
3. **Resolved Configuration Issue during Verification:**
   - Vite 5.4+ rejected internal container-to-container requests to `http://frontend:5173/` with `403 Forbidden`, causing `react_frontend` in `/api/pipeline/health` to initially report `OFFLINE`. Added `allowedHosts: true` under `server` in `frontend/vite.config.ts` and rebuilt `atmosync-frontend`; `/api/pipeline/health` now reports `react_frontend: LIVE`.

---

## 11. Exact Commands to Restart & Stop the System

```powershell
# Start / Restart full AtmoSync Linux Docker stack (Kafka + Superset + Python pipeline + FastAPI + React)
cd "D:\Infotach Internship\Project-1-AtmoSync"
.\scripts\start_atmosync_linux.ps1

# Stop AtmoSync Linux application containers (preserves Kafka, Superset, and all volumes)
.\scripts\stop_atmosync_linux.ps1

# Stop application containers + Kafka + Superset (preserves all volumes)
.\scripts\stop_atmosync_linux.ps1 -IncludeInfrastructure
```
