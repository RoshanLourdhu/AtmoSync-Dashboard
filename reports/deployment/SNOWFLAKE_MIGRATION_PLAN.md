# AtmoSync — Snowflake Free-Trial Account Migration Plan

**Date:** 2026-12-13  
**Project Directory:** `D:\Infotach Internship\Project-1-AtmoSync`  
**Target Database:** `ATMOSYNC_DB`  
**Target Warehouse:** `ATMOSYNC_WH` (`XSMALL`, `AUTO_SUSPEND = 60`, `AUTO_RESUME = TRUE`)

---

## 1. Inspection Summary

### Snowflake Connection & Ingestion (`snowflake/`)
- **`snowflake/connection.py`:** Connects via `snowflake-connector-python` using `SNOWFLAKE_ACCOUNT`, `SNOWFLAKE_USER`, `SNOWFLAKE_PASSWORD`, `SNOWFLAKE_WAREHOUSE`, `SNOWFLAKE_DATABASE` (default `ATMOSYNC_DB`), `SNOWFLAKE_SCHEMA` (default `RAW`), and optional `SNOWFLAKE_ROLE`.
- **`snowflake/ingestion.py`:** Validates every event against the canonical 7-field JSON schema (`container_id`, `shipment_id`, `commodity`, `temperature`, `humidity`, `vibration`, `timestamp`) and inserts `PARSE_JSON(%s)` into `ATMOSYNC_DB.RAW.SENSOR_READINGS`.
- **`snowflake/sql/001_create_raw_sensor_readings.sql`:** Creates `ATMOSYNC_DB`, `ATMOSYNC_DB.RAW`, and `ATMOSYNC_DB.RAW.SENSOR_READINGS`.

### dbt Project (`dbt_analytics/`)
- **`dbt_analytics/profiles.yml` & `profiles.yml.example`:** Profile `atmosync_profile` (target `dev`) reads `SNOWFLAKE_ACCOUNT`, `SNOWFLAKE_USER`, `SNOWFLAKE_PASSWORD`, `SNOWFLAKE_ROLE`, `SNOWFLAKE_DATABASE`, `SNOWFLAKE_WAREHOUSE`, and `DBT_TARGET_SCHEMA` (default `ANALYTICS`).
- **`dbt_analytics/dbt_project.yml`:**
  - `staging` models materialize as `view` with `+schema: STAGING` → resolves to **`ANALYTICS_STAGING`**.
  - `marts` models materialize as `table` (`+transient: true`) with `+schema: MARTS` → resolves to **`ANALYTICS_MARTS`**.
  - `seeds` materialize with `+schema: MARTS` → resolves to **`ANALYTICS_MARTS`**.
- **`dbt_analytics/models/staging/sources.yml`:** Reads `{{ env_var('SNOWFLAKE_DATABASE', 'ATMOSYNC_DB') }}.RAW.SENSOR_READINGS`.

### FastAPI Backend (`backend/app/repositories/snowflake_repo.py`)
- Reads `SNOWFLAKE_DATABASE` (`ATMOSYNC_DB`), `ATMOSYNC_STAGING_SCHEMA` (`ANALYTICS_STAGING`), and `ATMOSYNC_MARTS_SCHEMA` (`ANALYTICS_MARTS`).

---

## 2. Complete Inventory of Required Snowflake Objects

