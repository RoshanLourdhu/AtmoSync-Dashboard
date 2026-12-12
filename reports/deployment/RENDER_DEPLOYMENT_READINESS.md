# AtmoSync — Render Free-Tier Deployment Readiness Report

**Date:** 2026-12-12  
**Repository:** `RoshanLourdhu/AtmoSync-Dashboard` (branch `main`)  
**Target Platform:** Render Hobby Plan (`₹0` budget — Static Site + Free Web Service)  
**Phase:** Phase 2 — Minimal Render Preparation Applied (ready for verification & deployment)

---

## 1. Repository Architecture

AtmoSync is a multi-component monorepo structured around a Kafka → Snowflake → dbt → FastAPI → React (+ Superset) pipeline:

| Directory / File | Role | Cloud Deployment Scope (Phase 1) |
| :--- | :--- | :--- |
| `frontend/` | React 18 + TypeScript + Vite 5.4 Command Centre (8 pages, Three.js/R3F `reefer-semi.glb`, MapLibre GL, Recharts, Tailwind CSS) | **Deploy** → Render Static Site (`₹0`) |
| `backend/` | FastAPI + Uvicorn read-only REST API (14 `/api/*` endpoints) | **Deploy** → Render Free Web Service (`₹0`) |
| `snowflake/` | `snowflake-connector-python` connection factory (`snowflake/connection.py`) & batch ingestion | **External Cloud** (Existing Snowflake `ATMOSYNC_DB`) |
| `shared/` | Canonical 7-field JSON Schema (`shared/schemas/sensor_reading.schema.json`) & `CriticalAlertManager` (imported by `backend/`) | **Bundled** with Backend |
| `dashboard/` | Apache Superset (`docker-compose.yml`, `Dockerfile`, `config/superset_config.py`), legacy `streamlit_app.py`, and `data_quality/` validators (imported by `backend/`) | **Local Only** (`data_quality/` & `dashboards/` bundled with Backend) |
| `dbt_analytics/` | dbt-Snowflake staging view (`ANALYTICS_STAGING`) & 4 analytical marts (`ANALYTICS_MARTS`), seeds, 86 tests | **Local / Scheduled** (outputs persist in Snowflake) |
| `streaming/` | Kafka producer & Snowflake consumer (`confluent-kafka`) | **Local Only** (Docker / host) |
| `sensor_simulator/` | Mean-reverting IoT telemetry simulator | **Local Only** (Docker / host) |
| `scripts/` | Windows/Linux launchers, `run_dbt_scheduler.py`, smoke/benchmark scripts | **Local Only** |

---

## 2. Frontend Deployment Configuration (Render Static Site)

- **Source Directory:** `frontend/`
- **Framework & Bundler:** React `18.3.1`, TypeScript `~5.6.2`, Vite `^5.4.10` (`frontend/package.json`)
- **SPA Routing:** Uses `BrowserRouter` (`frontend/src/App.tsx`) with 8 client-side routes (`/`, `/tracking`, `/sensors`, `/spoilage`, `/routes`, `/data-quality`, `/operations`, `/analytics`).
- **3D & Map Assets:**
  - `frontend/public/models/reefer-semi.glb` (~8.06 MB) — served as a static asset from `dist/models/reefer-semi.glb`.
  - MapLibre style in `Tracking3DPage.tsx` uses external `https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json` (publicly reachable).
- **Required Render Rewrite Rules (Static Site → Redirects/Rewrites):**
  1. **API Proxy Rewrite (Recommended for single public URL):**  
     Source: `/api/*` → Destination: `https://<your-backend-service>.onrender.com/api/:splat` → Action: **Rewrite** (`200`).  
     *Benefit:* Keeps all `/api/*` calls same-origin on the primary public URL without requiring cross-origin CORS changes or `VITE_API_BASE_URL`.
  2. **SPA Fallback Rewrite (Required):**  
     Source: `/*` → Destination: `/index.html` → Action: **Rewrite** (`200`).  
     *Benefit:* Prevents `404` errors when refreshing or deep-linking to routes like `/tracking` or `/sensors`.

---

## 3. Backend Deployment Configuration (Render Free Web Service)

- **Source Directory:** Repository root `.` (do **not** set Render Root Directory to `backend/`).
  - *Why:* `backend/app/main.py` and services import across top-level packages (`backend.*`, `snowflake.connection`, `shared.alerting`, `dashboard.data_quality.dashboard_config_validator`). Running from `.` ensures all sibling packages resolve on `PYTHONPATH`.
