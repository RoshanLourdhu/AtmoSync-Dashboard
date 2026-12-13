# AtmoSync — Revised Zero-Cost (₹0) Autonomous Cloud Architecture

**Date:** 2026-12-13  
**Constraint:** Strictly `₹0` recurring cost, no credit card, laptop switched off, **no GitHub Actions** for production compute, preserve local Kafka, Snowflake RSA auth, 7-field event schema, and React/FastAPI endpoints.

---

## 1. Legitimate Free Serverless & Scheduling Platforms Evaluated

All pricing, quotas, and Terms of Service below were verified against official provider documentation:

| Platform | Free Quota & Limits | Execution / CPU / Timeout | Card Required? | Terms / Catch | Fit for AtmoSync |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Cloudflare Workers (Free) + Cron Triggers** | **100,000 req/day**, **5 Cron Triggers/account**, up to 1/min | **10 ms CPU time** per invocation (network I/O wait excluded), 128 MB RAM | **No** | Built for production serverless & cron; Web Crypto `RS256` JWT signing takes ~1–2 ms CPU | **Best Fit** (for sensor generation + Snowflake SQL API ingestion) |
| **Snowflake SQL API v2** (`/api/v2/statements`) | Included with Snowflake account | HTTP REST (`POST`), `RS256` `KEYPAIR_JWT` auth, max 59–60 min JWT | Trial account (30 days / $400) | Native REST SQL endpoint; no Python connector needed | **Best Fit** (target for Cloudflare Worker) |
| **Snowflake Tasks** (`WAREHOUSE = ATMOSYNC_WH`) | Included in Snowflake trial accounts | SQL schedule (e.g. `30 MINUTE` or `60 MINUTE`) | Trial account | Uses `XSMALL` warehouse (no serverless multiplier when `WAREHOUSE` is specified) | **Best Fit** (refreshes `ANALYTICS_MARTS` without Render RAM) |
| **cron-job.org** | Unlimited fair-use jobs, up to 1/min | **30s HTTP timeout**, 64 KB response | **No** | Disables job after **15 consecutive failures**; Render Free cold starts (30–60s) risk timeouts | Secondary (good only for async `202` triggers) |
| **Supabase Edge Functions + `pg_cron`** | 500,000 invocations/mo | 2s CPU, 150s wall-clock, 256 MB RAM | **No** | **Auto-pauses after 7 days** of no DB/API traffic, stopping `pg_cron` | Poor (risk of silent pause) |
| **Vercel Cron (Hobby)** | 1 cron run per day max | 10s–60s | No | Once-per-day limit cannot provide fresh telemetry | **Not Suitable** |
| **AWS Lambda / GCP Cloud Run / Azure / Fly.io / Oracle** | Various free tiers | 5–15 min | **Yes** (mandatory card) | Violates no-credit-card constraint | **Excluded** |

---

## 2. Why a Lightweight Ingestion Endpoint on Render FastAPI Is Not Ideal for `dbt`

- **Memory Limit (512 MB RAM):** Render Free Web Service is capped at **512 MB RAM**. Adding `dbt-snowflake` + `pandas` to `backend/requirements.txt` risks OOM crashes and slows cold starts.
- **Cold-Start Timeout:** If `cron-job.org` (30s strict timeout) triggers a sleeping Render Free Web Service (30–60s wake-up), the trigger times out before ingestion completes, eventually disabling the cron job after 15 failures.
- **Better Separation:** Keeping Render FastAPI strictly **read-only** preserves its 512 MB stability, while **Cloudflare Workers → Snowflake SQL API v2** handles ingestion directly without touching Render.

---

## 3. Recommended Zero-Cost Architecture

**Cloudflare Workers (Cron Trigger) → Snowflake SQL API v2 (`/api/v2/statements`) → Snowflake `ATMOSYNC_WH` Task (Mart Refresh)**

```mermaid
flowchart LR
    CF["Cloudflare Worker<br/>(Free Cron Trigger, every 30-60 min)<br/>Generates 7-field JSON + RS256 JWT"] -->|HTTPS POST /api/v2/statements| SFSQL["Snowflake SQL API v2<br/>(ATMOSYNC_SVC_USER KEYPAIR_JWT)"]
    SFSQL -->|INSERT PARSE_JSON| RAW["ATMOSYNC_DB.RAW.SENSOR_READINGS"]
    RAW --> STG["ANALYTICS_STAGING.STG_SENSOR_READINGS<br/>(View - auto-updates)"]
    TASK["Snowflake Task<br/>(ATMOSYNC_WH XSMALL, 30-60m)"] -->|Refreshes compiled SQL| MARTS["ANALYTICS_MARTS<br/>(DQ, Spoilage, Routes, Arbitrage)"]
    MARTS --> API["Render Free FastAPI<br/>(Read-Only, 512 MB RAM)"]
    API --> UI["Render Static Site<br/>(React Command Centre)"]
```

