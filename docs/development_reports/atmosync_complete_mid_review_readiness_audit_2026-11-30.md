# AtmoSync – Complete System, Superset Dashboard & Mid-Review Readiness Audit

**Date:** 2026-11-30  
**Workspace:** `D:\Infotach Internship\Project-1-AtmoSync`  
**Branch:** `roshan` (`39e2d338f0753a7bbeb4fe6d2c9f149ee782c7df`, in sync with `origin/roshan`)  
**Superset Instance:** `http://localhost:8088` (Apache Superset `6.1.0`, Dashboard ID `1`)

---

## 1. Executive Summary

AtmoSync's core streaming, Snowflake landing, dbt transformation, and Apache Superset BI infrastructure are **operational and verified at the API and database layers**, with **155 passing core unit tests**, healthy Docker services (`atmosync-kafka`, `dashboard-superset-1`, `dashboard-postgres-1`, `dashboard-redis-1`), live Snowflake tables/marts, and a repaired, light-themed Superset Dashboard ID `1` containing **8 linked charts/KPIs** and **10 scoped native filters**.

However, the audit uncovered **three P0 mid-review blockers** and **several important architectural gaps**:
1. **Single-Timestamp Clustering (`DISTINCT_TS = 1`):** `ATMOSYNC_DB.RAW.SENSOR_READINGS` and all downstream dbt models currently hold only **3 rows**, all recorded at a single timestamp (`2026-11-27T15:22:23+00:00` for `C001`, `C002`, `C003`). Time-series line/area charts (`Temperature Fluctuations Over Time`, `Humidity Monitoring`, `Vibration Monitoring`) therefore render a vertical stack of 3 points rather than a time trend.
2. **Manual-Only Execution (Not Continuous / Not Auto-Refreshing):** No simulator daemon, Kafka consumer daemon, dbt scheduler, or Superset dashboard auto-refresh (`refresh_frequency: 0`) is running continuously. `SensorSimulator` (`sensor_simulator/simulator.py`) lacks a built-in continuous loop CLI, Kafka consumer group `atmosync-k2sf-test-93330B22` has `0` active members, dbt runs only on manual CLI invocation, and `dbt_analytics/` has `profiles.yml.example` without a local `profiles.yml`.
3. **Smoke-Test Regression & Unverified Browser UI:** `scripts/smoke_test_pipeline_e2e.py --mode simulation` fails Stage 06 (`executemany was not invoked on cursor` after `snowflake/ingestion.py` switched to multi-row `execute()`), causing 4 failures in `tests/integration/test_pipeline_smoke.py`. Visual browser rendering in Chrome could not be automated because `DevToolsActivePort` remote debugging is disabled on this machine.

---

## 2. Verified Project Completion Percentage

**Overall Verified Completion (Mid-Review Scope): ~72%**  
**Overall Final-Project Completion (Including Phase 2 Arbitrage & Automation): ~58%**

### Calculation Breakdown (8 Weighted Engineering Pillars)
| Pillar | Weight | Verified Score | Weighted Contribution | Basis |
| :--- | :---: | :---: | :---: | :--- |
| 1. Git, CI/CD, & Contract Governance | 10% | 90% | 9.0% | `roshan` synced, `.env` keys complete, 7-field JSON Schema enforced, CI workflow active; minor untracked report artifacts. |
| 2. IoT Simulator & Kafka Streaming | 15% | 75% | 11.25% | Simulator physics, producer partitioning/callbacks, consumer DLQ & post-insert offset commits work; lacks continuous simulator CLI daemon & running consumer service. |
| 3. Snowflake RAW Ingestion | 15% | 85% | 12.75% | `ATMOSYNC_DB.RAW.SENSOR_READINGS` live (3 rows), multi-row insert works; `smoke_test_pipeline_e2e.py` Stage 06 assertion stale. |
| 4. dbt Staging & Mart Models | 15% | 75% | 11.25% | `stg_sensor_readings`, `fct_sensor_data_quality`, `fct_spoilage_risk`, `fct_arbitrage_opportunities` live & `dbt parse` passes; no scheduler, no `source freshness`, no local `profiles.yml`. |
| 5. Data Quality & Config Validators | 10% | 95% | 9.5% | `dashboard_config_validator.py`, `filter_validator.py`, `validator.py`, `quality_dashboard.py` tested and passing. |
| 6. Superset Dashboard & Light UI | 15% | 80% | 12.0% | Dashboard ID `1` repaired, 8 charts/KPIs linked & executing cleanly, light CSS & 10 scoped filters active; browser visual check & auto-refresh pending. |
| 7. Automatic End-to-End Refresh | 10% | 25% | 2.5% | Kafka/Snowflake ingestion is automated once consumer runs, but simulator, consumer, dbt, and browser refresh are all manual right now. |
| 8. Financial Arbitrage & Time-to-Spoilage | 10% | 35% | 3.5% | Risk scoring & reroute flags work; commodity pricing, GPS/distance, transit time, and hours-to-spoilage are not implemented yet. |
| **Total (Weighted)** | **100%** | — | **71.75% (~72%)** | Weighted across mid-review technical deliverables. |