- **Runtime:** Python `3.11` (matches `Dockerfile.python` and CI).
- **Health Check Path:** `/api/health`
  - Returns HTTP `200` with `{"status": "ok" | "degraded", "snowflake_connected": bool, ...}`.
- **Filesystem & Caching Notes:**
  - `backend/app/services/routing_provider.py` caches OSRM road geometries in memory (`_MEM_CACHE`) and writes to `backend/app/services/osrm_route_cache.json`. On Render Free, the filesystem is ephemeral across restarts/deploys, but the committed `osrm_route_cache.json` in Git is available on boot and OSRM (`router.project-osrm.org`) is queried live on cache misses.

---

## 4. Exact Build and Start Commands

### Frontend (Render Static Site)
- **Root Directory:** `frontend`
- **Build Command:** `npm ci && npm run build`
  - (`package.json` `"build"` script executes `tsc -b && vite build`)
- **Publish Directory:** `dist` (relative to `frontend/`)

### Backend (Render Free Web Service)
- **Root Directory:** `.` (leave blank / repo root)
- **Build Command:** `pip install --upgrade pip && pip install -r backend/requirements.txt`
  - *Important:* See **Section 8 (Deployment Blockers)** — `PyYAML>=6.0.0` must be added to `backend/requirements.txt` before deploying, OR use `pip install -r backend/requirements.txt PyYAML>=6.0.0` as a temporary build command without touching root `requirements.txt` (which contains heavy/unneeded packages like `confluent-kafka`, `dbt-snowflake`, `streamlit`, `pandas`).
- **Start Command:** `uvicorn backend.app.main:app --host 0.0.0.0 --port $PORT`

---

## 5. Complete Environment-Variable Checklist

> **Security Note:** Never commit secret values to Git, and never prefix backend/Snowflake secrets with `VITE_`.

### Backend Environment Variables (Render Web Service)

| Variable | Required | Default in Code | Description |
| :--- | :--- | :--- | :--- |
| `SNOWFLAKE_ACCOUNT` | **Yes** | None | Snowflake account identifier (e.g., `xy12345.us-east-1`). |
| `SNOWFLAKE_USER` | **Yes** | None | Snowflake service/user login name. |
| `SNOWFLAKE_PASSWORD` | **Yes** | None | Snowflake user password (mark as secret in Render). |
| `SNOWFLAKE_WAREHOUSE` | **Yes** | None | Snowflake compute warehouse (e.g., `ATMOSYNC_WH`). |
| `SNOWFLAKE_DATABASE` | **Yes** | `ATMOSYNC_DB` | Target Snowflake database name. |
| `SNOWFLAKE_SCHEMA` | **Yes** | `RAW` | Default schema for ingestion/connection (`RAW`). |
| `SNOWFLAKE_ROLE` | Optional | None | Snowflake role (e.g., `ATMOSYNC_INGEST_ROLE`). |
| `ATMOSYNC_STAGING_SCHEMA` | Optional | `ANALYTICS_STAGING` | dbt staging schema queried by `SnowflakeRepository`. |
| `ATMOSYNC_MARTS_SCHEMA` | Optional | `ANALYTICS_MARTS` | dbt marts schema queried by `SnowflakeRepository`. |
| `ATMOSYNC_FRESHNESS_THRESHOLD_SECONDS` | Optional | `120` | Threshold (seconds) before pipeline freshness reports `DELAYED`. |
| `ATMOSYNC_ROUTING_PROVIDER` | Optional | `simulated` | Routing traffic/toll mode (`simulated` uses OSRM + simulated traffic/tolls). |
| `ATMOSYNC_ROUTING_API_KEY` | Optional | None | Commercial traffic/toll API key (only needed if `ATMOSYNC_ROUTING_PROVIDER != simulated`). |
| `SUPERSET_DASHBOARD_URL` | Optional | `http://localhost:8088/superset/dashboard/1/` | Public or internal Superset dashboard URL returned by `/api/health` and `/api/superset/health`. |
| `SUPERSET_INTERNAL_URL` | Optional | None | Internal base URL for backend Superset health probe. |
| `STREAMLIT_UI_URL` | Optional | `http://localhost:8501/` | Legacy Streamlit URL returned by `/api/health`. |
| `ATMOSYNC_FRONTEND_URL` | Optional | `http://127.0.0.1:5173/` | Public Render Static Site URL (used by `/api/pipeline/health` to probe frontend availability). |
| `KAFKA_BOOTSTRAP_SERVERS` | Optional | `localhost:9092` | Kafka broker address probed by `/api/pipeline/health` (gracefully reports `OFFLINE` if unreachable). |
| `KAFKA_TOPIC_SENSOR_DATA` | Optional | `container-sensor-data` | Kafka topic name checked by `/api/pipeline/health`. |
| `KAFKA_CONSUMER_GROUP` | Optional | `atmosync-sensor-consumer` | Kafka consumer group ID for lag check. |
| `ATMOSYNC_RUNTIME_MODE` | Optional | `""` | Set to `docker` only in local Docker Compose; leave unset on Render. |
| `CORS_ORIGINS` *(Proposed)* | Recommended | Hardcoded localhost tuple | Comma-separated allowed origins (not yet read from env in `backend/app/core/config.py`). |