| Object Type | Fully Qualified Name | Owner / Writer | Consumers |
| :--- | :--- | :--- | :--- |
| Warehouse | `ATMOSYNC_WH` (`XSMALL`) | Admin | Kafka Consumer, dbt, FastAPI, Superset |
| Database | `ATMOSYNC_DB` | Admin | All components |
| Role | `ATMOSYNC_INGEST_ROLE` | Admin | Kafka Consumer, dbt, FastAPI, Superset |
| Schema | `ATMOSYNC_DB.RAW` | Admin | Kafka Consumer, dbt |
| Table | `ATMOSYNC_DB.RAW.SENSOR_READINGS` | Kafka Consumer (`ingestion.py`) | dbt (`stg_sensor_readings`) |
| Schema | `ATMOSYNC_DB.ANALYTICS_STAGING` | dbt (`ANALYTICS` + `STAGING`) | dbt marts, FastAPI, Superset |
| View | `ATMOSYNC_DB.ANALYTICS_STAGING.STG_SENSOR_READINGS` | dbt (`stg_sensor_readings.sql`) | dbt marts, FastAPI (`/sensors`, `/operations`) |
| Schema | `ATMOSYNC_DB.ANALYTICS_MARTS` | dbt (`ANALYTICS` + `MARTS`) | FastAPI, Superset |
| Seed Table | `ATMOSYNC_DB.ANALYTICS_MARTS.MOCK_MARKET_ROUTES` | `dbt seed` (`mock_market_routes.csv`) | `fct_route_market_options` |
| Mart Table | `ATMOSYNC_DB.ANALYTICS_MARTS.FCT_SENSOR_DATA_QUALITY` | `dbt run` | FastAPI (`/data-quality`, `/overview`), Superset |
| Mart Table | `ATMOSYNC_DB.ANALYTICS_MARTS.FCT_SPOILAGE_RISK` | `dbt run` | `fct_route_market_options`, FastAPI (`/risk`), Superset |
| Mart Table | `ATMOSYNC_DB.ANALYTICS_MARTS.FCT_ROUTE_MARKET_OPTIONS` | `dbt run` | `fct_arbitrage_opportunities`, FastAPI (`/routes`), Superset |
| Mart Table | `ATMOSYNC_DB.ANALYTICS_MARTS.FCT_ARBITRAGE_OPPORTUNITIES` | `dbt run` | FastAPI (`/overview`, `/containers`, `/alerts`), Superset |

---

## 3. Ordered Migration Execution Steps

1. **Create New Snowflake Free-Trial Account:** Note your new account identifier (`<orgname>-<account_name>` or `<locator>.<region>`), username, password, and role (`ACCOUNTADMIN` or `ATMOSYNC_INGEST_ROLE`).
2. **Run `SNOWFLAKE_SETUP.sql`:** Execute [SNOWFLAKE_SETUP.sql](file:///d:/Infotach%20Internship/Project-1-AtmoSync/reports/deployment/SNOWFLAKE_SETUP.sql) in a Snowflake Worksheet as `ACCOUNTADMIN`. If using `ATMOSYNC_INGEST_ROLE`, run `GRANT ROLE ATMOSYNC_INGEST_ROLE TO USER "<YOUR_USER>";`.
3. **Update Credentials:**
   - Update local `.env` with the new `SNOWFLAKE_*` values (never commit `.env`).
   - Update `SNOWFLAKE_*` secret environment variables in the **Render Dashboard** (`atmosync-api`).
4. **Seed & Populate Initial Data:**
   - Run `dbt seed --project-dir dbt_analytics --profiles-dir dbt_analytics` to create `MOCK_MARKET_ROUTES`.
   - Start local Kafka + sensor simulator + Kafka consumer briefly to stream initial readings into `ATMOSYNC_DB.RAW.SENSOR_READINGS`.
   - Run `dbt run --project-dir dbt_analytics --profiles-dir dbt_analytics` and `dbt test --project-dir dbt_analytics --profiles-dir dbt_analytics` to build `STG_SENSOR_READINGS` and all 4 mart tables.
5. **Verify End-to-End:**
   - Check `GET https://atmosync-dashboard.onrender.com/api/health` → confirm `"status": "ok"` and `"snowflake_connected": true`.
   - Open the React Command Centre and verify all pages load live data from the new Snowflake account.

---

## 4. Migration Risks & Mitigations

- **Empty Tables Until Pipeline Runs:** After running `SNOWFLAKE_SETUP.sql`, `ANALYTICS_STAGING` and `ANALYTICS_MARTS` will be empty until `dbt seed`, Kafka ingestion, and `dbt run` are executed. FastAPI queries against missing mart tables will return `503 DataSourceUnavailableError` until dbt builds them.
- **Role / Grant Mismatch:** If `SNOWFLAKE_ROLE` is set to `ATMOSYNC_INGEST_ROLE` without granting that role to the trial user, connections will fail. Either grant `ATMOSYNC_INGEST_ROLE` to your user or set `SNOWFLAKE_ROLE=ACCOUNTADMIN`.
- **MFA / Key-Pair Auth on New Trial Accounts:** Newer Snowflake trial accounts may prompt for MFA on password logins for human users. If MFA blocks programmatic connections from Render/Python, configure a Snowflake `TYPE = SERVICE` user with key-pair or PAT/service credentials, or disable MFA for the service user.
- **Account Identifier Format:** Ensure `SNOWFLAKE_ACCOUNT` uses the Snowflake connector format (`orgname-account_name` or `locator.region.cloud`) without `https://` or `.snowflakecomputing.com`.