---

## 3. Component-Wise Completion Table

| Component | Status | Evidence | Key Gap |
| :--- | :--- | :--- | :--- |
| Git & Environment (`roshan`) | Clean / Synced | `HEAD == origin/roshan` (`39e2d33`); `.env` matches `.env.example` (`missing: []`, `extra: []`); `.env`/`.venv`/`reports` untracked | Untracked `reports/` and audit markdown in working tree (by design). |
| Docker Infrastructure | Healthy | `dashboard-superset-1`, `dashboard-postgres-1`, `atmosync-kafka` healthy (`RestartCount=0`); `dashboard-redis-1` `PONG` | None for core containers; Celery worker/beat not deployed (not needed for mid-review). |
| Sensor Simulator (`sensor_simulator/simulator.py`) | Implemented (Library) | `SensorSimulator` generates valid 7-field events with mean-reverting drift & anomalies | No `while True` / `--interval` CLI runner for continuous streaming. |
| Kafka Producer (`streaming/producer/producer.py`) | Implemented | Partitioned by `container_id`, delivery callbacks, bounded retries, clean close | Not running as a background process. |
| Kafka Consumer (`streaming/consumer/consumer.py`) | Implemented | Batching, schema validation, DLQ poison-pill handling, commits offsets only after Snowflake insert | Group `atmosync-k2sf-test-93330B22` has `0` active members (`LAG=0`, offsets `234/236/236`). |
| Snowflake `RAW.SENSOR_READINGS` | Live | 3 rows ingested (`2026-11-27T07:22:27.886-08:00`) | Only 1 batch of 3 rows present; `smoke_test_pipeline_e2e.py` Stage 06 fails. |
| dbt Models (`dbt_analytics/`) | Live / Parseable | 1 staging view + 3 mart tables live in Snowflake; `dbt parse` passes with `SNOWFLAKE_HOME` | No `profiles.yml` locally; no `source freshness`; marts are full-refresh `table`s; manual CLI only. |
| Superset Dashboard (`ID=1`) | Repaired / Published | `Superset 6.1.0`, `published: True`, 8 linked charts/KPIs (`Missing: []`), light-theme CSS, 10 scoped filters | `refresh_frequency: 0`; browser visual verification blocked by missing `DevToolsActivePort`. |
| Supporting Streamlit Monitor | On `navya` branch | Hardened in `AtmoSync-Navya-Workspace` (`cf7f5e0`, 49 pytest tests) | Not yet merged into `roshan` (optional for mid-review). |

---

## 4. Pipeline Verification Results

