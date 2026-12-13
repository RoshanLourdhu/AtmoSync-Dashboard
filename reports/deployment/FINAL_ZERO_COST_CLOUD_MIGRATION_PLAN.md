# AtmoSync — Final Zero-Cost (₹0) Autonomous Cloud Migration Plan

**Date:** 2026-12-13  
**Repository:** `RoshanLourdhu/AtmoSync-Dashboard` (Public GitHub Repo, branch `main`)  
**Current Public Stack:** Render Static Site (`https://atmosync-dashboard-1.onrender.com`) + Render Free Web Service (`https://atmosync-dashboard.onrender.com`) + Snowflake (`ATMOSYNC_DB` / `ATMOSYNC_WH`)  
**Goal:** Keep generating simulated 7-field sensor readings and updating `ATMOSYNC_DB` marts autonomously when the local Windows machine is powered off, at **₹0 recurring cost** and **no credit card required**.

---

## Phase 1 — Architecture Assessment (Existing Codebase)

1. **Docker Compose Configurations:**
   - `docker-compose.kafka.yml`: Runs `atmosync-kafka` (`apache/kafka:3.7.1` KRaft, ports `9092`/`29092`) and `atmosync-kafka-init` (creates 3-partition topic `container-sensor-data`).
   - `docker-compose.linux.yml`: Runs `atmosync-fastapi`, `atmosync-consumer`, `atmosync-simulator`, `atmosync-dbt-scheduler`, and `atmosync-frontend` (all via `Dockerfile.python` / `frontend/Dockerfile`).
   - `dashboard/docker-compose.yml`: Optional local Apache Superset (`8088`), `postgres:13`, `redis:6`.
2. **Simulator & Producer (`sensor_simulator/simulator.py`, `streaming/producer/producer.py`):**
   - `SensorSimulator` generates 3-container batches (`C001` Avocados, `C002` Mangoes, `C003` Bananas) using mean-reverting physics and strict 7-field JSON Schema validation (`shared/validation/sensor_validator.py`).
   - Supports `--max-cycles`, `--interval`, and `--dry-run`.
3. **Kafka Consumer & Snowflake Ingestion (`streaming/consumer/consumer.py`, `snowflake/ingestion.py`):**
   - `insert_sensor_events()` validates each event against `shared/schemas/sensor_reading.schema.json` and inserts `PARSE_JSON(...)` batches into `ATMOSYNC_DB.RAW.SENSOR_READINGS` using `snowflake/connection.py` (RSA key-pair auth via `ATMOSYNC_SVC_USER`).
   - Crucially, `snowflake/ingestion.py` is **decoupled from `confluent-kafka`**—it accepts `list[dict]` directly and only records `KAFKA_TOPIC`, `KAFKA_PARTITION`, and `KAFKA_OFFSET` as metadata columns.
4. **dbt Scheduling (`scripts/run_dbt_scheduler.py`, `dbt_analytics/`):**
   - Runs `dbt run` (`5` models: 1 staging view + 4 mart tables) and `dbt test` (`86` data tests) using `dbt_analytics/profiles.yml` and `SNOWFLAKE_PRIVATE_KEY_PATH` / `SNOWFLAKE_PRIVATE_KEY_PASSPHRASE`.
5. **Dependencies for Autonomous Cloud Operation:**
   - Python 3.11 + `snowflake-connector-python`, `jsonschema`, `python-dotenv`, `PyYAML`, `dbt-snowflake`.
   - Snowflake RSA key-pair secrets (`SNOWFLAKE_ACCOUNT`, `SNOWFLAKE_USER`, `SNOWFLAKE_PRIVATE_KEY`, `SNOWFLAKE_PRIVATE_KEY_PASSPHRASE`, `SNOWFLAKE_WAREHOUSE`, `SNOWFLAKE_DATABASE`, `SNOWFLAKE_SCHEMA`, `SNOWFLAKE_ROLE`).

---