### Frontend Environment Variables (Render Static Site)

| Variable | Required | Default in Code | Description |
| :--- | :--- | :--- | :--- |
| `VITE_API_PROXY_TARGET` | Dev Only | `http://127.0.0.1:8000` | Used only by `vite.config.ts` dev server proxy; ignored during `vite build`. |
| `VITE_API_BASE_URL` *(Proposed)* | Optional | `""` (relative `/api`) | Only needed if not using Render Static Site `/api/*` rewrite proxy. |

---

## 6. Render Dashboard Configuration Instructions

Configuring the two services directly in the **Render Dashboard** is simpler and cleaner than maintaining a `render.yaml` Blueprint for this two-service free-tier setup (no extra Blueprint file maintenance, straightforward secret entry, and direct UI configuration of Static Site rewrite rules).

### Step A: Deploy Backend (Web Service)
1. In Render Dashboard → **New +** → **Web Service**.
2. Connect GitHub repository `RoshanLourdhu/AtmoSync-Dashboard`, branch `main`.
3. **Name:** `atmosync-api` (or similar).
4. **Root Directory:** *(leave blank)*
5. **Runtime:** `Python 3` (ensure Python `3.11` via `PYTHON_VERSION=3.11.11` env var if Render defaults to a newer version).
6. **Build Command:** `pip install --upgrade pip && pip install -r backend/requirements.txt` *(requires `PyYAML` fix noted in Section 8, or append `PyYAML>=6.0.0`)*.
7. **Start Command:** `uvicorn backend.app.main:app --host 0.0.0.0 --port $PORT`
8. **Instance Type:** **Free** (`₹0`).
9. **Health Check Path:** `/api/health`
10. **Environment Variables:** Add all required `SNOWFLAKE_*` variables and `ATMOSYNC_FRONTEND_URL` (after Static Site URL is known).

### Step B: Deploy Frontend (Static Site)
1. In Render Dashboard → **New +** → **Static Site**.
2. Connect the same GitHub repository, branch `main`.
3. **Name:** `atmosync-dashboard` (this becomes your **one primary public URL**, e.g. `https://atmosync-dashboard.onrender.com`).
4. **Root Directory:** `frontend`
5. **Build Command:** `npm ci && npm run build`
6. **Publish Directory:** `dist`
7. **Redirects / Rewrites:**
   - Rule 1: `/api/*` → `https://atmosync-api.onrender.com/api/:splat` (**Rewrite**)
   - Rule 2: `/*` → `/index.html` (**Rewrite**)

---

## 7. Snowflake Connectivity Requirements

- `backend/app/repositories/snowflake_repo.py` connects to Snowflake via `snowflake/connection.py` (`snowflake-connector-python>=3.5.0`).
- **Connection Behavior:** Uses a thread-local `SnowflakeConnection` (`_thread_local.conn`) with a 1-time automatic reconnect if a cached session closes (`reused and attempt == 0`).
- **Required Snowflake Objects:**
  - Database: `ATMOSYNC_DB`
  - Schemas & Tables/Views:
    - `RAW.SENSOR_READINGS` (freshness & total reading count)
    - `ANALYTICS_STAGING` (`STG_SENSOR_READINGS`)
    - `ANALYTICS_MARTS` (spoilage, route options, arbitrage, and data quality marts)
  - Warehouse: `ATMOSYNC_WH` (must have auto-resume enabled if auto-suspended, so Render queries succeed after idle periods).
