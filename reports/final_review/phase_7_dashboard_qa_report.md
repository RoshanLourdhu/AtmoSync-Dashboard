# AtmoSync Phase 7 — Final Dashboard Visual QA & Functional Verification Report

**Date:** 2026-12-04  
**Repository:** `D:\Infotach Internship\Project-1-AtmoSync` (`main` branch)  
**Browser Inspected:** Microsoft Edge `158.0.4370.45` (via existing session CDP at `http://127.0.0.1:9222`)  
**Application URL:** `http://127.0.0.1:5173/`  
**Final QA Verdict:** **PASS WITH LIMITATIONS**

---

## 1. Environment & Runtime Status (`PASS`)

- **WSL2 / Docker Desktop:** `docker-desktop` Running (WSL v2); `docker info` exit `0`.
- **Running Containers (no duplicates):**
  - `atmosync-frontend` (`Up`, healthy, `:5173`)
  - `atmosync-fastapi` (`Up`, healthy, `:8000`)
  - `atmosync-simulator` (`Up`)
  - `atmosync-consumer` (`Up`)
  - `atmosync-dbt-scheduler` (`Up`)
  - `atmosync-kafka` (`Up`, healthy, `:9092`)
  - `dashboard-superset-1` (`Up`, healthy, `:8088`), `dashboard-postgres-1` (`Up`, healthy), `dashboard-redis-1` (`Up`)
- **Pipeline Health (`/api/pipeline/health`):** `overall_status: "LIVE"`, `freshness_age_seconds: 3.3` at baseline, all 10 service indicators `LIVE`.

---

## 2. Eight-Page Inspection Checklist

| # | Page | Route | Status | Verified Observations |
|---|---|---|---|---|
| 1 | Overview | `/` | **PASS** | Displays `CONTAINERS MONITORED: 3 (24263 total readings)`, `CRITICAL RISK CONTAINERS: 0 (3 warning / 0 normal)`, `ESTIMATED NET BENEFIT: ₹3,000`, `DATA QUALITY PASS RATE: 94.84%`, Active Container Fleet table (`C001`, `C002`, `C003`), Active Critical / Warning Alerts with `2026-12-04` timestamps, Fleet Spoilage Risk chart, and explicit `SIMULATED_REFERENCE_DATA (no live GPS)` banner. |
| 2 | 3D Shipment Tracking | `/tracking` | **PASS** | Renders CARTO Dark Matter MapLibre basemap (`maplibregl-canvas` 739×478), cyan OSRM road route, dashed alternative routes, toll markers, `Origin: Hosur` → `Mumbai ★` / `Chennai` / `Bengaluru` / `Hyderabad` buttons, turn-by-turn navigation banner, `Upcoming Turns`, and the actual `reefer-semi.glb` 3D truck (`358×286` WebGL canvas). Explicitly labeled `SIMULATED JOURNEY — NO LIVE GPS`. |
| 3 | Sensor Monitoring | `/sensors` | **PASS** | Displays `LATEST TEMPERATURE`, `LATEST HUMIDITY`, `LATEST VIBRATION`, `READINGS LOADED: 100 (2026-12-04 17:14:36)` and smooth multi-series chart (`Temp`, `Humidity`, `Vibration`) with metric and container selectors. *(Fixed stale 2026-12-02 sort order during Phase 7.)* |
| 4 | Spoilage Intelligence | `/spoilage` | **PASS** | Displays rolling temp/threshold (`8.65 °C / Threshold: 8 °C`), exposure factors (`1.16`, `1.00`), `EST. REMAINING SHELF LIFE: 86.0 % (TTS: 61.9 hrs)`, area chart, and chronological table with `2026-12-04T17:12:46+00:00` timestamps. |
| 5 | Route Intelligence | `/routes` | **PASS** | Compares `Bengaluru`, `Chennai (Recommended)`, `Hyderabad`, and `Mumbai (Current Route)` with road distance, travel duration, arrival time, safety margin, net revenue, and net benefit; includes `All Markets` / `Feasible` / `Profitable` filters, bar chart, comparison matrix, and `Inspect Chennai on 3D Map` deep link. |
| 6 | Data Quality | `/data-quality` | **PASS** | Displays `TOTAL RECORDS PROCESSED: 24284`, `VALID RECORDS (PASS): 23045 (94.9% pass rate)`, `JSON Schema Validation: VALID` (7 canonical fields), `Quality Issue & Outlier Summary (Score: 85%)`, `YAML Config Validation: Passed`, `Data Quality Trend` bar chart (`2026-11-27` to `2026-12-04 17:00`), `Quality Report Details`, and `Download JSON Report` button. |
| 7 | System Operations | `/operations` | **PASS** | Displays `OVERALL PIPELINE STATUS: LIVE`, `DATA FRESHNESS AGE: 2.2s`, `LATEST SNOWFLAKE EVENT`, `KAFKA CONSUMER LAG: 3`, all 10 service cards (`LIVE`), `Refresh` button, and PowerShell launcher instructions. |
| 8 | Superset Analytics | `/analytics` | **PASS** | Displays `Superset healthy (login required on first visit) (http://localhost:8088/superset/dashboard/1/)`, `Check Status` button, and `Launch Superset Dashboard` link. |