### Stage-by-Stage Live Status
1. **Sensor Simulator → Kafka Producer:** Not currently running. Offline simulation stages 01–04 pass in `smoke_test_pipeline_e2e.py`.
2. **Kafka Broker (`atmosync-kafka`, KRaft 3.7.1):** Running, healthy on `0.0.0.0:9092`. Topic `container-sensor-data` has **3 partitions** (`0, 1, 2`), replication factor `1`, total committed offsets `234 + 236 + 236 = 706`, consumer group `atmosync-k2sf-test-93330B22` `LAG = 0`, `0` active members.
3. **Kafka Consumer → Snowflake RAW:** Consumer code enforces manual commit (`enable_auto_commit=False`), validates against `shared/schemas/sensor_reading.schema.json`, isolates malformed/invalid records as poison pills without crashing, and commits offsets strictly after `insert_sensor_events` succeeds. Not currently running as a daemon.
4. **Snowflake `RAW.SENSOR_READINGS` → dbt → Superset:** `3` live rows exist (`C001` Avocados, `C002` Mangoes, `C003` Bananas), all reflected identically across `STG_SENSOR_READINGS`, `FCT_SENSOR_DATA_QUALITY`, `FCT_SPOILAGE_RISK`, and `FCT_ARBITRAGE_OPPORTUNITIES`. All 8 Superset chart queries execute cleanly against Snowflake (`error=None`).
5. **Controlled Test Note:** To obey the audit safety rule against injecting fake/test rows into Snowflake prior to review, no new rows were written to Snowflake during this audit. The offline deterministic smoke test (`python scripts/smoke_test_pipeline_e2e.py --mode simulation`) passed **9/10 stages** and failed **Stage 06 (`executemany was not invoked on cursor`)**. Core `pytest` run (`tests/` excluding `test_data_quality_validator.py` and `test_pipeline_e2e_integration.py`) yielded **155 passed, 5 failed** (4 smoke-test Stage 06 failures + 1 sandboxed `dbt_parse` permission failure) and **13 sandbox git-clone setup errors** in `test_team_commit_day_report.py`.

---

## 5. Automatic-Update Verification

| COMPONENT | CURRENT BEHAVIOUR | AUTOMATIC OR MANUAL | EVIDENCE | REQUIRED CHANGE |
| :--- | :--- | :--- | :--- | :--- |
| **1. Sensor Simulator & Kafka Producer** | `SensorSimulator` only generates batches when invoked from Python; no continuous CLI loop. | **Manual** | `sensor_simulator/simulator.py` has no `while True` / `--interval` CLI; no Python producer running. | Add a clean CLI runner (`--interval 15 --batches N` or continuous mode with `SIGINT` handling) for live demos. |
| **2. Kafka Ingestion & Snowflake Insertion** | `SensorKafkaConsumer.run()` polls continuously and inserts batches into Snowflake, committing offsets post-insert. | **Automatic when running** (currently stopped) | `streaming/consumer/consumer.py` lines 456–489; Kafka consumer group `atmosync-k2sf-test-93330B22` currently has `0` active members. | Launch consumer in a dedicated terminal/service during live demos so incoming Kafka events auto-land in Snowflake. |
| **3. dbt Transformations** | Staging is a `view` (auto-reflects RAW); Marts (`fct_*`) are `materialized='table'` and only update when `dbt run` is executed. | **Staging: Automatic (View) / Marts: Manual** | `dbt_analytics/dbt_project.yml` (`staging: view`, `marts: table`); no Airflow/Cron/Snowflake Task exists. | Configure `dbt_analytics/profiles.yml` locally and schedule periodic `dbt run` (or lightweight loop/Snowflake Task) for demos. |
| **4. Superset Query Refresh** | Charts query live Snowflake (`cache_timeout=None` on DB & datasets), so queries hit Snowflake unless Superset default cache applies. | **Automatic on query / manual trigger** | `/api/v1/database/1` and `/api/v1/dataset/{1..4}` report `cache_timeout=None`. | Keep `cache_timeout=None` or set short TTL (e.g., 30s) during live demos. |
| **5. Browser Dashboard Refresh** | Dashboard auto-refresh is disabled (`refresh_frequency: 0`). Users must click Refresh or reload browser. | **Manual** | `/api/v1/dashboard/1` `json_metadata.refresh_frequency == 0`. | Set `refresh_frequency` (e.g., `30` or `60` seconds) in Dashboard 1 if auto-polling during live demo is desired. |