## Phase 2 — Free Cloud Options Evaluation (Verified Provider Limits)

| Category / Provider | Free Quota & Limits | Scheduling / Persistence | Card Required? | Snowflake Connectivity | Verdict for ₹0 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **GitHub Actions** (`ubuntu-latest`, public repo) | **Unlimited free minutes** on standard 2-core runners | `on: schedule` cron (5+ min intervals; platform queue delays possible; pauses after 60 days of no repo commits) | **No** | **Yes** (direct Python / dbt-snowflake via GitHub Secrets) | **Viable (₹0)** |
| **Aiven for Apache Kafka** | Permanent free tier: **250 kb/s**, **3-day retention**, single-node, no HA | Managed Kafka broker only (still requires an external producer + consumer) | **No** | N/A (broker only) | Partial (needs worker) |
| **Confluent Cloud** | $400 credit for **30 days only**; no permanent free cluster | Managed Kafka | Yes (post-trial) | N/A | **Not ₹0** |
| **Upstash Kafka** | Pay-per-request serverless; free Kafka tier availability varies vs Redis | Serverless broker only (still requires producer + consumer) | No | N/A | Partial (needs worker) |
| **Render Background Workers / Cron Jobs** | **No free tier** (Workers ~$7/mo; Cron Jobs $1/mo minimum) | Always-on / cron | Yes (for paid) | Yes | **Not ₹0** |
| **Railway** | 30-day $5 trial, then $1–$5/mo free usage credit; services sleep or exhaust credits under 24/7 load | Persistent container | No (initially) | Yes | Unreliable for 24/7 |
| **Fly.io** | $1 one-time 7-day credit without card; machines stop after **5 min** without card | Persistent VM | **Yes** (for >5 min) | Yes | **Blocked (needs card)** |
| **Oracle Cloud Always Free / Koyeb** | Always-free VMs / micro instances | Persistent VM | **Yes** (mandatory card auth hold) | Yes | **Blocked (needs card)** |

---

## Phase 3 — Architecture Recommendation

### Option Comparison
- **Option A — Preserve Kafka with a Cloud-Hosted Persistent Worker (e.g., Aiven Kafka + 24/7 Worker):**  
  *Rejected for ₹0:* While Aiven Kafka is free without a card, no ₹0 no-card provider offers a reliable 24/7 always-on Python worker to run both the producer and consumer continuously without sleeping, 5-minute shutdowns, or exhausting $1–$5/mo trial credits.
- **Option B — Scheduled Serverless Sensor Generation & Batch Ingestion (Pure Cloud Cron):**  
  Works at ₹0 via GitHub Actions, but would replace/discard the local Kafka workflow if not kept alongside it.
- **Option C — Hybrid Architecture (RECOMMENDED — Best ₹0 Fit):**  
  - **Keep 100% of the existing local Kafka pipeline** (`docker-compose.kafka.yml`, `streaming/producer/producer.py`, `streaming/consumer/consumer.py`, `container-sensor-data`) intact for local real-time streaming and demos.
  - **Add a scheduled GitHub Actions workflow** (`.github/workflows/cloud_telemetry_cron.yml`) running on `ubuntu-latest` (`₹0` unlimited minutes for public repos, no credit card) every **15 or 30 minutes**:
    1. Generates a small batch of schema-valid 7-field events using `SensorSimulator`.
    2. Inserts them into `ATMOSYNC_DB.RAW.SENSOR_READINGS` via `snowflake/ingestion.py` (`insert_sensor_events`, labeled `topic="cloud-scheduled-batch"`).
    3. Runs `dbt run` (`5` models) and `dbt test` (`86` tests) so `ANALYTICS_STAGING` and `ANALYTICS_MARTS` stay fresh.
  - **Snowflake Free-Trial Credit Conservation:** Running every **30 minutes** (48 runs/day × ~30–45s warehouse active time = ~24–36 min/day of `XSMALL` `ATMOSYNC_WH` with `AUTO_SUSPEND = 60`) consumes minimal trial credits compared to 24/7 streaming.

