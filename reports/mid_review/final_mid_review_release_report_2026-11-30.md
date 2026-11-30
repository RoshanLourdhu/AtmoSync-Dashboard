# AtmoSync — Final Mid-Review Release Report

**Date:** 2026-11-30  
**Project:** AtmoSync — Micro-Climate Arbitrage Analytics  
**Repository:** `https://github.com/RoshanLourdhu/AtmoSync-Dashboard.git`  
**Branches:** `roshan` → `main`

---

## 1. Project Overview
AtmoSync monitors refrigerated cold-chain containers (`Avocados`, `Mangoes`, `Bananas`) in real time using IoT telemetry, Apache Kafka, Snowflake, dbt, Apache Superset, and Streamlit, providing spoilage-risk estimation, route feasibility checks, and simulated market arbitrage recommendations.

## 2. Architecture
`Python Sensor Simulator` → `Kafka Producer` → `Kafka Topic (container-sensor-data)` → `Kafka Consumer (7-Field JSON Schema + DLQ)` → `Snowflake RAW.SENSOR_READINGS` → `dbt (ANALYTICS_STAGING & ANALYTICS_MARTS + Automated Scheduler)` → `Apache Superset (Primary BI)` + `Streamlit (Data Quality UI)` + `Critical Alert Manager`.

## 3. Implemented Modules
- `sensor_simulator/simulator.py`: Continuous 5s CLI simulator (`--interval`, `--max-cycles`, `--dry-run`, `Ctrl+C`).
- `streaming/producer/producer.py` & `streaming/consumer/consumer.py`: Partitioned Kafka producer and batch consumer with post-insert offset commits and CLI.
- `shared/schemas/sensor_reading.schema.json` & `shared/validation/sensor_validator.py`: Canonical 7-field JSON Schema validator.
- `snowflake/connection.py` & `snowflake/ingestion.py`: Atomic multi-row `INSERT ... SELECT PARSE_JSON(...) FROM VALUES ...` RAW ingestion.
- `dbt_analytics/`: `stg_sensor_readings`, `fct_sensor_data_quality`, `fct_spoilage_risk` (incremental transient merge), `mock_market_routes` (seed), `fct_route_market_options`, `fct_arbitrage_opportunities`.
- `scripts/run_dbt_scheduler.py`: Non-overlapping automated dbt runner targeting `ANALYTICS`.
- `shared/alerting/critical_alerts.py`: Deduplicated `CriticalAlertManager` (`Console`, `Slack`, `Email`).
- `dashboard/streamlit_app.py`: Supporting Streamlit Data Quality Monitor (`http://localhost:8501/`).
- Apache Superset Dashboard `ID=1`: `AtmoSync – Cold-Chain Operations & Quality Intelligence` (`http://localhost:8088/superset/dashboard/1/`).

## 4. Kafka Verification — **PASS**
- Broker `atmosync-kafka` healthy (`0.0.0.0:9092`); topic `container-sensor-data` (`3` partitions).
- Consumer group `atmosync-sensor-consumer` verified with `LAG = 0` across partitions `0` (`264`), `1` (`266`), `2` (`266`).

## 5. Snowflake Verification — **PASS**
- `ATMOSYNC_DB.RAW.SENSOR_READINGS`: `93` rows, `3` containers, `31` distinct timestamps, `0` duplicate Kafka offsets, `0` invalid/null 7-field rows.
- `ANALYTICS_STAGING.STG_SENSOR_READINGS`: `93` rows; `ANALYTICS_MARTS.FCT_SENSOR_DATA_QUALITY`: `93` rows; `FCT_SPOILAGE_RISK`: `93` rows; `FCT_ROUTE_MARKET_OPTIONS`: `12` rows; `FCT_ARBITRAGE_OPPORTUNITIES`: `3` rows.

## 6. dbt Verification — **PASS**
- `dbt seed`: `PASS=1` (`12` rows in `ANALYTICS_MARTS.mock_market_routes`).
- `dbt parse --no-partial-parse` & `dbt compile`: `exit_code=0`.
- `dbt run`: `PASS=5 WARN=0 ERROR=0`.