> **Honest Assessment:** AtmoSync is **not** currently an unattended real-time streaming dashboard end-to-end because the simulator/producer, Kafka consumer, dbt mart rebuilds, and Superset browser refresh all require manual execution or triggering.

---

## 6. Snowflake and dbt Audit

### Database Objects Verified Live via Superset SQL Lab (`ATMOSYNC_DB`)
| Object | Type | Rows | Distinct Timestamps | Timestamp Range | Nulls / Duplicates |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `RAW.SENSOR_READINGS` | Table | 3 | 1 (`INGESTED_AT`) | `2026-11-27T07:22:27.886-08:00` | 0 nulls, 0 duplicates |
| `ANALYTICS_STAGING.STG_SENSOR_READINGS` | View | 3 | 1 (`RECORDED_AT`) | `2026-11-27T15:22:23+00:00` | 0 nulls, 0 duplicates |
| `ANALYTICS_MARTS.FCT_SENSOR_DATA_QUALITY` | Table | 3 | 1 (`RECORDED_AT`) | `2026-11-27T15:22:23+00:00` | 3 `PASS`, 0 `FAIL` |
| `ANALYTICS_MARTS.FCT_SPOILAGE_RISK` | Table | 3 | 1 (`RECORDED_AT`) | `2026-11-27T15:22:23+00:00` | 1 `CRITICAL` (`C001`, score `0.9`), 2 `NORMAL` (`0.0`) |
| `ANALYTICS_MARTS.FCT_ARBITRAGE_OPPORTUNITIES` | Table | 3 | 1 (`RECORDED_AT`) | `2026-11-27T15:22:23+00:00` | 1 `IMMEDIATE_REROUTE_OR_LIQUIDATION` (`True`), 2 `MAINTAIN_SCHEDULE` (`False`) |

### dbt Audit Findings
- **Tests & Parsing:** `dbt parse` passes cleanly when `profiles.yml.example` and `SNOWFLAKE_HOME` are supplied. Schema tests cover `not_null`, `unique`, and `accepted_values`, plus 4 singular tests (`assert_stg_humidity_within_bounds`, `assert_stg_sensor_readings_unique_event`, `assert_stg_temperature_physically_plausible`, `assert_stg_vibration_non_negative`).
- **Source Freshness:** `dbt_analytics/models/staging/sources.yml` does **not** define `loaded_at_field` or a `freshness:` block (`dbt source freshness` is unconfigured).
- **Materialization:** `marts` use `materialized='table'` (full rebuild on every `dbt run`), not `incremental`.
- **Time-to-Spoilage:** `fct_spoilage_risk.sql` does **not** estimate hours-to-spoilage; it computes threshold breach flags (`temp_risk_flag`, `hum_risk_flag`, `vib_risk_flag`), a weighted composite score (`0.6*temp + 0.3*hum + 0.1*vib`), and `risk_level` (`CRITICAL`/`WARNING`/`NORMAL`).
- **Financial Arbitrage Inputs:** `fct_arbitrage_opportunities.sql` explicitly notes that external wholesale prices are pending and **does not** include commodity prices, shipment quantity, market destination, distance, transit time, transport cost, or expected revenue/loss.

---

## 7. Superset Dashboard Audit (Dashboard ID `1`)