### How It Satisfies Every Constraint
1. **₹0 Recurring Cost & No Credit Card:** Cloudflare Workers Free (`₹0`, no card), Render Static Site + Free Web Service (`₹0`, no card), and your existing Snowflake trial account.
2. **Terms-Compliant:** Cloudflare Cron Triggers are explicitly designed for scheduled production workloads (unlike GitHub Actions).
3. **Preserves Existing Architecture:**
   - Local Kafka (`docker-compose.kafka.yml`, `streaming/producer/`, `streaming/consumer/`) remains untouched.
   - Canonical 7-field JSON event schema (`container_id`, `shipment_id`, `commodity`, `temperature`, `humidity`, `vibration`, `timestamp`) is preserved in `RAW.SENSOR_READINGS`.
   - Existing `ATMOSYNC_SVC_USER` RSA key-pair authentication (`KEYPAIR_JWT`), `ATMOSYNC_DB`, `ATMOSYNC_WH`, and all 14 FastAPI endpoints remain unchanged.
   - `GET /api/pipeline/health` remains honest (`kafka: OFFLINE`, `overall_status: DELAYED` or `snowflake: LIVE` within 120s of a batch).

---

## 4. Snowflake Credit Consumption, Limitations & Honest Trade-Offs

1. **Snowflake Warehouse Credits (`ATMOSYNC_WH` `XSMALL`, `AUTO_SUSPEND = 60`):**
   - `XSMALL` consumes `1` credit/hour (minimum `60s` charge per resume = `~0.0167` credits/burst).
   - Running Cloudflare Worker + Snowflake Task **every 60 minutes** (24 cycles/day, aligned so both run inside the same 60s warehouse window) consumes **~0.40–0.55 credits/day** (~12–17 credits/month), conserving your $400 trial balance. Running every **30 minutes** consumes ~0.8–1.1 credits/day.
2. **Snowflake Free-Trial Expiration (Hard Platform Limit):**
   - Snowflake free trials expire after **30 days** (or $400 credits). No cloud provider offers a permanently free Snowflake warehouse; after 30 days, a new trial migration or paid Snowflake account is required.
3. **Cloudflare Free 10 ms CPU Constraint (RSA Key Format):**
   - Web Crypto `crypto.subtle.importKey("pkcs8", ...)` natively imports **unencrypted** PKCS#8 DER bytes in ~1–2 ms CPU. Decrypting an AES-encrypted `.p8` key in pure JS can exceed the 10 ms CPU cap. Therefore, for the Cloudflare Worker secret (`SNOWFLAKE_PRIVATE_KEY_DER_B64`), use an unencrypted PKCS#8 key stored in Cloudflare's encrypted Secrets Vault (preferably on a separate `ATMOSYNC_CF_INGEST_USER` or the same `ATMOSYNC_SVC_USER`).
4. **dbt Mart Refresh Trade-Off:**
   - Because Cloudflare Workers cannot run Python `dbt-snowflake`, `ANALYTICS_STAGING.STG_SENSOR_READINGS` (a `VIEW`) updates automatically, while the 4 `ANALYTICS_MARTS` tables require a scheduled **Snowflake Task** executing the compiled dbt SQL (from `dbt compile`). Whenever dbt models change, `dbt compile` SQL must be re-synced to the Snowflake Task.
5. **Data Freshness:**
   - Telemetry updates on a 30–60 minute schedule rather than 5-second continuous streaming. Between scheduled ticks (>120s), `/api/pipeline/health` will report `DELAYED`.

---

## 5. Verdict

**Yes — `Cloudflare Workers (Cron Trigger) + Snowflake SQL API v2 + Snowflake XSMALL Task` is the single legitimate, terms-compliant `₹0` (no-credit-card) architecture** that keeps simulated 7-field sensor readings flowing into `ATMOSYNC_DB` and updating the public React dashboard while your Windows laptop is switched off (subject to Snowflake's standard 30-day free-trial window).