---

## Phase 4 — Preserving Project Integrity

- **Canonical 7-Field Schema:** Preserved (`container_id`, `shipment_id`, `commodity`, `temperature`, `humidity`, `vibration`, `timestamp` validated via `validate_sensor_event`).
- **Local Kafka Implementation:** Completely untouched; works identically whenever started locally.
- **Snowflake & RSA Auth:** Uses existing `ATMOSYNC_SVC_USER`, `ATMOSYNC_INGEST_ROLE`, `ATMOSYNC_DB`, `ATMOSYNC_WH`, and `snowflake/connection.py` (`SNOWFLAKE_PRIVATE_KEY` + `SNOWFLAKE_PRIVATE_KEY_PASSPHRASE`).
- **React & FastAPI Endpoints:** Completely untouched; no fake/fallback data.
- **Honest Pipeline Status:** `GET /api/pipeline/health` on Render will continue to report `kafka: OFFLINE`, `sensor_simulator: OFFLINE`, `kafka_consumer: OFFLINE`, and `overall_status: DELAYED` (or `snowflake: LIVE` for 120s right after each scheduled batch). Scheduled batch ingestion is **never** falsely reported as continuous Kafka streaming.

---

## Phase 5 — Step-by-Step Implementation Plan (Not Executed Yet)

1. **Add a Bounded Cloud Batch CLI Script** (e.g., `scripts/run_cloud_telemetry_batch.py`):
   - Imports `SensorSimulator` and `insert_sensor_events`.
   - Generates `N` cycles (e.g., `--cycles 2` = 6 readings across `C001`–`C003`), validates every event, and persists to `ATMOSYNC_DB.RAW.SENSOR_READINGS` with `topic="cloud-scheduled-batch"`, `partition=0`, `offset=None`.
2. **Add GitHub Actions Workflow** (`.github/workflows/cloud_telemetry_cron.yml`):
   - Triggers: `schedule` (`cron: '*/30 * * * *'`) + `workflow_dispatch`.
   - Steps: Checkout → Setup Python 3.11 → `pip install snowflake-connector-python jsonschema python-dotenv PyYAML dbt-snowflake` → Write `SNOWFLAKE_PRIVATE_KEY` secret to a temporary runner file (or use `SNOWFLAKE_PRIVATE_KEY` env var for Python and a temp `.p8` file in `$RUNNER_TEMP` for `dbt` `SNOWFLAKE_PRIVATE_KEY_PATH`, deleted in `if: always()`) → Run `scripts/run_cloud_telemetry_batch.py` → Run `dbt run` & `dbt test`.
3. **Configure GitHub Repository Secrets (Never Committed):**
   - `SNOWFLAKE_ACCOUNT`, `SNOWFLAKE_USER` (`ATMOSYNC_SVC_USER`), `SNOWFLAKE_PRIVATE_KEY`, `SNOWFLAKE_PRIVATE_KEY_PASSPHRASE`, `SNOWFLAKE_WAREHOUSE` (`ATMOSYNC_WH`), `SNOWFLAKE_DATABASE` (`ATMOSYNC_DB`), `SNOWFLAKE_SCHEMA` (`RAW`), `SNOWFLAKE_ROLE` (`ATMOSYNC_INGEST_ROLE`).
4. **Verification Procedure:**
   - Trigger `workflow_dispatch` manually in GitHub Actions and verify all steps pass (`PASS=5` models, `PASS=86` tests).
   - Verify `ATMOSYNC_DB.RAW.SENSOR_READINGS` row count increases and `https://atmosync-dashboard.onrender.com/api/overview` reflects the new `total_sensor_readings` and `latest_recorded_at` even with the Windows PC turned off.
   - Monitor Snowflake `WAREHOUSE_METERING_HISTORY` after 24 hours to confirm `XSMALL` credit usage stays minimal.