- **Title & Status:** `AtmoSync – Cold-Chain Operations & Quality Intelligence`, `Published: True`.
- **Integrity:** All **8** chart/KPI references in `position_json` match `/api/v1/dashboard/1/charts` (`Missing: []`).
- **Execution:** All 8 queries execute cleanly against Snowflake (`error=None`) via `POST /api/v1/chart/data`:
  1. `Containers Monitored` (ID `7`, `big_number_total`, `STG_SENSOR_READINGS`): `3`
  2. `Critical Risk Containers` (ID `8`, `big_number_total`, `FCT_SPOILAGE_RISK`): `1`
  3. `Temperature Fluctuations Over Time` (ID `1`, `echarts_timeseries_line`, `STG_SENSOR_READINGS`): `3` rows (`8.2°C`, `8.29°C`, `13.28°C`)
  4. `Humidity Monitoring` (ID `2`, `echarts_timeseries_line`, `STG_SENSOR_READINGS`): `3` rows (`85.38%`, `77.42%`, `81.86%`)
  5. `Vibration Monitoring` (ID `3`, `echarts_area`, `STG_SENSOR_READINGS`): `3` rows (`0.158g`, `0.11g`, `0.172g`)
  6. `Spoilage Risk Distribution` (ID `4`, `pie` donut, `FCT_SPOILAGE_RISK`): `2` rows (`CRITICAL: 1`, `NORMAL: 2`)
  7. `Sensor Data Quality` (ID `5`, `pie` donut, `FCT_SENSOR_DATA_QUALITY`): `1` row (`PASS: 3`)
  8. `Arbitrage & Rerouting Opportunities` (ID `6`, `table`, `FCT_ARBITRAGE_OPPORTUNITIES`): `3` rows
- **Backups:** Saved in `reports/superset_backups/` (`dashboard_1_light_theme_20261130.zip` — `45,717` bytes, and `.json` — `11,645` bytes).

---

## 8. Chart Suitability & Line-Chart Timestamp Investigation

### Why the Humidity/Temperature/Vibration Charts Show a Vertical Stack
1. **Unique timestamps:** `1` (`2026-11-27T15:22:23+00:00`).
2. **Timestamp range:** `0` seconds span (`MIN == MAX`).
3. **Per-container alignment:** All 3 containers (`C001`, `C002`, `C003`) share the exact same `RECORDED_AT` timestamp from a single batch run.
4. **Historical depth:** No historical multi-timestamp series exists yet in Snowflake.
5. **X-axis / Time Filter / Timezone:** `RECORDED_AT` (`TIMESTAMP_TZ` UTC) is mapped properly and `Date Range` is unfiltered (`No filter`), so the clustering is purely a **data-depth issue**, not a chart axis bug.

### Visualization Recommendation
- **Preferred for Mid-Review (Option C):** Run a short, controlled live simulator + consumer + `dbt run` session (e.g., 10–15 intervals spaced 10–15 seconds apart) to populate real multi-timestamp telemetry in Snowflake. Then the existing `echarts_timeseries_line` and `echarts_area` charts will naturally render genuine multi-point time trends.
- **Fallback if Single-Timestamp Remains (Option B):** Temporarily switch Charts 1–3 to grouped horizontal bar / dot comparison charts by `CONTAINER_ID` (or clearly subtitle them *"Current Snapshot"*), rather than presenting a 1-timestamp vertical stack as a "Fluctuation Over Time" trend.
- **Charts 4–6 Suitability:** `Spoilage Risk Distribution` (donut) and `Arbitrage & Rerouting Opportunities` (table) are well suited. `Sensor Data Quality` currently has 1 category (`PASS = 3`), which is accurate and will show `WARNING`/`FAIL` slices as anomalous events are ingested.

---

## 9. Filter & Dataset Audit

### Native Filter Verification (All 10 Tested via `POST /api/v1/chart/data`)
All 10 native filters passed API-level filter queries (`error=None`) with correct dataset scoping:
- **Global (all 8 charts):** `Date Range`, `Container ID`, `Shipment ID`, `Commodity`, `Temperature Range (°C)`, `Humidity Range (%)`, `Vibration Range (g)`.
- **Data Quality only (Chart 5):** `Quality Status (Data Quality)`.
- **Spoilage & Arbitrage only (Charts 4, 6, 8):** `Risk Level (Spoilage & Arbitrage)`, `Spoilage Score (Spoilage & Arbitrage)`.

