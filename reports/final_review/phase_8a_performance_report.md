# AtmoSync Phase 8A — Final Performance Optimization & Verification Report

**Date:** 2026-12-08  
**Repository:** `D:\Infotach Internship\Project-1-AtmoSync` (`main` branch)  
**Final Performance Verdict:** **PASS**

---

## 1. Original Problem

Phase 7 QA identified slow initial dashboard loading (`"Loading cold-chain telemetry..."` visible for extended periods), with `/api/overview` measured at `~8.8s` standalone and up to `~52.7s` under concurrent page-load requests.

---

## 2. Root Cause (Profiling Evidence)

Inspecting `backend/app/repositories/snowflake_repo.py`, `backend/app/services/command_centre_service.py`, `backend/app/routers/api.py`, and `atmosync-fastapi` logs revealed two primary bottlenecks:

1. **Per-Query Snowflake Login/Logout Overhead (`snowflake_repo.py`):**
   - `SnowflakeRepository._query()` called `get_snowflake_connection()` and `conn.close()` on every single SQL query.
   - FastAPI log timestamps confirmed each Snowflake HTTPS login took `~1.3s` and logout took `~0.3s`, whereas the actual SQL query execution took only `~0.17s–0.52s`. Over **80%** of endpoint latency was spent authenticating and closing sessions.
   - Across 6 baseline endpoint calls, `atmosync-fastapi` opened and closed **14 separate Snowflake connections**.
2. **Unused Queries in `get_overview()` (`command_centre_service.py`):**
   - `CommandCentreService.get_overview()` called `self.repo.get_data_quality_summary(limit=10)`, which executed **3 SQL queries** (`agg_sql`, `recent_sql`, `trend_sql`) even though `/api/overview` only uses `pass_rate_pct` from `agg_sql`.
   - Combined with `get_arbitrage_containers()` and `get_total_sensor_readings_count()`, a single `/api/overview` call executed **5 SQL queries** (5 separate Snowflake logins), while `Layout.tsx` concurrently called `/api/pipeline/health` (2 more logins).

---

## 3. Changes Made

Only minimal, evidence-based changes were applied, preserving data freshness, thread safety, and all API/Kafka schemas:

1. **Thread-Local Snowflake Connection Reuse with Single Stale-Session Retry (`backend/app/repositories/snowflake_repo.py`):**
   - Added `threading.local()` storage (`_thread_local.conn`) via `_get_thread_connection()` and `_discard_thread_connection()`.
   - Each AnyIO/FastAPI worker thread reuses its own dedicated Snowflake connection (`conn.is_closed()` checked before reuse) — preventing unsafe cross-thread session sharing.
   - Cursors are still closed in `finally:` on every query. If a cached connection fails due to an expired/stale session, `_query()` discards it, opens a fresh connection once, and retries once.
2. **Skip Unused Detail Queries on `/api/overview` (`backend/app/repositories/snowflake_repo.py`, `backend/app/services/command_centre_service.py`):**
   - Added `include_details: bool = True` to `SnowflakeRepository.get_data_quality_summary()`.
   - `CommandCentreService.get_overview()` passes `include_details=False`, eliminating `recent_sql` and `trend_sql` on Overview requests (reducing `/api/overview` from 5 SQL queries to 3 SQL queries) while keeping `/api/data-quality` unchanged.
3. **Regression Test Added (`tests/test_backend_api.py`):**
   - Added `test_snowflake_repo_reuses_thread_connection_and_retries_stale_session` verifying thread-local connection reuse and automatic single-retry recovery on stale sessions.

*(No TTL response cache was added because connection reuse + query trimming already reduced warm endpoint latencies below `0.8s` with 100% live Snowflake freshness.)*

---

## 4. Before & After Measurements

All timings measured against `http://127.0.0.1:5173/api/...` (React Vite proxy → `atmosync-fastapi` → Snowflake `ATMOSYNC_DB`):