---

## 3. Browser & Interaction Test Results

- **Console & Runtime Errors (after fixes):** `0` console errors, `0` uncaught `pageerror` exceptions, `0` HTTP `>= 400` responses on `127.0.0.1:5173`. *(An initial 404 console error on `/` for `/favicon.ico` did not recur in the full interaction sweep.)*
- **Navigation between all 8 pages:** **PASS** (verified clicking every sidebar link).
- **Route Intelligence → 3D Map Deep Link:** **PASS** (clicking `Inspect ... on 3D Map` navigated to `http://127.0.0.1:5173/tracking?container=C001&destination=Mumbai` with container and destination preselected).
- **3D Tracking Controls:** **PASS**
  - `Start Navigation` / `Pause`: verified `Route Progress` advanced (`0%` → `1%`), `Status` changed (`READY` → `PAUSED`), and turn-by-turn instruction updated (`13.3 km • Turn left onto Hewlett Packard Avenue`).
  - `Follow Truck` / `Free Explore` toggle: **PASS**.
  - `Fit Route`: **PASS**.
  - `Forward` / `Reverse` toggle: **PASS**.
- **Data Quality Report Inspection:** **PASS** (`Quality Report Details` JSON rendered in-page).
- **Data Quality Download Button (`Download JSON Report`):** **NOT VERIFIED** (button is rendered and `/api/data-quality/artifacts` returned `200`, but browser file-save dialog/blob download was not automated).

---

## 4. 3D Truck & Map Verification (`PASS`)

- **Supplied GLB Asset:** `HEAD http://127.0.0.1:5173/models/reefer-semi.glb` returned `HTTP/1.1 200 OK`, `Content-Length: 8055900`, `Content-Type: model/gltf-binary`.
- **Visual WebGL Inspection:** Confirmed in `02_tracking.png` and `02_tracking_active.png` that the actual supplied `reefer-semi.glb` refrigerated semi-truck (white refrigerated trailer, detailed cab, wheels, road plane, heading indicator) renders inside the `358×286` Three.js canvas with `Inspect 360°`, `Follow Nav`, and `Reset Camera` controls.
- **MapLibre Route Display:** Confirmed in `02_tracking_active.png` that the CARTO Dark Matter basemap, active cyan OSRM road route, dashed alternative routes, toll markers, and market destination chips render cleanly inside the `739×478` `maplibregl-canvas`.

---

## 5. Backend & Data Integration Verification (`PASS`)

- **Live Kafka → Snowflake → FastAPI Ingestion:**
  - Baseline `/api/overview`: `total_sensor_readings = 24438` (`latest_recorded_at = 2026-12-04T17:15:46+00:00`)
  - After 15s `/api/overview`: `total_sensor_readings = 24453` (`latest_recorded_at = 2026-12-04T17:17:27+00:00`, `delta = +15`)
- **API Smoke Tests (all 13 probed endpoints via `http://127.0.0.1:5173/api/...`):** All returned `HTTP 200` (`/api/health`, `/api/pipeline/health`, `/api/superset/health`, `/api/overview`, `/api/containers`, `/api/containers/C003/sensors`, `/api/containers/C003/risk`, `/api/routes`, `/api/routes/recommendations`, `/api/routes/navigation?shipment_id=SHIP-1001`, `/api/alerts`, `/api/data-quality`, `/api/data-quality/artifacts`).

---

## 6. Tests & Build Results (`PASS`)

All commands executed inside the Linux Docker runtime:

| Check | Command / Scope | Result |
|---|---|---|
| Python pytest suite | `pytest tests/test_routing_provider.py tests/test_backend_api.py tests/test_kafka_producer.py tests/test_kafka_consumer.py tests/test_snowflake_ingestion.py tests/test_snowflake_batch_ingestion.py -v` | **PASS** — `98 passed, 1 warning in 3.37s` (`0` failed, `0` skipped) |
| Frontend navigation tests | `node tests/navigation.test.mjs` | **PASS** — `FRONTEND_NAVIGATION_TESTS_PASSED` |
| TypeScript check | `npx tsc --noEmit` | **PASS** — Exit `0` |
| Vite production build | `npm run build` (`tsc -b && vite build`) | **PASS** — `✓ 3129 modules transformed`, `✓ built in 23.08s` |
| dbt parse & compile | `dbt parse --profiles-dir . && dbt compile --profiles-dir .` | **PASS** — `5 models, 86 data tests, 1 seed, 1 source` |
| dbt run | `dbt run --profiles-dir .` | **PASS** — `PASS=5 WARN=0 ERROR=0 SKIP=0 TOTAL=5` (`10.34s`) |
| dbt test | `dbt test --profiles-dir .` | **PASS** — `PASS=86 WARN=0 ERROR=0 SKIP=0 TOTAL=86` (`13.43s`) |
| Git diff hygiene | `git diff --check` | **PASS** — Exit `0` |

---

## 7. Defects Found & Fixes Applied

1. **Defect: Sensor Monitoring & Spoilage Intelligence displayed historical (`2026-11-27` / `2026-12-02`) rows instead of latest live (`2026-12-04`) telemetry**
   - **Affected pages:** Sensor Monitoring (`/sensors`), Spoilage Intelligence (`/spoilage`), and Data Quality hourly trend (`/data-quality`).
   - **Root cause:** `SnowflakeRepository.get_container_sensors`, `get_container_risk_history`, and `get_data_quality_summary` (`trend_sql`) in `backend/app/repositories/snowflake_repo.py` used `ORDER BY ... ASC LIMIT %s`, returning the oldest rows rather than the most recent rows.
   - **Fix applied:** Changed those three queries to `ORDER BY ... DESC LIMIT ...` and reversed the returned list in Python (`[::-1]`) so callers still receive ascending chronological series containing the **latest** records.
   - **Regression test added:** `test_snowflake_repo_returns_latest_history_in_chronological_order` in `tests/test_backend_api.py`.
   - **Verification:** Re-verified live in Edge (`03_sensors_fixed.png` showing `2026-12-04 17:14:36`, `04_spoilage_fixed.png` showing `2026-12-04T17:12:46+00:00`) and via `pytest` (`98 passed`).

---

## 8. Remaining Limitations & Unverified Items

1. **Snowflake Per-Query Connection Latency (Observed Limitation):**
   - `SnowflakeRepository._query()` opens and closes a fresh Snowflake session per query. Under concurrent page load, `/api/overview` was observed taking `~8.8s` to `~52.7s`, causing the `Loading cold-chain telemetry...` state to remain visible for several seconds on initial load.
2. **Data Quality JSON File Download Dialog (`NOT VERIFIED`):**
   - The `Download JSON Report` button is present and `/api/data-quality/artifacts` returns `200`, but triggering and saving the downloaded file in Edge was not automated.
3. **Superset Interactive Login (`NOT VERIFIED`):**
   - `/analytics` and `/api/superset/health` confirm Superset is `LIVE` and reachable (`dashboard_reachable: true`, `auth_required: true`), but interactive Superset login and chart rendering inside `:8088` were not automated.

---

## 9. Visual Evidence (Screenshots)

Saved under `reports/final_review/screenshots/`:
- `01_overview_loaded.png` — Overview KPIs, fleet table, alerts, risk chart
- `02_tracking_active.png` — MapLibre OSRM route + `reefer-semi.glb` 3D truck + turn-by-turn navigation
- `03_sensors_fixed.png` — Sensor Monitoring with live `2026-12-04 17:14:36` readings
- `04_spoilage_fixed.png` — Spoilage Intelligence with live `2026-12-04T17:12:46+00:00` data
- `05_routes.png` — Route Intelligence market comparison cards and financial chart
- `06_data_quality_loaded.png` — Data Quality validation cards, trend chart, and report details
- `07_operations.png` — System Operations with all 10 `LIVE` service indicators
- `08_analytics.png` — Superset Analytics integration page