- **Network Access:** Render Free Web Services use dynamic outbound IPs. Ensure your Snowflake account does **not** have a strict IP Network Policy blocking Render's cloud egress IPs.

---

## 8. CORS, API URL, and Localhost Audit

### How Frontend Communicates with FastAPI
- `frontend/src/api/client.ts` issues `fetch(path)` to relative `/api/...` paths (13 endpoints).
- In local dev, `frontend/vite.config.ts` proxies `/api` to `VITE_API_PROXY_TARGET` (`http://127.0.0.1:8000`).
- **Important Observation on `apiWithFallback`:** All 6 data-driven pages import `apiWithFallback` from `client.ts`, which catches fetch errors and returns `PREVIEW_*` data from `frontend/src/api/previewData.ts`. In production, if `/api/*` routing or the backend fails, the UI will silently display `previewData.ts` instead of surfacing an error. Disabling or gating `apiWithFallback` for production (or verifying `/api/*` rewrite routing) is strongly recommended to honor the no-fabricated-data requirement.

### Localhost & Hardcoded URLs Found in Source Code

| File & Line | Current Value | Production Impact & Action |
| :--- | :--- | :--- |
| `backend/app/core/config.py:27-31` | `cors_origins = ("http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173")` | Blocks cross-origin browser requests from Render Static Site unless `CORS_ORIGINS` env support is added OR `/api/*` Static Site rewrite proxy is used. |
| `backend/app/core/config.py:24` | `SUPERSET_DASHBOARD_URL` default `http://localhost:8088/superset/dashboard/1/` | Override via env var if Superset is hosted; otherwise `/api/superset/health` reports `OFFLINE`. |
| `backend/app/core/config.py:26` | `STREAMLIT_UI_URL` default `http://localhost:8501/` | Informational field in `/api/health` only. |
| `backend/app/services/pipeline_health.py:107` | `KAFKA_BOOTSTRAP_SERVERS` default `localhost:9092` | Reports Kafka `OFFLINE` in `/api/pipeline/health` when Kafka is local. |
| `backend/app/services/pipeline_health.py:267,287` | `ATMOSYNC_FRONTEND_URL` default `http://127.0.0.1:5173/` | Set `ATMOSYNC_FRONTEND_URL` to the public Render Static Site URL. |
| `frontend/src/pages/AnalyticsPage.tsx:6,43` | Hardcoded `const SUPERSET_URL = "http://localhost:8088/superset/dashboard/1/"` | Fallback link & error text still reference `localhost:8088` when `/api/superset/health` is unreachable. |
| `frontend/src/components/Layout.tsx:76` | Static text `BI Dashboard: Superset (:8088)` | Cosmetic sidebar label. |
| `frontend/vite.config.ts:4` | `http://127.0.0.1:8000` | Dev server proxy only; no impact on `vite build`. |

---

## 9. Potential Deployment Blockers

1. **Missing `PyYAML` in `backend/requirements.txt` (Critical Blocker):**
   - `backend/app/services/data_quality_artifacts.py` executes `import yaml` at module load time (imported by `backend/app/routers/api.py`).
   - `PyYAML` is present in root `requirements.txt` but **missing** from `backend/requirements.txt`. Deploying with `pip install -r backend/requirements.txt` will fail at startup with `ModuleNotFoundError: No module named 'yaml'`.
2. **Root Directory Misconfiguration (Critical Blocker):**
   - Setting Render's backend Root Directory to `backend/` will break imports (`backend.*`, `snowflake.*`, `shared.*`, `dashboard.*`). It must remain `.` (repo root).
3. **Relative `/api` Calls Without Rewrite or `VITE_API_BASE_URL` (Functional Blocker):**
   - Without Render's `/api/*` Static Site rewrite rule (or `VITE_API_BASE_URL` + `CORS_ORIGINS`), `fetch("/api/...")` hits the Static Site itself and triggers `previewData.ts` fallback.
4. **Gitignored Runtime Artifacts (Non-Fatal, Expected Degradation):**
   - `dbt_analytics/target/` and `logs/` are in `.gitignore`. On Render, `dbt_analytics/target/run_results.json` and `logs/atmosync_pids.json` will not exist, so `/api/pipeline/health` will report `dbt` as `OFFLINE` ("dbt scheduler not running") and `sensor_simulator` / `kafka_consumer` as `OFFLINE`.

