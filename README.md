# AtmoSync — Micro-Climate Arbitrage Analytics

> **Real-time cold-chain container telemetry, data quality monitoring, spoilage risk prediction, and simulated route arbitrage intelligence for perishable agricultural cargo.**

Repository: [RoshanLourdhu/AtmoSync-Dashboard](https://github.com/RoshanLourdhu/AtmoSync-Dashboard)  
Release Branch: `main` | Integration Branch: `roshan`

---

## 1. Project Overview

**AtmoSync** is an end-to-end IoT data engineering and business intelligence platform built to monitor refrigerated shipping containers transporting perishable agricultural commodities (`Avocados`, `Mangoes`, `Bananas`). It captures real-time micro-climate telemetry, validates event contracts, persists raw streams into Snowflake, transforms data with dbt into spoilage and rerouting marts, and presents operational and data-quality insights through **Apache Superset** and **Streamlit**.

---

## 2. Business Problem

Temperature excursions, elevated relative humidity, and mechanical vibration during transit accelerate produce spoilage. Without timely visibility into remaining shelf life versus remaining transit time, shipments risk arriving spoiled at distant destination markets—resulting in total cargo loss instead of timely rerouting or local liquidation.

---

## 3. Project Objectives

1. **Continuous Telemetry Monitoring:** Stream temperature (°C), relative humidity (%), and vibration (g) across monitored containers.
2. **Contract & Data Quality Enforcement:** Validate every incoming event against a strict 7-field JSON Schema and isolate malformed payloads.
3. **Spoilage Risk & Time-to-Spoilage Estimation:** Quantify cumulative thermal/humidity/vibration stress and estimate remaining shelf life in hours.
4. **Route Feasibility & Arbitrage Intelligence:** Compare estimated time-to-spoilage against candidate destination transit durations and simulated market net revenues.
5. **Dual-UI Observability:** Deliver executive cold-chain analytics in **Apache Superset** and supporting data-quality/config validation in **Streamlit**.

---

## 4. Key Features

- **Continuous IoT Simulator:** Configurable interval CLI (`--interval 5.0`), mean-reverting physics, anomaly injection, and `Ctrl+C` shutdown.
- **Kafka Streaming:** Partitioned by `container_id` on topic `container-sensor-data`, with delivery callbacks, bounded retries, and manual post-insert offset commits.
- **Schema Validation & DLQ Isolation:** Enforces Draft 2020-12 JSON Schema (`shared/schemas/sensor_reading.schema.json`) before Snowflake persistence.
- **Snowflake RAW Ingestion:** Atomic multi-row `INSERT ... SELECT PARSE_JSON(...) FROM VALUES ...` into `ATMOSYNC_DB.RAW.SENSOR_READINGS`.
- **dbt Analytics (`ANALYTICS_STAGING`, `ANALYTICS_MARTS`):** Staging deduplication, 11-flag data quality profiling, incremental spoilage-risk modeling, route feasibility matrix, and rerouting recommendations.
- **Automated dbt Scheduler:** Non-overlapping Python scheduler (`scripts/run_dbt_scheduler.py`) targeting `ANALYTICS`.
- **Critical Container Alerting:** Deduplicated alert manager (`shared/alerting/critical_alerts.py`) supporting Console, Slack webhook, and SMTP email interfaces.
- **Apache Superset Dashboard (`ID=1`):** Light-theme UI with 5 datasets, 12 charts/KPIs, 10 scoped native filters, and 30-second auto-refresh.
- **Streamlit Data Quality Monitor:** Supporting UI (`dashboard/streamlit_app.py`) for YAML config validation and JSON quality report inspection.

---

## 5. System Architecture

```mermaid
flowchart LR
    SIM["Python Sensor Simulator<br/>(sensor_simulator/simulator.py)"] --> PROD["Kafka Producer<br/>(streaming/producer/producer.py)"]
    PROD --> KAFKA["Apache Kafka<br/>(container-sensor-data, 3 partitions)"]
    KAFKA --> CONS["Kafka Consumer<br/>(streaming/consumer/consumer.py)"]
    CONS -->|7-Field JSON Schema| SFRAW["Snowflake RAW<br/>(ATMOSYNC_DB.RAW.SENSOR_READINGS)"]
    SFRAW --> DBT["dbt Analytics + Scheduler<br/>(scripts/run_dbt_scheduler.py)"]
    DBT --> STG["ANALYTICS_STAGING<br/>(STG_SENSOR_READINGS view)"]
    DBT --> MARTS["ANALYTICS_MARTS<br/>(DQ, Spoilage, Routes, Arbitrage)"]
    STG --> SUP["Apache Superset<br/>http://localhost:8088/superset/dashboard/1/"]
    MARTS --> SUP
    MARTS --> ALERT["Critical Alert Manager<br/>(shared/alerting/critical_alerts.py)"]
    CFG["YAML & JSON Quality Reports"] --> ST["Streamlit Data Quality UI<br/>http://localhost:8501/"]
```

---

## 6. Technology Stack

- **Language & Runtime:** Python `3.11.9`
- **Streaming:** Apache Kafka `3.7.1` (Docker KRaft), `confluent-kafka`
- **Data Warehouse:** Snowflake (`ATMOSYNC_DB`), `snowflake-connector-python`
- **Transformations & Testing:** `dbt-core` `1.13.0-b1`, `dbt-snowflake` `1.12.5`
- **BI & Monitoring UIs:** Apache Superset `6.1.0` (PostgreSQL `13`, Redis `6`), Streamlit `1.67.0`
- **Testing & Quality:** `pytest`, `jsonschema`, `PyYAML`, GitHub Actions CI

---

## 7. Repository Structure

```text
Project-1-AtmoSync/
├── .github/workflows/pipeline_ci.yml      # Offline CI validation workflow
├── .env.example                           # Root Kafka & Snowflake env template
├── docker-compose.kafka.yml               # Local KRaft Kafka broker & topic init
├── requirements.txt                       # Core Python dependencies
├── sensor_simulator/
│   └── simulator.py                       # Continuous IoT simulator & CLI
├── streaming/
│   ├── producer/producer.py               # Validated Kafka producer
│   └── consumer/consumer.py               # Batch Kafka -> Snowflake consumer & CLI
├── shared/
│   ├── schemas/sensor_reading.schema.json # Canonical 7-field JSON Schema
│   ├── validation/sensor_validator.py     # Schema validation helpers
│   └── alerting/critical_alerts.py        # Deduplicated critical alerting module
├── snowflake/
│   ├── connection.py                      # Snowflake connection factory
│   ├── ingestion.py                       # Atomic batch RAW ingestion
│   └── sql/001_create_raw_sensor_readings.sql
├── dbt_analytics/
│   ├── dbt_project.yml                    # dbt configuration (STAGING view, transient MARTS)
│   ├── profiles.yml.example               # Env-driven Snowflake profile (DBT_TARGET_SCHEMA=ANALYTICS)
│   ├── seeds/mock_market_routes.csv       # Simulated market & route reference data
│   ├── models/staging/stg_sensor_readings.sql
│   ├── models/marts/
│   │   ├── fct_sensor_data_quality.sql
│   │   ├── fct_spoilage_risk.sql
│   │   ├── fct_route_market_options.sql
│   │   └── fct_arbitrage_opportunities.sql
│   └── tests/                             # Singular dbt data & business-rule tests
├── dashboard/
│   ├── docker-compose.yml                 # Superset, PostgreSQL, Redis stack
│   ├── config/superset_config.py          # Superset configuration & feature flags
│   ├── dashboards/datasets_and_charts.yaml
│   ├── streamlit_app.py                   # Supporting Streamlit Data Quality UI
│   └── data_quality/                      # Validators, report generator, and tests
├── scripts/
│   ├── run_dbt_scheduler.py               # Automated non-overlapping dbt runner
│   ├── smoke_test_pipeline_e2e.py         # 10-stage E2E pipeline smoke harness
│   ├── mid_review_readiness.py            # Acceptance audit script
│   └── benchmark_kafka_pipeline.py        # Kafka throughput benchmark
├── docs/                                  # Architecture, data contract, KPI & audit docs
├── reports/                               # Mid-review reports, demo guide, perf audit
└── tests/                                 # Unit & integration test suites
```

---

## 8. Canonical Sensor Event Schema

All Kafka messages on `container-sensor-data` strictly conform to `shared/schemas/sensor_reading.schema.json` (7 mandatory fields; no GPS fields):

| Field | Type | Description |
| :--- | :--- | :--- |
| `container_id` | `string` | Unique container identifier (e.g., `C001`) |
| `shipment_id` | `string` | Associated shipment identifier (e.g., `SHIP-1001`) |
| `commodity` | `string` | Perishable cargo (`Avocados`, `Mangoes`, `Bananas`) |
| `temperature` | `number` | Internal temperature (°C) |
| `humidity` | `number` | Relative humidity (%) |
| `vibration` | `number` | Mechanical vibration magnitude (g) |
| `timestamp` | `string` | RFC 3339 UTC timestamp (e.g., `2026-11-30T10:37:46Z`) |

---

## 9. Setup Requirements & Installation (Windows PowerShell)

- **Prerequisites:** Python `3.11` (`3.11.9` validated), Docker Desktop, Snowflake account (`ATMOSYNC_DB`).

```powershell
Set-Location "D:\Infotach Internship\Project-1-AtmoSync"
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

---

## 10. Environment Configuration

1. Copy `.env.example` to `.env` and populate your Snowflake credentials (`SNOWFLAKE_ACCOUNT`, `SNOWFLAKE_USER`, `SNOWFLAKE_PASSWORD`, `SNOWFLAKE_WAREHOUSE`, `SNOWFLAKE_DATABASE=ATMOSYNC_DB`, `SNOWFLAKE_SCHEMA=RAW`, `SNOWFLAKE_ROLE`) and Kafka settings (`KAFKA_BOOTSTRAP_SERVERS=localhost:9092`, `KAFKA_TOPIC_SENSOR_DATA=container-sensor-data`).
2. Copy `dashboard/.env.example` to `dashboard/.env` and set `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `SUPERSET_SECRET_KEY`, and `SUPERSET_ADMIN_PASSWORD`.
3. Copy `dbt_analytics/profiles.yml.example` to `dbt_analytics/profiles.yml` (uses `DBT_TARGET_SCHEMA`, defaulting to `ANALYTICS`).

> `.env`, `dashboard/.env`, `.venv/`, `dbt_analytics/profiles.yml`, and `dbt_analytics/.user.yml` are gitignored. Never commit credentials.

---

## 11. Start the Project (Live Pipeline)

```powershell
# 1. Start Docker services (Kafka + Superset)
docker compose -f docker-compose.kafka.yml up -d
docker compose -f dashboard\docker-compose.yml up -d

# 2. Terminal 1 — Kafka-to-Snowflake Consumer
.\.venv\Scripts\python.exe -m streaming.consumer.consumer

# 3. Terminal 2 — Continuous IoT Sensor Simulator (5s interval)
.\.venv\Scripts\python.exe -m sensor_simulator.simulator --interval 5.0

# 4. Terminal 3 — Automated dbt Scheduler (60s interval, ANALYTICS schema)
.\.venv\Scripts\python.exe scripts\run_dbt_scheduler.py --interval 60.0

# 5. Terminal 4 (Optional) — Streamlit Data Quality Monitor
.\.venv\Scripts\python.exe -m streamlit run dashboard/streamlit_app.py --server.port 8501
```

Stop processes gracefully with `Ctrl+C` in each terminal.

---

## 12. Run dbt Manually

```powershell
Set-Location "D:\Infotach Internship\Project-1-AtmoSync\dbt_analytics"
..\.venv\Scripts\dbt.exe debug --profiles-dir .
..\.venv\Scripts\dbt.exe seed --profiles-dir .
..\.venv\Scripts\dbt.exe parse --profiles-dir . --no-partial-parse
..\.venv\Scripts\dbt.exe compile --profiles-dir .
..\.venv\Scripts\dbt.exe run --profiles-dir .
..\.venv\Scripts\dbt.exe test --profiles-dir .
```

---

## 13. Dual User Interfaces

- **Primary Business Analytics Dashboard — Apache Superset:** <http://localhost:8088/superset/dashboard/1/>
  Light-theme operational dashboard (`Dashboard ID=1`, `Published: True`, `30s` auto-refresh) with **5 datasets**, **12 charts/KPIs** across 5 sections (`A`–`E`), and **10 scoped native filters** (`Date Range`, `Container ID`, `Shipment ID`, `Commodity`, `Temperature Range`, `Humidity Range`, `Vibration Range`, `Quality Status`, `Risk Level`, `Spoilage Score`).
- **Supporting Data Quality UI — Streamlit:** <http://localhost:8501/>
  Lightweight monitor (`dashboard/streamlit_app.py`) for Superset YAML configuration validation and JSON data-quality report inspection with graceful fallback for missing/empty/malformed reports.

---

## 14. Spoilage, Route Feasibility & Simulated Arbitrage Methodology

- **Spoilage Risk (`fct_spoilage_risk`):** Evaluates a rolling 6-reading window per `container_id` against commodity thermal thresholds (`Avocados: 8.0°C`, `Mangoes: 10.5°C`, `Bananas: 15.0°C`), humidity (`> 85%`), and vibration (`> 0.28g`), computing `spoilage_score`, `risk_level`, and heuristic `estimated_time_to_spoilage_hours` (from simulated baselines `72h`/`96h`/`120h`).
- **Route Feasibility (`fct_route_market_options`):** Joins latest container status with `mock_market_routes` (`SIMULATED_REFERENCE_DATA`) and enforces a `4.0`-hour safety margin (`estimated_time_to_spoilage_hours > transit_hours + 4.0`). Infeasible routes cannot be recommended.
- **Financial Estimation (`fct_arbitrage_opportunities`):** Computes simulated `expected_gross_revenue`, `estimated_transport_cost`, `estimated_net_revenue`, and `estimated_net_benefit` vs. baseline recoverable net revenue.

---

## 15. Alerting

`shared/alerting/critical_alerts.py` implements `CriticalAlertManager` with `(container_id, timestamp)` duplicate suppression and `ConsoleAlertNotifier` (verified in unit tests and console mode), plus `SlackWebhookNotifier` (`ATMOSYNC_SLACK_WEBHOOK_URL`) and `EmailAlertNotifier` (`ATMOSYNC_SMTP_*`) which safely report `NOT_CONFIGURED` when credentials are absent.

---

## 16. Testing & Validation Results

- **Python Regression Suite (`pytest`):** **177 passed, 0 failed** (`tests/test_critical_alerting.py`, `test_continuous_simulation.py`, `test_dbt_scheduler.py`, `test_kafka_producer.py`, `test_kafka_consumer.py`, `test_sensor_validator.py`, `test_snowflake_ingestion.py`, `test_snowflake_batch_ingestion.py`, `test_pipeline_e2e_integration.py`, `tests/integration/test_pipeline_smoke.py`, `dashboard/data_quality/` excluding `test_report_generator.py` due to Windows WDAC blocking `pandas._libs.tslibs.period`).
- **dbt Suite:** `dbt seed` (`PASS=1`), `dbt parse`/`compile` (`exit 0`), `dbt run` (`PASS=5`), `dbt test` (**86 passed, 0 failed**).
- **Superset API:** `12/12` charts and `10/10` filters verified via `/api/v1/chart/data` (`error=None`).
- **Streamlit HTTP:** `http://localhost:8501/_stcore/health` (`200 ok`) and `http://localhost:8501/` (`200 OK`).

---

## 17. Team Responsibilities

- **Roshan:** Project lead, architecture integration, Kafka consumer, JSON Schema validation, Snowflake RAW ingestion, automated dbt scheduler, alerting, and main release.
- **Sam Roshan:** Continuous IoT sensor simulator physics and Kafka producer implementation.
- **Nisha:** dbt staging/mart data engineering, spoilage risk modeling, and data-quality SQL tests.
- **Navya:** Apache Superset dashboard specs, data-quality validation suite, and supporting Streamlit UI.

---

## 18. Known Limitations & Future Enhancements

- **Limitations:** Market prices, shipment quantities, distances, and transit times are simulated (`SIMULATED_REFERENCE_DATA`); no live GPS feeds; shelf-life decay is heuristic rather than scientifically calibrated; Slack/Email delivery requires external credentials; performance benchmarks reflect the current small dataset (`93` rows, `< 10 KB`).
- **Future Enhancements:** Live wholesale commodity price APIs, GPS/telematics route tracking, calibrated biological decay models, Superset Celery Alerts & Reports, and Snowflake `CLUSTER BY` once `RAW.SENSOR_READINGS` exceeds `1 GB`.

---

## 19. Mid-Review Demonstration & Documentation Index

- **Mid-Review Report:** [reports/mid_review/atmosync_mid_review_report_2026-11-30.md](reports/mid_review/atmosync_mid_review_report_2026-11-30.md)
- **Windows Setup & 5–7 Min Demo Script:** [reports/mid_review/windows_setup_and_demo_guide.md](reports/mid_review/windows_setup_and_demo_guide.md)
- **Snowflake Performance Audit:** [reports/snowflake_performance_optimization_2026-11-30.md](reports/snowflake_performance_optimization_2026-11-30.md)
- **Sensor Data Contract:** [docs/data_contract.md](docs/data_contract.md)