| Endpoint | BEFORE (Cold Login/Query) | WARMUP (First Request) | AFTER (Warm Thread-Local) | Speedup |
|---|---|---|---|---|
| `/api/overview` | `7.662s` *(up to `52.7s` in Phase 7)* | `2.666s` | `0.626s` | **12.2× faster (`-91.8%`)** |
| `/api/pipeline/health` | `3.466s` | `0.908s` | `0.785s` | **4.4× faster (`-77.4%`)** |
| `/api/data-quality` | `4.096s` | `1.653s` | `0.662s` | **6.2× faster (`-83.8%`)** |
| `/api/containers/C003/sensors` | `2.257s` | `0.825s` | `0.300s` | **7.5× faster (`-86.7%`)** |
| `/api/containers/C003/risk` | `2.158s` | `0.350s` | `0.310s` | **7.0× faster (`-85.6%`)** |
| `/api/routes/navigation` | `3.105s` | `0.453s` | `0.376s` | **8.3× faster (`-87.9%`)** |

- **Snowflake Connections Opened:**
  - **Before:** `14` Snowflake logins across 6 endpoint requests (1 login per SQL query).
  - **After:** `2` total Snowflake logins in `atmosync-fastapi` across the entire `WARMUP` + `AFTER` + live E2E + 13-endpoint smoke run (~30+ SQL queries, 1 login per active worker thread).
- **Data Freshness Before & After:**
  - Live Kafka → Snowflake ingestion verified over 15s: `total_sensor_readings` increased from `27150` to `27159` (`delta = +9`), `/api/pipeline/health` reported `overall_status = "LIVE"`, `freshness_age_seconds = 6.3`, `raw_row_count = 27159`.

---

## 5. Regression Results (Linux Docker Runtime)

| Check | Result |
|---|---|
| Python `pytest` (6 core suites) | **PASS** — `99 passed, 1 warning in 3.39s` (`0` failed, `0` skipped) |
| Frontend navigation tests (`node tests/navigation.test.mjs`) | **PASS** — `FRONTEND_NAVIGATION_TESTS_PASSED` |
| TypeScript check (`npx tsc --noEmit`) | **PASS** — Exit `0` |
| Vite production build (`npm run build`) | **PASS** — `3129 modules transformed`, `built in 22.77s` |
| `dbt parse` & `dbt compile` | **PASS** — `5 models, 86 data tests, 1 seed, 1 source` |
| `dbt run` | **PASS** — `PASS=5 WARN=0 ERROR=0` (`9.52s`) |
| `dbt test` | **PASS** — `PASS=86 WARN=0 ERROR=0` (`11.81s`) |
| API smoke tests (13 `/api/*` endpoints via `:5173`) | **PASS** — All 13 returned `HTTP 200` |
| Live Kafka → Snowflake ingestion | **PASS** — `+9` rows in 15s, `freshness_age_seconds = 6.3` |
| `git diff --check` | **PASS** — Exit `0` |

---

## 6. Remaining Limitations

1. **First Request Per Worker Thread:** The very first request hitting a newly spawned FastAPI worker thread incurs a one-time `~1.3s` Snowflake login (`WARMUP /api/overview: 2.666s`), after which subsequent requests on that thread run in `~0.30s–0.79s`.
2. **Post-Optimization Browser Timing (`NOT VERIFIED`):** Edge CDP (`127.0.0.1:9222`) was unavailable after the environment restart (`ECONNREFUSED`), so initial browser paint timing was not re-measured directly in Edge after Phase 8A changes; however, the underlying `/api/overview` and `/api/pipeline/health` endpoints that gate initial dashboard rendering were directly measured at `0.626s` and `0.785s`.

---

## 7. Final Recommendation

**Ready for final presentation:** Yes. All pipeline stages (Kafka simulator → consumer → Snowflake → dbt → FastAPI → React + 3D GLB/MapLibre + Superset), live ingestion freshness, visual QA across all 8 pages (Phase 7), and sub-second warm API performance (Phase 8A) are verified inside the Linux Docker runtime with zero test failures.
