# AtmoSync — Micro-Climate Arbitrage Analytics

> **Real-time cold-chain container telemetry, data quality monitoring, heuristic spoilage risk estimation, 3D shipment simulation, and simulated market rerouting intelligence for perishable agricultural cargo.**

Repository: [RoshanLourdhu/AtmoSync-Dashboard](https://github.com/RoshanLourdhu/AtmoSync-Dashboard)  
Branch: `main`  
Live Public Dashboard: [https://atmosync-dashboard-1.onrender.com](https://atmosync-dashboard-1.onrender.com)  
Public FastAPI Backend: [https://atmosync-dashboard.onrender.com/api/health](https://atmosync-dashboard.onrender.com/api/health)

![AtmoSync Overview Dashboard](docs/images/overview-dashboard.png)
*AtmoSync Overview Command Centre displaying live Snowflake telemetry KPIs, monitored container fleet (`C001` Avocados, `C002` Mangoes, `C003` Bananas), active warning/critical alerts, and an explicit simulated-reference-data notice.*

---

## 1. Project Overview

**AtmoSync** is an end-to-end IoT data engineering and operational analytics platform built to monitor refrigerated shipping containers transporting perishable agricultural commodities (`Avocados`, `Mangoes`, `Bananas`). It captures simulated micro-climate telemetry via **Apache Kafka**, enforces a strict 7-field JSON Schema contract, persists raw streams into **Snowflake**, transforms data with **dbt** into spoilage and market-rerouting marts, serves a **FastAPI** + **React / Vite 8-page Command Centre** (with 3D `reefer-semi.glb` tracking and MapLibre/OSRM road routing), and integrates **Apache Superset** (`Dashboard ID=1`) for historical BI slicing.

---

## 2. Business Problem & Objectives

### Business Problem
Temperature excursions, elevated relative humidity, and mechanical road vibration accelerate produce spoilage during transit. Without timely visibility into remaining shelf life versus remaining transit duration, shipments risk arriving spoiled at distant destination markets—resulting in total cargo loss instead of timely rerouting or local liquidation.

### Project Objectives
1. **Continuous Telemetry Streaming:** Publish and consume temperature (°C), relative humidity (%), and vibration (g) across monitored containers via Kafka (`container-sensor-data`, 3 partitions).
2. **Contract & Data Quality Enforcement:** Validate every incoming event against a Draft 2020-12 7-field JSON Schema and profile 11 data quality flags in dbt.
3. **Spoilage Risk & Time-to-Spoilage Estimation:** Quantify sustained rolling-window thermal/humidity/vibration stress and estimate heuristic remaining shelf life in hours.
4. **Route Feasibility & Arbitrage Intelligence:** Compare estimated time-to-spoilage against candidate destination transit durations (enforcing a strict `4.0`-hour safety margin) and simulated market net revenues.
5. **Multi-Interface Observability:** Deliver an 8-page **React + Vite Command Centre** (with 3D shipment simulation) backed by **FastAPI**, alongside executive BI analytics in **Apache Superset**.

---

## 3. Key Features

- **Continuous IoT Simulator:** Mean-reverting physics simulator (`sensor_simulator/simulator.py`) streaming 3-container batches every 5 seconds with controlled excursion episodes.
- **Reliable Kafka Streaming:** Partitioned by `container_id` on `container-sensor-data`, with delivery callbacks, bounded retries, and manual post-Snowflake-insert offset commits.
- **7-Field Schema Enforcement:** Draft 2020-12 JSON Schema (`shared/schemas/sensor_reading.schema.json`) validates all events before Snowflake persistence.
- **Snowflake RAW & dbt Marts (`ATMOSYNC_DB`):** Atomic multi-row `PARSE_JSON` batch ingestion into `RAW.SENSOR_READINGS`, plus automated 60-second dbt runs across `ANALYTICS_STAGING` and `ANALYTICS_MARTS` with 86 automated tests.
- **FastAPI Backend (`:8000`):** 14 read-only REST endpoints with thread-local Snowflake connection reuse (`0.626s–0.888s` warm `/api/overview`), OSRM road-geometry caching, and real-time pipeline health telemetry.
- **8-Page React + Vite Command Centre (`:5173`):** Overview, 3D Shipment Tracking (`reefer-semi.glb` + MapLibre), Sensor Monitoring, Spoilage Intelligence, Route Intelligence, Data Quality, System Operations, and Superset Analytics.
- **Apache Superset Dashboard (`ID=1`, `:8088`):** Light-theme BI dashboard with 5 Snowflake datasets, 12 charts/KPIs, 10 scoped native filters, and 30-second auto-refresh.

---

## Dashboard Screenshots

### 3D Shipment Tracking & OSRM Road Routing
![3D Shipment Tracking](docs/images/shipment-tracking-3d.png)
*MapLibre Dark Matter map rendering OSRM (OpenStreetMap) road polylines, alternative destination routes, toll markers, turn-by-turn navigation, and the supplied `reefer-semi.glb` 3D refrigerated semi-truck (`SIMULATED JOURNEY — NO LIVE GPS`).*

### Sensor Monitoring
![Sensor Monitoring](docs/images/sensor-monitoring.png)
*Live multi-metric time-series monitoring (`Temperature °C`, `Humidity %`, `Vibration g`) per container with metric filtering and latest reading KPIs.*

### Spoilage Intelligence
![Spoilage Intelligence](docs/images/spoilage-intelligence.png)
*Rolling 6-reading thermal/humidity exposure factors, composite heuristic spoilage score, estimated remaining shelf life (%), and chronological risk history.*

### Route Intelligence & Market Comparison
![Route Intelligence](docs/images/route-intelligence.png)
*Side-by-side comparison of candidate destination markets (`Bengaluru`, `Chennai`, `Hyderabad`, `Mumbai`) using `SIMULATED_REFERENCE_DATA`, highlighting safety-margin feasibility and simulated net benefit with one-click deep linking to 3D Tracking.*

### Data Quality & Schema Validation
![Data Quality](docs/images/data-quality.png)
*7-field JSON Schema validation status, Superset YAML configuration validation, 11-flag dbt quality profiling, hourly pass/issue trend chart, and JSON quality report export.*

### System Operations & Pipeline Health
![System Operations](docs/images/system-operations.png)
*Real-time health and freshness monitor across Docker Engine, Kafka Broker/Topic, Simulator, Consumer, Snowflake (`ATMOSYNC_DB`), dbt Scheduler, FastAPI, Superset, and React Frontend.*

### Superset Analytics Integration
![Superset Analytics](docs/images/superset-analytics.png)
*Superset health check and direct launch integration to Dashboard ID `1` (`http://localhost:8088/superset/dashboard/1/`).*

---

## 5. System Architecture

```mermaid
flowchart LR
    SIM["Python Sensor Simulator<br/>(sensor_simulator/simulator.py)"] --> PROD["Kafka Producer<br/>(streaming/producer/producer.py)"]
    PROD --> KAFKA["Apache Kafka 3.7<br/>(container-sensor-data, 3 partitions)"]
    KAFKA --> CONS["Kafka Consumer<br/>(streaming/consumer/consumer.py)"]
    CONS -->|7-Field JSON Schema| SFRAW["Snowflake RAW<br/>(ATMOSYNC_DB.RAW.SENSOR_READINGS)"]
    SFRAW --> DBT["dbt Analytics + Scheduler<br/>(scripts/run_dbt_scheduler.py)"]
    DBT --> STG["ANALYTICS_STAGING<br/>(STG_SENSOR_READINGS view)"]
    DBT --> MARTS["ANALYTICS_MARTS<br/>(DQ, Spoilage, Routes, Arbitrage)"]
    MARTS --> API["FastAPI Backend<br/>(backend/app/main.py, :8000)"]
    API --> REACT["React + Vite Command Centre<br/>(8 Pages + 3D GLB/MapLibre, :5173)"]
    STG --> SUP["Apache Superset<br/>http://localhost:8088/superset/dashboard/1/"]
    MARTS --> SUP
    MARTS --> ALERT["Critical Alert Manager<br/>(shared/alerting/critical_alerts.py)"]
```

---

## 6. Technology Stack

- **Language & Runtime:** Python `3.11` (Linux Docker `3.11.18`), Node.js `22` (Linux Docker)
- **Streaming:** Apache Kafka `3.7.1` (Docker KRaft), `confluent-kafka`
- **Data Warehouse:** Snowflake (`ATMOSYNC_DB`), `snowflake-connector-python`
- **Transformations & Testing:** `dbt-core` `1.13.0-b1`, `dbt-snowflake` `1.12.6`
- **Backend & Frontend:** FastAPI, Uvicorn, Pydantic, React, TypeScript, Vite `5.4`, Three.js / React Three Fiber (`reefer-semi.glb`, CC BY 4.0), MapLibre GL JS, OSRM (OpenStreetMap road geometry), Recharts, Tailwind CSS
- **BI & Monitoring UIs:** Apache Superset `6.1.0` (PostgreSQL `13`, Redis `6`), integrated React Data Quality UI, and legacy Streamlit monitor (`dashboard/streamlit_app.py`)
- **Testing & Quality:** `pytest`, `node tests/navigation.test.mjs`, `tsc`, `vite build`, `dbt test`, `jsonschema`, `PyYAML`, GitHub Actions CI

---

## 7. Data Pipeline & Analytics Explanation

1. **Canonical 7-Field Event Schema (`shared/schemas/sensor_reading.schema.json`):** Every Kafka message contains strictly 7 mandatory fields (`container_id`, `shipment_id`, `commodity`, `temperature`, `humidity`, `vibration`, `timestamp`) with no GPS fields.
2. **Spoilage Risk (`fct_spoilage_risk`):** Evaluates a rolling 6-reading window per `container_id` against commodity thermal thresholds (`Avocados: 8.0°C / 72h`, `Mangoes: 10.5°C / 96h`, `Bananas: 15.0°C / 120h`), humidity (`> 85%`), and vibration (`> 0.28g`), computing a composite score (`0.6*Temp + 0.3*Humidity + 0.1*Vibration`) and heuristic `estimated_time_to_spoilage_hours`.
3. **Route Feasibility & Arbitrage (`fct_route_market_options`, `fct_arbitrage_opportunities`):** Joins latest container status with `mock_market_routes.csv` (`SIMULATED_REFERENCE_DATA`) and enforces a mandatory `4.0`-hour safety margin (`estimated_time_to_spoilage_hours > transit_hours + 4.0`). Infeasible routes can never be recommended.
4. **3D & Map Visualization (`Tracking3DPage.tsx`):** Fetches OSRM OpenStreetMap road geometry via `backend/app/services/routing_provider.py` (with local JSON cache fallback) and animates the supplied `reefer-semi.glb` vehicle along the simulated journey.

---

## 8. Project Directory Structure

```text
Project-1-AtmoSync/
├── .github/workflows/pipeline_ci.yml      # Offline CI validation workflow
├── .env.example                           # Root Kafka, Snowflake & runtime env template
├── Dockerfile.python                      # Shared Linux Python 3.11 runtime image
├── docker-compose.kafka.yml               # Local KRaft Kafka broker & topic init
├── docker-compose.linux.yml               # Linux containers for pipeline, FastAPI, dbt & Vite
├── backend/                               # FastAPI REST API, Snowflake repo, OSRM routing
├── frontend/                              # React + Vite 8-page Command Centre & 3D GLB
├── sensor_simulator/                      # Continuous IoT simulator & CLI
├── streaming/                             # Validated Kafka producer & Snowflake consumer
├── shared/                                # Canonical 7-field JSON Schema, validators & alerting
├── snowflake/                             # Connection factory, batch ingestion & DDL SQL
├── dbt_analytics/                         # Staging view, 4 analytical marts, seeds & 86 tests
├── dashboard/                             # Superset compose/config, YAML specs & Streamlit UI
├── scripts/                               # Linux Docker & Windows launchers, dbt scheduler, smoke tests
├── docs/                                  # Architecture, data contract, audit docs & images/
├── reports/                               # Mid-review & Phase 6-9 final verification reports
└── tests/                                 # Python unit & integration test suites
```

---

## 9. Prerequisites

- **Docker Desktop** (Linux containers enabled via WSL2)
- **Snowflake Account** (`ATMOSYNC_DB` with `RAW`, `ANALYTICS_STAGING`, `ANALYTICS_MARTS` schemas)
- **Windows PowerShell 5.1+** (for one-click launcher scripts)

---

## 10. Environment Configuration

1. Copy `.env.example` to `.env` and populate your Snowflake credentials (`SNOWFLAKE_ACCOUNT`, `SNOWFLAKE_USER`, `SNOWFLAKE_PASSWORD`, `SNOWFLAKE_WAREHOUSE`, `SNOWFLAKE_DATABASE=ATMOSYNC_DB`, `SNOWFLAKE_SCHEMA=RAW`, `SNOWFLAKE_ROLE`) and Kafka settings (`KAFKA_BOOTSTRAP_SERVERS=localhost:9092`, `KAFKA_TOPIC_SENSOR_DATA=container-sensor-data`).
2. Copy `dashboard/.env.example` to `dashboard/.env` and set `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `SUPERSET_SECRET_KEY`, and `SUPERSET_ADMIN_PASSWORD`.
3. Copy `dbt_analytics/profiles.yml.example` to `dbt_analytics/profiles.yml` (reads Snowflake credentials and `DBT_TARGET_SCHEMA` from environment variables).

> `.env`, `dashboard/.env`, `.venv/`, `dbt_analytics/profiles.yml`, and `dbt_analytics/.user.yml` are gitignored. Never commit credentials.

---

## 11. Installation & Startup Instructions (Linux Docker Runtime)

On Windows hosts where Smart App Control blocks unsigned native binaries (`dbt.exe`, `sf_core_python`, `cimpl`, `rollup`), run the entire stack inside the verified Linux Docker runtime:

```powershell
Set-Location "D:\Infotach Internship\Project-1-AtmoSync"
.\scripts\start_atmosync_linux.ps1
```

This starts Kafka (`atmosync-kafka`), Superset (`dashboard-superset-1`), and the 5 Linux application containers (`atmosync-simulator`, `atmosync-consumer`, `atmosync-dbt-scheduler`, `atmosync-fastapi`, `atmosync-frontend`):

- **React Command Centre:** <http://127.0.0.1:5173/>
- **FastAPI OpenAPI Docs:** <http://127.0.0.1:8000/docs>
- **Apache Superset Dashboard (`ID=1`):** <http://localhost:8088/superset/dashboard/1/> *(login required on first visit)*

To stop the application containers while preserving Kafka, Superset, and all volumes:

```powershell
.\scripts\stop_atmosync_linux.ps1
```

---

## 12. Testing Instructions (Linux Docker Runtime)

Run all verified regression suites directly inside the running Linux containers:

```powershell
# Python pytest suite (99 passed, 0 failed)
docker exec atmosync-fastapi pytest tests/test_routing_provider.py tests/test_backend_api.py tests/test_kafka_producer.py tests/test_kafka_consumer.py tests/test_snowflake_ingestion.py tests/test_snowflake_batch_ingestion.py -v

# Frontend navigation test, TypeScript check, and Vite production build
docker exec atmosync-frontend sh -c "node tests/navigation.test.mjs && npx tsc --noEmit && npm run build"

# dbt parse, compile, run (5 models), and test (86 tests)
docker exec atmosync-dbt-scheduler sh -c "cd /app/dbt_analytics && dbt parse --profiles-dir . && dbt compile --profiles-dir . && dbt run --profiles-dir . && dbt test --profiles-dir ."
```

---

## 13. Known Limitations

- **Simulated Data & Reference Economics:** Sensor telemetry is generated by `sensor_simulator`; market prices, shipment weights, distances, traffic delays, fuel/toll estimates, and 3D route journeys are simulated (`SIMULATED_REFERENCE_DATA` / OSRM demo road geometry) with **no live GPS tracking** and **no external live commodity price feeds**.
- **Heuristic Spoilage Model:** Spoilage decay and Estimated Time-to-Spoilage are heuristic simulation formulas, not scientifically calibrated biological decay models.
- **Non-Production Scope:** Built as an internship demonstration platform rather than a production-hardened deployment.
- **Windows Host Binary Restrictions:** Windows Smart App Control blocks 4 unsigned Windows host native binaries; the Linux Docker runtime (`.\scripts\start_atmosync_linux.ps1`) is the supported execution path on Windows.

---

## 14. Future Enhancements

- Integrate real IoT gateway hardware (MQTT/HTTPS) and live GPS/telematics feeds.
- Connect live wholesale agricultural commodity price APIs.
- Calibrate biological spoilage models using domain-specific food science data.
- Deploy a self-hosted OSRM routing instance and automated Superset Celery alert reports.
- Add Snowflake clustering keys (`CLUSTER BY`) once `RAW.SENSOR_READINGS` scales past `1 GB`.

---

## 15. Contributors & Team Information

- **Roshan:** Project lead, architecture integration, Kafka consumer, JSON Schema validation, Snowflake RAW ingestion, automated dbt scheduler, alerting, FastAPI + React 3D Command Centre, Linux Docker runtime, performance optimization, and final release.
- **Sam Roshan:** Continuous IoT sensor simulator physics and Kafka producer implementation.
- **Nisha:** dbt staging/mart data engineering, spoilage risk modeling, and data-quality SQL tests.
- **Navya:** Apache Superset dashboard specs, data-quality validation suite, and supporting Streamlit UI.

---

## 16. Documentation & Final-Review Index

- **Final Presentation:** [reports/final_review/AtmoSync_Final_Presentation.pptx](reports/final_review/AtmoSync_Final_Presentation.pptx)
- **Live Demo Script:** [reports/final_review/AtmoSync_Demo_Script.md](reports/final_review/AtmoSync_Demo_Script.md)
- **Viva Q&A Guide:** [reports/final_review/AtmoSync_Viva_Questions.md](reports/final_review/AtmoSync_Viva_Questions.md)
- **Final Handover Checklist:** [reports/final_review/AtmoSync_Final_Handover_Checklist.md](reports/final_review/AtmoSync_Final_Handover_Checklist.md)
- **Sensor Data Contract:** [docs/data_contract.md](docs/data_contract.md)
- **Mid-Review Report:** [reports/mid_review/atmosync_mid_review_report_2026-11-30.md](reports/mid_review/atmosync_mid_review_report_2026-11-30.md)