---

## 10. Render Free-Tier Limitations & Local-Kafka Impact

### Render Free-Tier Constraints
- **Auto Spin-Down:** Free Web Services sleep after **15 minutes** of no inbound HTTP traffic. The first request after sleep incurs a **30–60 second cold start** (plus Snowflake warehouse resume time if `ATMOSYNC_WH` is suspended).
- **Compute & Memory:** Free Web Service is capped at **512 MB RAM** and shared CPU (0.1 CPU). Installing only `backend/requirements.txt` + `PyYAML` fits comfortably within 512 MB; installing root `requirements.txt` (`pandas`, `dbt-snowflake`, `streamlit`, `confluent-kafka`) risks slow builds and memory pressure.
- **Monthly Quota:** 750 free Web Service hours/month (1 service running 24/7 uses ~744 hours, fitting within the free allowance if it is your only Web Service). Static Sites include 100 GB/month free bandwidth.

### Functionality Unavailable When Kafka & Simulator Run Locally
When the simulator, Kafka, consumer, and `dbt` scheduler are running locally (not continuously in the cloud):
- **No continuous live ingestion** into `ATMOSYNC_DB.RAW.SENSOR_READINGS` while your local machine is stopped.
- **No automated 60-second `dbt` refreshes** in `ANALYTICS_STAGING` / `ANALYTICS_MARTS` while local `run_dbt_scheduler.py` is stopped.
- **System Operations (`/operations`)** will show `Docker`, `Kafka`, `Kafka Topic`, `Sensor Simulator`, `Kafka Consumer`, and `dbt` as `OFFLINE` (or `DELAYED`), and the header status pill will show `DELAYED` once data age exceeds `120s`.
- **What still works 100%:** All 8 dashboard pages continue to serve real persisted Snowflake data (`ATMOSYNC_DB`), OSRM road routing, 3D truck simulation, alerts, and data quality reports (`dashboard/data_quality/data_quality_report.json` is tracked in Git—unverified whether latest, check before deploy).

---

## 11. Apache Superset Deployment Feasibility (`₹0` Budget)

**Verdict: Not feasible on a ₹0 / Render Free budget.**

Inspecting `dashboard/docker-compose.yml` and `dashboard/Dockerfile`:
- Superset requires **three stateful/heavy containers**:
  1. `apache/superset:latest` + `snowflake-sqlalchemy` (`dashboard/requirements-local.txt`), typically requiring **512 MB – 1.5 GB+ RAM** under Gunicorn, exceeding Render Free Web Service's **512 MB RAM** limit.
  2. `postgres:13` metadata database (Render Free Postgres databases expire after **30 days**).
  3. `redis:6` cache/broker (no persistent free Redis on Render without limits).
- **Recommendation:** Keep Apache Superset local via `dashboard/docker-compose.yml` (priority 6). Do **not** deploy Superset to Render Free.

---

## 12. Recommended Deployment Sequence

1. **Approve Small Prep Patch (Phase 2):**
   - Add `PyYAML>=6.0.0` to `backend/requirements.txt`.
   - Add `CORS_ORIGINS` env var support in `backend/app/core/config.py` (optional if using `/api/*` rewrite, but good practice).
   - Optionally disable silent `previewData.ts` fallback in production builds (`frontend/src/api/client.ts`) so Snowflake/API issues surface honestly rather than showing preview data.
   - Update `AnalyticsPage.tsx` to clearly indicate when Superset is local-only rather than hardcoding `http://localhost:8088` as an actionable error.
2. **Verify Local Build:** Run `npm ci && npm run build` in `frontend/` and verify `uvicorn backend.app.main:app` with only `backend/requirements.txt` installed.
3. **Ensure Snowflake Has Fresh Data:** Run your local Kafka + simulator + consumer + `dbt` pipeline briefly so `ATMOSYNC_DB` marts are populated.
4. **Deploy `atmosync-api` (Render Free Web Service):** Configure `SNOWFLAKE_*` env vars and verify `https://atmosync-api.onrender.com/api/health` returns `"snowflake_connected": true`.
5. **Deploy `atmosync-dashboard` (Render Static Site):** Configure `/api/*` → `atmosync-api` rewrite and `/*` → `/index.html` SPA rewrite.
6. **Verify End-to-End:** Open your single primary public URL (`https://atmosync-dashboard.onrender.com`), verify all 8 pages load real Snowflake data, and set `ATMOSYNC_FRONTEND_URL` on `atmosync-api` to the public URL.

