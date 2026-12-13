# AtmoSync — Phase 2 Cloud Sensor Ingestion Report

**Date:** 2026-12-13  
**Worker Project:** `cloud/cloudflare-worker/` (`atmosync-telemetry-worker`)  
**Target Table:** `ATMOSYNC_DB.RAW.SENSOR_READINGS` via Snowflake SQL API v2 (`POST /api/v2/statements`)  

---

## 1. Files Created / Modified

1. `cloud/cloudflare-worker/src/simulator.js` — Simulated telemetry generator mirroring `sensor_simulator/simulator.py` (`C001` Avocados, `C002` Mangoes, `C003` Bananas; mean-reverting ranges and occasional excursions) emitting strictly the canonical 7-field JSON contract.
2. `cloud/cloudflare-worker/src/snowflakeSqlApi.js` — Added:
   - `validateSevenFieldEvent()` (strict 7-field type, range, and ISO 8601 validation).
   - `buildInsertSensorReadingsStatement()` (parameterized `PARSE_JSON(?)` bindings + batch `(container_id, timestamp)` duplicate prevention, labeled `KAFKA_TOPIC = 'cloud-scheduled-batch'`).
   - `executeSnowflakeSql()` (bounded retries: up to 2 retries on HTTP `429`/`5xx` with 250ms/500ms backoff).
   - `ingestSimulatedBatch()` (returns non-secret summary + `statementHandle`).
3. `cloud/cloudflare-worker/src/index.js` — Added:
   - `scheduled()` handler for Cloudflare Cron Triggers.
   - `POST /trigger` manual test endpoint (optionally protected by `WORKER_TRIGGER_TOKEN` Bearer secret).
   - `GET /health` Snowflake SQL API v2 connectivity check.
4. `cloud/cloudflare-worker/wrangler.toml` — Configured `crons = ["*/30 * * * *"]` (every 30 minutes) and non-secret `[vars]`.
5. `cloud/cloudflare-worker/tests/worker.test.mjs` — Expanded to 9 unit tests.

---

## 2. Local Verification & CPU Measurements

- **Worker Unit Tests (`npm test` in `cloud/cloudflare-worker/`):** **9 passed, 0 failed** in `767.08 ms`.
- **Measured JWT Mint CPU Time (10 uncached runs):** `min=1.460 ms`, `avg=2.219 ms`, `max=5.935 ms` (within Cloudflare Workers Free's `10 ms` CPU limit).
- **Ingestion Frequency:** Configured for every **30 minutes** (`*/30 * * * *`), generating 3 events/run (`C001`, `C002`, `C003`) = `144` events/day.
- **Architecture Note:** Cloudflare Worker is a scheduled simulated telemetry generator (`cloud-scheduled-batch`), **not** Apache Kafka. Local Kafka remains untouched.

---

## 3. Secrets & Deployment Commands (User Action Required)

All secrets must be stored via Wrangler (never committed to Git, never in `VITE_*` variables):

```powershell
cd "d:\Infotach Internship\Project-1-AtmoSync\cloud\cloudflare-worker"
npx wrangler login
```

Create an **unencrypted** PKCS#8 copy of your key in memory or a temporary file outside Git (do **not** modify `keys/atmosync_rsa_key_v2.p8`), upload it to Cloudflare Secrets, and delete any temporary unencrypted file immediately:

```powershell
# Non-secret vars are already in wrangler.toml:
# SNOWFLAKE_ACCOUNT, SNOWFLAKE_USER, SNOWFLAKE_WAREHOUSE, SNOWFLAKE_DATABASE, SNOWFLAKE_SCHEMA, SNOWFLAKE_ROLE

npx wrangler secret put SNOWFLAKE_PRIVATE_KEY      # Paste unencrypted PKCS#8 PEM
npx wrangler secret put SNOWFLAKE_PUBLIC_KEY_FP    # Paste SHA256:<base64_fingerprint>
npx wrangler secret put WORKER_TRIGGER_TOKEN       # Optional Bearer token for POST /trigger
npx wrangler deploy
```
