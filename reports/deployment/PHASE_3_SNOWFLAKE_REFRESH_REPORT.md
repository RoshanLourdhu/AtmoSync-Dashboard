# AtmoSync — Phase 3 Snowflake Analytics Refresh Report

**Date:** 2026-12-13  
**SQL Script:** `reports/deployment/SNOWFLAKE_TASKS_SETUP.sql`  
**Warehouse:** `ATMOSYNC_WH` (`XSMALL`, `AUTO_SUSPEND = 60`, `AUTO_RESUME = TRUE`)

---

## 1. dbt Model Materialization & Dependency Audit

| Model / View | Schema | Materialization | Upstream Dependencies | Refresh Mechanism |
| :--- | :--- | :--- | :--- | :--- |
| `STG_SENSOR_READINGS` | `ANALYTICS_STAGING` | **VIEW** | `RAW.SENSOR_READINGS` | Auto-updates live (no task needed) |
| `FCT_SENSOR_DATA_QUALITY` | `ANALYTICS_MARTS` | **TRANSIENT TABLE** | `RAW.SENSOR_READINGS` | Step 1 in Snowflake Task |
| `FCT_SPOILAGE_RISK` | `ANALYTICS_MARTS` | **INCREMENTAL TRANSIENT TABLE (`MERGE`)** | `ANALYTICS_STAGING.STG_SENSOR_READINGS` | Step 2 in Snowflake Task |
| `FCT_ROUTE_MARKET_OPTIONS` | `ANALYTICS_MARTS` | **TRANSIENT TABLE** | `FCT_SPOILAGE_RISK`, `MOCK_MARKET_ROUTES` | Step 3 in Snowflake Task |
| `FCT_ARBITRAGE_OPPORTUNITIES` | `ANALYTICS_MARTS` | **TRANSIENT TABLE** | `FCT_ROUTE_MARKET_OPTIONS` | Step 4 in Snowflake Task |

---

## 2. Snowflake Task Design & Credit Conservation

- **Task Name:** `ATMOSYNC_DB.ANALYTICS_MARTS.TASK_REFRESH_ANALYTICS_MARTS`
- **Schedule:** `USING CRON 5,35 * * * * UTC` (runs 5 minutes after each `*/30` Cloudflare Worker batch).
- **Consolidation:** Uses a single Snowflake Scripting `BEGIN ... END;` block on `ATMOSYNC_WH` (`XSMALL`) so all 4 mart refreshes execute sequentially inside **one** 60-second minimum warehouse resume window instead of paying separate resume windows for child tasks.
- **Estimated Credit Consumption & Trial Limitation:**
  - `XSMALL` consumes `1` credit/hour (60-second minimum per resume = `~0.0167` credits/run).
  - 48 runs/day × `~0.0167` credits ≈ **`~0.80–1.0` credits/day** (`~24–30` credits/month, or half that if changed to hourly `USING CRON 5 * * * * UTC`).
  - **Important Limitation:** Snowflake free trials are **not** permanently free—they expire after **30 days** or $400 in trial credits.

---

## 3. Execution Instructions (User Action Required)

1. Open Snowsight as **`ACCOUNTADMIN`**.
2. Execute `reports/deployment/SNOWFLAKE_TASKS_SETUP.sql` (`Run All`).
3. Confirm `SHOW TASKS IN SCHEMA ATMOSYNC_DB.ANALYTICS_MARTS;` shows `state = started`.
*(Note: Whenever `dbt` model SQL is modified in the future, regenerate/re-apply `SNOWFLAKE_TASKS_SETUP.sql` so the task stays in sync with `dbt_analytics/`.)*
