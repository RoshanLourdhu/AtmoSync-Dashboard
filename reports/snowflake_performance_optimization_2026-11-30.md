# AtmoSync – Snowflake Performance Optimization & Query Efficiency Report

**Date:** 2026-11-30  
**Workspace:** `D:\Infotach Internship\Project-1-AtmoSync` (`roshan` branch)  
**Database / Schemas:** `ATMOSYNC_DB` (`RAW`, `ANALYTICS_STAGING`, `ANALYTICS_MARTS`)

---

## 1. Baseline Measurements (Uncached, `USE_CACHED_RESULT = FALSE`)

### Table Sizes & Clustering
| Schema | Object | Type | Rows | Bytes | Clustering Key |
| :--- | :--- | :--- | :---: | :---: | :--- |
| `RAW` | `SENSOR_READINGS` | `BASE TABLE` | `93` | `3,584` | `None` |
| `ANALYTICS_STAGING` | `STG_SENSOR_READINGS` | `VIEW` | — | — | `None` |
| `ANALYTICS_MARTS` | `FCT_SENSOR_DATA_QUALITY` | `BASE TABLE` | `93` | `5,632` | `None` |
| `ANALYTICS_MARTS` | `FCT_SPOILAGE_RISK` | `BASE TABLE` | `93` | `9,216` | `None` |
| `ANALYTICS_MARTS` | `FCT_ROUTE_MARKET_OPTIONS` | `BASE TABLE` | `12` | `3,584` | `None` |
| `ANALYTICS_MARTS` | `FCT_ARBITRAGE_OPPORTUNITIES` | `BASE TABLE` | `3` | `3,072` | `None` |
| `ANALYTICS_MARTS` | `MOCK_MARKET_ROUTES` | `BASE TABLE` | `12` | `2,048` | `None` |

### Representative Query Benchmarks (Before vs. After)
| Query | Before (`EXECUTION_TIME` / `BYTES_SCANNED` / `TOTAL_ELAPSED_TIME`) | After (`EXECUTION_TIME` / `BYTES_SCANNED` / `TOTAL_ELAPSED_TIME`) |
| :--- | :--- | :--- |
| `Q1_timeseries_range` (`STG_SENSOR_READINGS`) | `14 ms` / `7,168 B` / `100 ms` | `15 ms` / `7,168 B` / `96 ms` |
| `Q2_container_filter` (`STG_SENSOR_READINGS`) | `14 ms` / `3,584 B` / `81 ms` | `13 ms` / `3,584 B` / `110 ms` |
| `Q3_spoilage_risk_summary` (`FCT_SPOILAGE_RISK`) | `9 ms` / `9,216 B` / `84 ms` | `10 ms` / `9,216 B` / `43 ms` |
| `Q4_route_feasibility` (`FCT_ROUTE_MARKET_OPTIONS`) | `10 ms` / `3,584 B` / `56 ms` | `10 ms` / `3,584 B` / `68 ms` |
| `Q5_arbitrage_summary` (`FCT_ARBITRAGE_OPPORTUNITIES`) | `9 ms` / `3,072 B` / `40 ms` | `9 ms` / `3,072 B` / `50 ms` |

---

## 2. Bottlenecks & Honest Scale Assessment
1. **Current Dataset Size (`93` rows, `2 KB – 9.2 KB`, single micro-partition):** Every table fits inside a single Snowflake micro-partition, and uncached query execution takes `9–15 ms` inside Snowflake. As expected at this scale, before-and-after `BYTES_SCANNED` is identical (`3,072–9,216` bytes), so runtime benchmarks on `93` rows cannot demonstrate micro-partition pruning gains yet.
2. **Future Scaling Bottleneck (`dbt run` full-refresh):** `FCT_SPOILAGE_RISK` previously rebuilt the entire table (`CREATE OR REPLACE TABLE`) with a rolling 6-reading window function on every 60-second `run_dbt_scheduler.py` cycle. At `5s` streaming (`~51,840` rows/day across 3 containers, or millions with more containers), full-refresh rebuilds scale as $O(N)$.
3. **Staging View (`STG_SENSOR_READINGS`):** Kept as a `VIEW` (`ROW_NUMBER()` deduplication over `RAW.SENSOR_READINGS`). This trades a small per-query window sort (`7,168 B` scanned) for immediate visibility of new `RAW` rows in Superset Charts 1–3 between 60-second `dbt run` cycles.

---

## 3. Optimizations Implemented & Trade-Offs
1. **Transient Mart Tables (`dbt_analytics/dbt_project.yml` -> `+transient: true` under `marts`):**
   - **Benefit:** Eliminates Snowflake 7-day Fail-safe storage overhead on deterministically rebuildable analytics marts while retaining 1-day Time Travel.
   - **Trade-off:** Fail-safe recovery is disabled for marts (safe because `RAW.SENSOR_READINGS` remains permanent and marts are rebuilt from `RAW`).
2. **Incremental Merge on `fct_spoilage_risk.sql` (`materialized='incremental'`, `unique_key=['container_id', 'recorded_at']`, `incremental_strategy='merge'`, `transient=true`):**
   - **Benefit:** Bounds future `dbt run` compute to a 1-hour `ingested_at` lookback window (`DATEADD(hour, -1, MAX(ingested_at))`) while preserving accuracy of the 6-reading rolling window across batch boundaries.
   - **Trade-off:** Slightly more complex `MERGE` SQL vs. `CREATE OR REPLACE TABLE`; full rebuild remains available via `dbt run --full-refresh`.
3. **Intentionally Deferred (Premature at Current Scale):**
   - **Automatic Clustering (`CLUSTER BY`):** Not enabled on `RAW.SENSOR_READINGS` or `FCT_SPOILAGE_RISK` because all tables are `< 10 KB` (1 micro-partition). Enabling `CLUSTER BY` now would add background Automatic Clustering credits with zero pruning benefit.
   - **Scale-Up Recommendation:** Once `RAW.SENSOR_READINGS` or `FCT_SPOILAGE_RISK` exceeds `> 1 GB` (~10M+ rows across many micro-partitions), add `CLUSTER BY (TO_DATE(RECORDED_AT), CONTAINER_ID)` and consider materializing `STG_SENSOR_READINGS` as an incremental table.

---

## 4. Regression & Verification Results
- **`dbt debug`, `dbt parse`, `dbt compile`, `dbt run --full-refresh`, incremental `dbt run`, `dbt test`:** All passed (`PASS=86 WARN=0 ERROR=0` on `dbt test`).
- **Python Regression Suite (`pytest`):** `49 passed, 0 failed` (`tests/test_dbt_scheduler.py`, `tests/test_continuous_simulation.py`, `tests/integration/test_pipeline_smoke.py`, `dashboard/data_quality/` excluding `test_report_generator.py` due to Windows WDAC).
- **`git diff --check`:** Passed (`exit_code=0`).
- **Superset Dashboard ID `1`:** `Published: True`, `refresh_frequency: 30`, all `12/12` charts and `10/10` native filters verified (`error=None`).