## 7. Superset Verification — **PASS (API/Query)** / **NOT VERIFIED (Browser Visual)**
- Dashboard ID `1`: `Published: True`, `refresh_frequency: 30`.
- `5/5` datasets verified; `12/12` charts/KPIs (`Missing: []`) and `10/10` native filters executed via `/api/v1/chart/data` with `error=None`.
- Browser visual inspection: `NOT VERIFIED` (`DevToolsActivePort` disabled on host).

## 8. Streamlit Verification — **PASS (Runtime & HTTP)** / **NOT VERIFIED (Browser Visual)**
- `dashboard/streamlit_app.py` integrated from `origin/navya` and adapted for `roshan`'s `report_generator.py`.
- `streamlit 1.67.0` installed; running on port `8501`.
- `http://localhost:8501/_stcore/health`: `200 ok`; `http://localhost:8501/`: `200 OK` (`7,863` bytes).
- Browser visual inspection: `NOT VERIFIED`.

## 9. Alerting Status — **PASS (Console/Unit)** / **NOT CONFIGURED (Slack/Email)**
- `tests/test_critical_alerting.py`: `5/5` passed.
- `ConsoleAlertNotifier`: `DELIVERED`; `SlackWebhookNotifier` / `EmailAlertNotifier`: `NOT_CONFIGURED` until `ATMOSYNC_SLACK_WEBHOOK_URL` / `ATMOSYNC_SMTP_*` env vars are supplied.

## 10. Python Test Results — **PASS (with WDAC exclusion noted)**
- `pytest` across alerting, simulator, scheduler, producer, consumer, validator, Snowflake ingestion, E2E integration, smoke tests, and `dashboard/data_quality/`: **177 passed, 0 failed, 0 skipped**.
- Excluded: `dashboard/data_quality/test_report_generator.py` (blocked by Windows WDAC on `pandas._libs.tslibs.period`).

## 11. dbt Test Results — **PASS**
- `dbt test`: **86 passed, 0 failed, 0 skipped**.

## 12. Performance Review — **PASS**
- All tables `< 10 KB` (1 micro-partition, `9–15 ms` uncached Snowflake execution). Added `+transient: true` on `marts` and incremental `MERGE` on `fct_spoilage_risk.sql`; deferred `CLUSTER BY` until `> 1 GB` scale.

## 13. README Changes
- Updated `README.md` with complete 19-section Mid-Review documentation, Mermaid architecture diagram, canonical 7-field schema, Windows PowerShell setup/run commands, both UI URLs, methodology, actual test counts, team roles, limitations, and demo index.

## 14. Git Commit History & 15. GitHub Main Publication Status
- Logical commits prepared on `roshan`, merged cleanly into `main`, and pushed to `origin/roshan` and `origin/main` (exact commit hashes reported in the final release summary).

## 16. Known Limitations
- Market prices, quantities, distances, and transit hours are simulated (`SIMULATED_REFERENCE_DATA`).
- No live GPS coordinates (canonical 7-field sensor contract preserved).
- Shelf-life decay is heuristic, not scientifically calibrated.
- Slack/Email live delivery requires external credentials.
- Chrome visual inspection of both UIs was not executed (`DevToolsActivePort` unavailable).

## 17. Mid-Review Demonstration Checklist
1. Start Docker (`docker-compose.kafka.yml` + `dashboard/docker-compose.yml`).
2. Start Terminal 1 (`python -m streaming.consumer.consumer`), Terminal 2 (`python -m sensor_simulator.simulator --interval 5.0`), Terminal 3 (`python scripts/run_dbt_scheduler.py --interval 60.0`), and Terminal 4 (`python -m streamlit run dashboard/streamlit_app.py --server.port 8501`).
3. Open Superset (`http://localhost:8088/superset/dashboard/1/`) and Streamlit (`http://localhost:8501/`).
4. Demonstrate Sections A–E, native filters, and console critical alert trigger.