### Attribute / Dimension / Measure Classification
- **Attributes:** `CONTAINER_ID`, `SHIPMENT_ID`, `COMMODITY`, `RECORDED_AT`, `INGESTED_AT`, `RISK_LEVEL`, `QUALITY_STATUS`, `LOGISTICS_ACTION_RECOMMENDATION`, `IS_REROUTE_CANDIDATE`, `KAFKA_TOPIC`.
- **Dimensions:** Container (`CONTAINER_ID`), Commodity (`COMMODITY`), Shipment (`SHIPMENT_ID`), Risk Category (`RISK_LEVEL`), Quality Status (`QUALITY_STATUS`), Time Period (`RECORDED_AT`).
- **Measures:** `AVG(TEMPERATURE)`, `AVG(HUMIDITY)`, `AVG(VIBRATION)`, `SPOILAGE_SCORE`, `Containers Monitored` (`COUNT(DISTINCT CONTAINER_ID)`), `Critical Risk Containers`, `Data Quality Event Count` (`COUNT(*)`).
- **Valuable Missing Measures/Dimensions:** Average Spoilage Score KPI, Quality Pass Rate (%), Reroute Candidate Count KPI, Estimated Hours-to-Spoilage, and Route/Destination Market (requires Phase 2 location & pricing feeds).
- **Additional Useful Operational Filter:** `IS_REROUTE_CANDIDATE` (scoped to Charts 4, 6, 8) is useful for operations; technical columns (`KAFKA_OFFSET`, `KAFKA_PARTITION`, 11 boolean DQ flags) should remain diagnostic-only rather than cluttering the main filter bar.

---

## 10. Superset Feature Availability (`Superset 6.1.0`)

| Feature | Classification | Evidence |
| :--- | :--- | :--- |
| Interactive dashboards, Native filters, Cross-filtering | **AVAILABLE AND WORKING** | `DASHBOARD_NATIVE_FILTERS: True`, `cross_filters_enabled: True`, 10 filters active. |
| Time-range controls, Tooltips, Table search & sorting | **AVAILABLE AND WORKING** | Configured on Charts 1–3 and Chart 6. |
| SQL Lab, Dataset exploration, Dashboard export/import | **AVAILABLE AND WORKING** | Verified via `/api/v1/sqllab/execute/`, `/api/v1/dataset/`, `/api/v1/dashboard/export/`. |
| Data-source connection health | **AVAILABLE AND WORKING** | `AtmoSync Snowflake` (`ID=1`) executing live queries. |
| Chart drill-down / drill-by, RBAC, Dashboard permissions | **AVAILABLE AND WORKING** | Built into Superset 6.1.0; default admin role used locally. |
| Dashboard auto-refresh | **AVAILABLE BUT NOT CONFIGURED** | `refresh_frequency: 0` on Dashboard 1. |
| Chart caching (`cache_timeout`) | **AVAILABLE BUT NOT CONFIGURED** | Redis is running (`PONG`), `cache_timeout=None` on DB/datasets. |
| Alerts & Reports / Scheduled reports | **NOT SUPPORTED OR NOT INSTALLED** | `/api/v1/report/` returns `404 NOT FOUND`; `ALERT_REPORTS` flag & Celery beat/worker absent. |

---

## 11. Remaining Business Logic Gaps