---

## 13. Phase 2 Implementation Summary (Changes Applied)

### Changes Made & Files Modified
1. **Backend Python Dependency (`backend/requirements.txt`):**
   - Added `PyYAML>=6.0.0` (required by `backend/app/services/data_quality_artifacts.py`) without pulling in heavy root `requirements.txt` packages (`confluent-kafka`, `dbt-snowflake`, `pandas`, `streamlit`).
2. **Configurable CORS (`backend/app/core/config.py`):**
   - Added `_parse_cors_origins()` to read comma-separated `CORS_ORIGINS` from the environment, stripping whitespace and rejecting `"*"` wildcards when `allow_credentials=True`.
   - Retained `http://localhost:5173`, `http://127.0.0.1:5173`, and `http://localhost:4173` as defaults for local development.
3. **Frontend API Base URL & Production Error Handling (`frontend/src/api/client.ts`, `frontend/src/components/StatusStates.tsx`, `frontend/src/vite-env.d.ts`):**
   - Added `VITE_API_BASE_URL` support in `client.ts` while preserving relative `/api/*` paths when unset (for Render Static Site `/api/*` rewrite rules and Vite dev proxy).
   - Updated `withPreviewFallback()` so production builds (`!import.meta.env.DEV`) rethrow API errors instead of silently displaying `previewData.ts` fabricated/reference data; dev-mode preview fallback is preserved.
   - Added a **Retry** button to `ErrorState` in `StatusStates.tsx`.
   - Added `frontend/src/vite-env.d.ts` (`/// <reference types="vite/client" />`) so `import.meta.env` passes strict `tsc -b` checks.
4. **Configurable Superset URL (`frontend/src/pages/AnalyticsPage.tsx`):**
   - Removed the hardcoded `http://localhost:8088/superset/dashboard/1/` constant.
   - Added `VITE_SUPERSET_URL` support and suppressed localhost fallback URLs in production builds, showing an explicit not-configured message when Superset is not hosted.

### Remaining Blockers / Pre-Deploy Notes
- **Render Dashboard Setup Required:** The two Render services (`atmosync-api` Free Web Service and `atmosync-dashboard` Static Site with `/api/*` and `/*` rewrites) and `SNOWFLAKE_*` environment variables must be configured in the Render Dashboard.
- **Cold Starts & Local Pipeline:** Render Free Web Service sleeps after 15 minutes of inactivity (30–60s cold start), and Snowflake `ATMOSYNC_WH` must have auto-resume enabled and allow Render outbound IPs. Live streaming updates still depend on running Kafka, the sensor simulator, consumer, and `dbt` locally.

---

## 14. Phase 2.5 Final Review & Deployment Verdict

### 1. Git Diff Review
All Phase 2 changes across `backend/requirements.txt`, `backend/app/core/config.py`, `frontend/src/api/client.ts`, `frontend/src/components/StatusStates.tsx`, `frontend/src/pages/AnalyticsPage.tsx`, and `frontend/src/vite-env.d.ts` were reviewed:
- `PyYAML>=6.0.0` is added to `backend/requirements.txt` without bloating backend dependencies.
- `CORS_ORIGINS` is configurable, rejects `*` wildcards when `allow_credentials=True`, and retains localhost defaults.
- Frontend supports `VITE_API_BASE_URL` and relative `/api/*` paths; production builds (`!import.meta.env.DEV`) rethrow API errors instead of silently falling back to `previewData.ts`, and `ErrorState` provides a `Retry` button.
- `AnalyticsPage.tsx` uses `VITE_SUPERSET_URL` and suppresses localhost URLs in production.
- `GET /api/health` does not depend on Kafka and returns HTTP `200` with Snowflake status.
- No unrelated business logic, dbt SQL, Kafka schemas, or secrets were introduced or modified. *(Note: `dashboard/config/superset_config.py` and `reports/final_review/phase_9_release_report.md` were already dirty/untracked in the working tree prior to Phase 1.)*

