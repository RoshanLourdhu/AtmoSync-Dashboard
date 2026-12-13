# AtmoSync — Local Telemetry Pipeline & Public Dashboard Verification Report

**Date:** 2026-12-13  
**Frontend:** `https://atmosync-dashboard-1.onrender.com`  
**Backend:** `https://atmosync-dashboard.onrender.com`  
**Snowflake:** `ATMOSYNC_DB` (`ATMOSYNC_WH`)

---

## 1. Docker & Local Pipeline Inspection

- **Docker Engine:** `29.3.1` running on Windows.
- **Existing Compose Services Found:**
  - `docker-compose.kafka.yml`: `atmosync-kafka` (Apache Kafka `3.7.1` KRaft on `:9092` / internal `:29092`), `atmosync-kafka-init` (creates topic `container-sensor-data` with 3 partitions).
  - `docker-compose.linux.yml`: `atmosync-simulator`, `atmosync-consumer`, `atmosync-dbt-scheduler`, `atmosync-fastapi`, `atmosync-frontend`.
  - `dashboard/docker-compose.yml`: `dashboard-superset-1`, `dashboard-postgres-1`, `dashboard-redis-1` (optional local BI stack).
- **Initial Issue Found:** `atmosync-kafka` had `Exited (255)`, and `atmosync-consumer` / `atmosync-dbt-scheduler` were running an older image using the expired Snowflake trial credentials.

---

## 2. Pipeline Execution & Snowflake Ingestion

1. **Started Kafka (`docker compose -f docker-compose.kafka.yml up -d`):**
   - `atmosync-kafka` became `Healthy` and `atmosync-kafka-init` verified topic `container-sensor-data` (3 partitions, replication factor 1).
   - `atmosync-simulator` resumed publishing 3-container batches (`C001`, `C002`, `C003`) to `container-sensor-data`.
2. **Stopped Stale Containers & Ran Updated Consumer:**
   - Stopped stale `atmosync-consumer` and `atmosync-dbt-scheduler`.
   - Executed `streaming.consumer.consumer --max-batches 5` in `atmosync-python:latest` with the repo root mounted (`-v ...:/app`) and `.env` (using `ATMOSYNC_SVC_USER` RSA key-pair auth).
   - Consumer validated and inserted batches into `ATMOSYNC_DB.RAW.SENSOR_READINGS` and committed Kafka offsets.
3. **Snowflake `RAW.SENSOR_READINGS` Verification:**
   - Row count: **`20`**
   - Canonical 7-field `EVENT_PAYLOAD` keys verified: `commodity`, `container_id`, `humidity`, `shipment_id`, `temperature`, `timestamp`, `vibration`.

---

## 3. dbt Transformations & Tests

Executed `dbt run` and `dbt test` against `ATMOSYNC_DB`:
- **`dbt run`:** **`PASS=5 WARN=0 ERROR=0 TOTAL=5`**
  - `ANALYTICS_STAGING.stg_sensor_readings` (`SUCCESS 1`)
  - `ANALYTICS_MARTS.fct_sensor_data_quality` (`SUCCESS 20`)
  - `ANALYTICS_MARTS.fct_spoilage_risk` (`SUCCESS 20`)
  - `ANALYTICS_MARTS.fct_route_market_options` (`SUCCESS 12`)
  - `ANALYTICS_MARTS.fct_arbitrage_opportunities` (`SUCCESS 3`)
- **`dbt test`:** **`PASS=86 WARN=0 ERROR=0 TOTAL=86`** in 13.26s.

---

## 4. Public Render API & Pipeline Health Verification

Probed `https://atmosync-dashboard.onrender.com` with `Origin: https://atmosync-dashboard-1.onrender.com`:

- **`GET /api/overview`:** HTTP `200` (`Access-Control-Allow-Origin: https://atmosync-dashboard-1.onrender.com`)
  - `containers_monitored`: **`3`** (increased from `0`)
  - `total_sensor_readings`: **`20`** (increased from `0`)
  - `data_quality_pass_rate_pct`: **`100.0`**
- **`GET /api/pipeline/health`:** HTTP `200` (`Access-Control-Allow-Origin: https://atmosync-dashboard-1.onrender.com`)
  - `overall_status`: **`DELAYED`** (changed from `OFFLINE`)
  - `freshness_age_seconds`: `387.0` (threshold `120s`)
  - `snowflake`: `DELAYED` (`Connected to ATMOSYNC_DB (ATMOSYNC_WH)`, `raw_row_count: 20`)
  - `fastapi`: `LIVE`

### Why `overall_status` Is `DELAYED` (Not `LIVE` / `ONLINE`)
In `backend/app/services/pipeline_health.py`, `overall_status` becomes `LIVE` **only** when all four checks report `LIVE`:
1. `snowflake` (`freshness_age_seconds <= 120s`)
2. `kafka` (TCP/admin check to `KAFKA_BOOTSTRAP_SERVERS`, which defaults to `localhost:9092`)
3. `sensor_simulator` (local PID file `logs/atmosync_pids.json` or `ATMOSYNC_RUNTIME_MODE=docker`)
4. `kafka_consumer` (local PID file `logs/atmosync_pids.json` or `ATMOSYNC_RUNTIME_MODE=docker`)

Because the Render FastAPI container runs in the cloud without access to your local `localhost:9092` Kafka broker, Docker daemon, or local PID files, `kafka`, `sensor_simulator`, `kafka_consumer`, `dbt`, `superset`, and `docker` report `OFFLINE` from Render's perspective—resulting in an honest **`DELAYED`** overall status whenever Snowflake has persisted rows (`raw_row_count > 0`).