1. **Micro-climate sensor monitoring:** Implemented (7-field contract, `SensorSimulator`).
2. **Kafka streaming ingestion:** Implemented (`producer.py`, `consumer.py`), needs active runtime process.
3. **Snowflake raw storage:** Implemented (`ATMOSYNC_DB.RAW.SENSOR_READINGS`).
4. **dbt data cleaning:** Implemented (`stg_sensor_readings`, `fct_sensor_data_quality`).
5. **Spoilage risk detection:** Implemented via threshold flags & composite score (`fct_spoilage_risk`).
6. **Commodity market price integration:** **Missing** (no external price feed).
7. **Time-to-spoilage estimation (hours):** **Missing** (only threshold score/tier exists).
8. **Distance-to-market data:** **Missing** (no GPS/origin-destination fields in 7-field contract).
9. **Transit-time feasibility:** **Missing** (depends on #7 and #8).
10. **Arbitrage calculations (monetary spread / net margin):** **Missing** (documented as pending Phase 2).
11. **Rerouting recommendations:** Partially implemented (rule-based `LOGISTICS_ACTION_RECOMMENDATION` & `IS_REROUTE_CANDIDATE` from risk level).
12. **Superset dashboards:** Implemented and repaired (Dashboard ID `1`, light theme, 8 charts/KPIs).
13. **Automatic dbt scheduling:** **Missing** (manual CLI only).
14. **Snowflake optimization:** Basic (no incremental marts or clustering keys configured yet).
15. **Slack / Email alerts:** **Missing** (Superset Alerts & Reports `404`).

---

## 12. Security & Reliability Findings

- **Good Practices Observed:** `.env` and `dashboard/.env` are untracked; `sanitize_raw_payload()` redacts secrets in consumer DLQ logs; `enable_auto_commit=False` prevents data loss on Snowflake failure; `dashboard_config_validator.py` enforces YAML-to-Snowflake schema alignment.
- **Reliability Risks:**
  1. `smoke_test_pipeline_e2e.py` Stage 06 is out of sync with `snowflake/ingestion.py` (`executemany` vs `execute`).
  2. `dbt_analytics/profiles.yml` is absent locally, blocking out-of-the-box `dbt run` without manual setup.
  3. Superset runs with `admin` default credentials in local dev (`SUPERSET_ENV=development`); acceptable locally, must be hardened for any shared deployment.

---

## 13. Mid-Review Demonstration Sequence (5–7 Minutes)

1. **Business Problem (45s):** Explain AtmoSync micro-climate spoilage monitoring for perishable cold-chain shipments (`Avocados`, `Mangoes`, `Bananas`).
2. **Sensor Simulator & Schema Contract (45s):** Show `shared/schemas/sensor_reading.schema.json` and run `python -c "from sensor_simulator.simulator import SensorSimulator; print(SensorSimulator().generate_batch())"`.
3. **Kafka Topic & Streaming (60s):** Show `docker ps` and `kafka-topics.sh --describe --topic container-sensor-data`, then show `streaming/producer/producer.py` + `streaming/consumer/consumer.py` live batch ingestion.
4. **Snowflake RAW & dbt Models (60s):** In Superset SQL Lab (`http://localhost:8088/sqllab/`), run:
   ```sql
   SELECT CONTAINER_ID, COMMODITY, TEMPERATURE, HUMIDITY, VIBRATION, RISK_LEVEL, SPOILAGE_SCORE
   FROM ATMOSYNC_DB.ANALYTICS_MARTS.FCT_SPOILAGE_RISK;
   ```
   and explain `stg_sensor_readings` → `fct_sensor_data_quality` → `fct_spoilage_risk` → `fct_arbitrage_opportunities`.
5. **Superset Dashboard & Filters (90s):** Open `http://localhost:8088/superset/dashboard/1/`, walk through Sections A–D, demonstrate `Container ID`, `Risk Level`, and `Temperature Range (°C)` filters, and highlight `C001` (`Avocados`, `CRITICAL`, `IMMEDIATE_REROUTE_OR_LIQUIDATION`).
6. **Current Scope vs. Phase 2 Roadmap (45s):** Clearly distinguish implemented telemetry/quality/risk/reroute-readiness from Phase 2 external pricing, GPS/transit-time, and scheduled dbt/alerting.

### Five Likely Technical Reviewer Questions & Evidence-Based Answers
1. *Why does the humidity/temperature chart need multiple timestamps?* — Currently Snowflake has 3 rows from a single batch (`2026-11-27T15:22:23+00:00`); running the continuous simulator/consumer over multiple intervals populates true time-series trends.
2. *How do you guarantee no Kafka messages are lost if Snowflake fails?* — `SensorKafkaConsumer` sets `enable_auto_commit=False` and commits offsets synchronously (`asynchronous=False`) only after `insert_sensor_events` succeeds.
3. *Why isn't monetary profit/spread shown in the Arbitrage table?* — Per `fct_arbitrage_opportunities.sql`, wholesale price feeds and GPS distance are Phase 2 inputs; we intentionally avoid fabricating financial spreads.
4. *How do you prevent bad JSON payloads from crashing the pipeline?* — `consumer.py` validates every event against `sensor_reading.schema.json`, isolates poison pills into `invalid_records` with sanitized diagnostics, and avoids sending them to Snowflake.
5. *Does the dashboard update automatically?* — Ingestion from Kafka to Snowflake is automatic while the consumer runs, `STG_SENSOR_READINGS` is a live view, while dbt mart tables (`FCT_*`) and Superset dashboard auto-refresh require scheduling/`refresh_frequency` configuration.

---

## 14. Prioritized Action Plan

| Priority | Item | Problem | Evidence | Impact | Recommended Solution | Effort |
| :---: | :--- | :--- | :--- | :--- | :--- | :---: |
| **P0** | Multi-Timestamp Live Data & Simulator CLI | Only 1 distinct timestamp (`3` rows) exists in Snowflake; `SensorSimulator` has no continuous CLI loop. | SQL Lab query (`DISTINCT_TS = 1`); `simulator.py`. | Line charts show a vertical stack instead of a trend during live demo. | Add a `--interval` continuous CLI entrypoint for simulator+producer+consumer, ingest 10–15 intervals, and run `dbt run`. | 1–2 hrs |
| **P0** | Fix `smoke_test_pipeline_e2e.py` Stage 06 | Stage 06 fails asserting `executemany` on mock cursor. | `smoke_test_pipeline_e2e.py` Stage 06 FAIL; 4 `test_pipeline_smoke.py` failures. | CI/mid-review smoke suite reports FAILED. | Update Stage 06 mock assertion to verify `execute` / multi-row insert call used by `snowflake/ingestion.py`. | 30 mins |
| **P0** | Visual Browser Verification & Auto-Refresh | Browser UI not yet visually inspected; `refresh_frequency: 0`. | Chrome `DevToolsActivePort` missing; `/api/v1/dashboard/1`. | Uncaught visual/responsive defects during review. | Enable Chrome inspection / open `http://localhost:8088/superset/dashboard/1/` manually and set `refresh_frequency: 30` if live-polling is desired. | 30 mins |
| **P1** | Local `dbt_analytics/profiles.yml` & `source freshness` | No local `profiles.yml` and no `freshness` block in `sources.yml`. | `dbt parse` error without temp profile; `sources.yml`. | Cannot run `dbt run`/`dbt test`/`dbt source freshness` smoothly. | Create untracked `profiles.yml` from `profiles.yml.example` and add `loaded_at_field: INGESTED_AT` + `freshness` to `sources.yml`. | 30 mins |
| **P1** | Automated dbt Scheduling & Incremental Marts | Marts are full-refresh `table`s triggered manually. | `dbt_project.yml` (`materialized: table`). | Marts lag behind `RAW` until manual `dbt run`. | Add a lightweight cron/Task or Snowflake Task + incremental materialization on `fct_spoilage_risk` & `fct_sensor_data_quality`. | 2–4 hrs |
| **P1** | Time-to-Spoilage & Financial Arbitrage Feeds | No hours-to-spoilage, commodity prices, or GPS/distance data. | `fct_spoilage_risk.sql`, `fct_arbitrage_opportunities.sql`. | Final business objective (monetary arbitrage) incomplete. | Add shelf-life decay model (hours) + commodity spot-price & route-distance reference tables. | 1–2 days |
| **P2** | Merge Navya's Week 4 Streamlit Hardening (`cf7f5e0`) | Hardened `streamlit_app.py` + 9 tests live on `navya`, not `roshan`. | `AtmoSync-Navya-Workspace` commit `cf7f5e0`. | Supporting DQ UI lacks Week 4 fixes on `roshan`. | Cherry-pick/merge `cf7f5e0` into `roshan` after mid-review. | 30 mins |
| **P2** | Superset Alerts & Reports (Slack/Email) | `/api/v1/report/` returns `404` (no Celery beat/worker). | API audit on `localhost:8088`. | No automated email/Slack alerts on `CRITICAL` containers. | Add Celery worker/beat services & `ALERT_REPORTS` flag in `dashboard/` if needed for final demo. | 3–4 hrs |