### 2. Investigation of Non-Deployment Test Issues
- **`tests/test_dbt_and_dashboard_integration.py::test_dbt_arbitrage_mart_no_fabricated_prices` (1 Failed):**
  - The test asserts `"ref('fct_spoilage_risk')" in content` on `fct_arbitrage_opportunities.sql`. However, `fct_arbitrage_opportunities.sql` reads from `{{ ref('fct_route_market_options') }}` (which itself references `fct_spoilage_risk`) and preserves all required arbitrage & 4.0h safety-margin logic.
  - **Classification:** Pre-existing stale test assertion; **not** caused by Phase 2 and **not** a deployment blocker.
- **`tests/test_team_commit_day_report.py` (13 Errors):**
  - The `temp_team_repo` fixture fails on `git clone` with exit status `128` due to Git for Windows MSYS2 `sh.exe` failing (`NtCreateDirectoryObject(...): 0xC0000022`) inside the restricted Windows sandbox.
  - **Classification:** Windows sandbox / MSYS2 environment restriction; **not** a Git config bug, test bug, or application defect.

### 3. Deployment-Relevant Verification Results
- **Backend imports & `CORS_ORIGINS` test:** Passed (`Allowed ACAO: https://atmosync-dashboard.onrender.com`, `Blocked ACAO: None` when `*` was injected).
- **Backend API suite (`pytest tests/test_backend_api.py -v`):** `4 passed`.
- **Health endpoint (`GET /api/health`):** HTTP `200` with all 7 expected JSON keys (no Kafka dependency).
- **Uvicorn `$PORT` binding (`uvicorn --help`):** Confirmed `--host 0.0.0.0 --port $PORT` is supported for Render's dynamic `PORT`.
- **Frontend TypeScript (`npx tsc -b`):** Passed (`0` errors).
- **Frontend production build (`npm run build`):** Passed (`dist/` built cleanly).
- **Frontend navigation tests (`node tests/navigation.test.mjs`):** Passed (`FRONTEND_NAVIGATION_TESTS_PASSED`).

### 4. Exact Render Configuration & Snowflake Connectivity
- **Frontend (Render Static Site):** Root Directory `frontend` | Build Command `npm ci && npm run build` | Publish Directory `dist` | Rewrites: `/api/*` → `https://<backend>.onrender.com/api/:splat` (`200`), `/*` → `/index.html` (`200`).
- **Backend (Render Free Web Service):** Root Directory `.` (repo root) | Build Command `pip install --upgrade pip && pip install -r backend/requirements.txt` | Start Command `uvicorn backend.app.main:app --host 0.0.0.0 --port $PORT` | Health Check Path `/api/health`.
- **Required Snowflake Env Vars (configure as Secret Env Vars in Render Dashboard):** `SNOWFLAKE_ACCOUNT`, `SNOWFLAKE_USER`, `SNOWFLAKE_PASSWORD`, `SNOWFLAKE_WAREHOUSE`, `SNOWFLAKE_DATABASE` (`ATMOSYNC_DB`), `SNOWFLAKE_SCHEMA` (`RAW`), and optional `SNOWFLAKE_ROLE`.

### 5. Final Verdict
**READY FOR DEPLOYMENT** *(pending your approval to commit and push the Phase 2 changes to `origin/main` so Render can build from the updated repository).*

---

## 15. Post-Deploy Hotfix: Missing `jsonschema` Dependency

- **Symptom Observed on Render (`GET /api/health`):**
  `"Snowflake connector unavailable in this runtime environment: No module named 'jsonschema'"`
- **Root Cause:**
  1. `backend/app/repositories/snowflake_repo.py` imports `from snowflake.connection import SnowflakeConnectionError, get_snowflake_connection`.
  2. Importing `snowflake.connection` executes `snowflake/__init__.py`, which imports `snowflake.ingestion`.
  3. `snowflake/ingestion.py` imports `shared.validation.sensor_validator`, which requires `jsonschema`.
- **Fix Applied (`backend/requirements.txt`):**
  - Added `jsonschema>=4.20.0` (matching root `requirements.txt`) to `backend/requirements.txt`.
  - Audited all transitive third-party imports across `backend/`, `snowflake/`, `shared/`, and `dashboard/data_quality/` (`fastapi`, `uvicorn`, `pydantic`, `python-dotenv`, `snowflake-connector-python`, `httpx`, `PyYAML`, `jsonschema`) — no other dependencies are missing.



