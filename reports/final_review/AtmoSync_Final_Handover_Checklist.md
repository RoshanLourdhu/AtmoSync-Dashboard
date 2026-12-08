# AtmoSync — Final Handover & Demonstration Checklist

**Project:** AtmoSync — Micro-Climate Arbitrage Analytics  
**Repository:** `D:\Infotach Internship\Project-1-AtmoSync` (`main` branch)  
**GitHub:** `https://github.com/RoshanLourdhu/AtmoSync-Dashboard.git`

---

## 1. Required Services (Linux Docker Stack)

| Service / Container | Purpose | Port |
|---|---|---|
| `atmosync-kafka` | Apache Kafka `3.7.1` KRaft broker (`container-sensor-data`, 3 partitions) | `9092` |
| `atmosync-simulator` | Continuous Python IoT sensor simulator (`5s` interval) | — |
| `atmosync-consumer` | Schema-validated Kafka → Snowflake RAW consumer | — |
| `atmosync-dbt-scheduler` | Automated dbt runner (`60s` interval) | — |
| `atmosync-fastapi` | FastAPI REST backend (`14` read-only endpoints) | `8000` |
| `atmosync-frontend` | React + Vite Command Centre (`8` pages, 3D GLB, MapLibre) | `5173` |
| `dashboard-superset-1` | Apache Superset `6.1.0` BI platform | `8088` |
| `dashboard-postgres-1` | Superset metadata database | `5432` (internal) |
| `dashboard-redis-1` | Superset cache / state backend | `6379` (internal) |

---

## 2. Startup & Shutdown Commands

```powershell
# Start full AtmoSync Linux Docker stack (Kafka + Superset + Python pipeline + FastAPI + React)
cd "D:\Infotach Internship\Project-1-AtmoSync"
.\scripts\start_atmosync_linux.ps1

# Stop AtmoSync application containers (preserves Kafka, Superset, and all volumes)
.\scripts\stop_atmosync_linux.ps1

# Stop application containers + Kafka + Superset (preserves all volumes)
.\scripts\stop_atmosync_linux.ps1 -IncludeInfrastructure
```

---

## 3. Application & BI URLs

- **React Command Centre (Overview):** `http://127.0.0.1:5173/`
- **3D Shipment Tracking:** `http://127.0.0.1:5173/tracking`
- **Sensor Monitoring:** `http://127.0.0.1:5173/sensors`
- **Spoilage Intelligence:** `http://127.0.0.1:5173/spoilage`
- **Route Intelligence:** `http://127.0.0.1:5173/routes`
- **Data Quality:** `http://127.0.0.1:5173/data-quality`
- **System Operations:** `http://127.0.0.1:5173/operations`
- **Superset Integration Page:** `http://127.0.0.1:5173/analytics`
- **FastAPI OpenAPI Docs:** `http://127.0.0.1:8000/docs`
- **Apache Superset Dashboard (`ID=1`):** `http://localhost:8088/superset/dashboard/1/` *(login required)*

---

## 4. Verification & Testing Commands (Linux Docker Runtime)

```powershell
# Python pytest suite (99 passed)
docker exec atmosync-fastapi pytest tests/test_routing_provider.py tests/test_backend_api.py tests/test_kafka_producer.py tests/test_kafka_consumer.py tests/test_snowflake_ingestion.py tests/test_snowflake_batch_ingestion.py -v

# Frontend navigation test, TypeScript check, and Vite production build
docker exec atmosync-frontend sh -c "node tests/navigation.test.mjs && npx tsc --noEmit && npm run build"

# dbt parse, compile, run (5 models), and test (86 tests)
docker exec atmosync-dbt-scheduler sh -c "cd /app/dbt_analytics && dbt parse --profiles-dir . && dbt compile --profiles-dir . && dbt run --profiles-dir . && dbt test --profiles-dir ."

# Container & Git hygiene check
docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
git diff --check
```

---

## 5. Important Environment Configuration (No Secrets Included)

- **Root `.env`** (gitignored; template in `.env.example`):
  - `SNOWFLAKE_ACCOUNT`, `SNOWFLAKE_USER`, `SNOWFLAKE_PASSWORD`, `SNOWFLAKE_WAREHOUSE`, `SNOWFLAKE_DATABASE=ATMOSYNC_DB`, `SNOWFLAKE_SCHEMA=RAW`, `SNOWFLAKE_ROLE`
  - `KAFKA_BOOTSTRAP_SERVERS`, `KAFKA_TOPIC_SENSOR_DATA=container-sensor-data`, `KAFKA_CONSUMER_GROUP`
  - `ATMOSYNC_FRESHNESS_THRESHOLD_SECONDS=120`, `ATMOSYNC_ROUTING_PROVIDER=osrm`
- **Superset `dashboard/.env`** (gitignored; template in `dashboard/.env.example`):
  - `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `SUPERSET_SECRET_KEY`, `SUPERSET_ADMIN_PASSWORD`
- **dbt `dbt_analytics/profiles.yml`** (gitignored; template in `dbt_analytics/profiles.yml.example`):
  - Reads Snowflake credentials and `DBT_TARGET_SCHEMA` from environment variables.

---

## 6. Known Limitations

- Sensor telemetry, market prices, shipment weights, distances, traffic delays, and fuel/toll estimates are simulated (`SIMULATED_REFERENCE_DATA`) with **no live GPS** or external price feeds.
- Spoilage decay is a heuristic simulation model, not scientifically calibrated.
- OSRM road routing uses the public OpenStreetMap demo server (with local JSON cache fallback).
- Host Windows Smart App Control blocks 4 unsigned Windows native binaries (`dbt.exe`, `sf_core_python`, `cimpl`, `rollup`); always use the Linux Docker runtime (`.\scripts\start_atmosync_linux.ps1`).
- Built as an internship demonstration platform, not a production deployment.

---

## 7. Final Demonstration Readiness Checklist

- [ ] Docker Desktop is running in Linux container mode.
- [ ] Run `.\scripts\start_atmosync_linux.ps1` and verify all 9 containers are `Up` / `healthy`.
- [ ] Open `http://127.0.0.1:5173/operations` and confirm all 10 service indicators show `LIVE`.
- [ ] Open `http://127.0.0.1:5173/` and confirm Overview KPIs and live `SIMULATED_REFERENCE_DATA` banner load.
- [ ] Open `http://127.0.0.1:5173/routes` and test **Inspect ... on 3D Map** deep link to `/tracking`.
- [ ] On `/tracking`, verify `reefer-semi.glb`, MapLibre route, **Start Navigation**, **Follow Truck / Free Explore**, **Fit Route**, and **Forward / Reverse**.
- [ ] Log into `http://localhost:8088/superset/dashboard/1/` before presenting so Dashboard `ID=1` loads immediately.
- [ ] Keep `reports/final_review/AtmoSync_Final_Presentation.pptx` and `reports/final_review/AtmoSync_Demo_Script.md` open for reference.
