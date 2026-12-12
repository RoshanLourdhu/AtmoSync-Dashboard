# AtmoSync — Snowflake Environment Variable Configuration Guide

**Date:** 2026-12-13  
**Purpose:** Reference for configuring `.env` (local) and Render Dashboard environment variables for the new Snowflake free-trial account. Never commit real credentials.

---

## 1. Required Snowflake Variables

| Variable Name | Used By | Example / Placeholder | Notes |
| :--- | :--- | :--- | :--- |
| `SNOWFLAKE_ACCOUNT` | `snowflake/connection.py`, `dbt_analytics/profiles.yml` | `your_org-your_account` | Account identifier without `https://` or `.snowflakecomputing.com`. |
| `SNOWFLAKE_USER` | `snowflake/connection.py`, `dbt_analytics/profiles.yml` | `your_username` | Snowflake login user (recommended: service user without interactive MFA). |
| `SNOWFLAKE_PASSWORD` | `snowflake/connection.py`, `dbt_analytics/profiles.yml` | `your_password` | Mark as Secret in Render Dashboard. |
| `SNOWFLAKE_WAREHOUSE` | `snowflake/connection.py`, `dbt_analytics/profiles.yml` | `ATMOSYNC_WH` | Matches X-Small warehouse created by `SNOWFLAKE_SETUP.sql`. |
| `SNOWFLAKE_DATABASE` | `snowflake/connection.py`, `backend/app/core/config.py`, `dbt_analytics/profiles.yml` | `ATMOSYNC_DB` | Matches database created by `SNOWFLAKE_SETUP.sql`. |
| `SNOWFLAKE_SCHEMA` | `snowflake/connection.py` | `RAW` | Default schema for Kafka consumer ingestion. |
| `SNOWFLAKE_ROLE` | `snowflake/connection.py`, `dbt_analytics/profiles.yml` | `ATMOSYNC_INGEST_ROLE` | Optional in `connection.py`, defaults to `ATMOSYNC_INGEST_ROLE` in `profiles.yml`. |

---

## 2. dbt & Backend Schema Variables

| Variable Name | Used By | Default Value | Notes |
| :--- | :--- | :--- | :--- |
| `DBT_TARGET_SCHEMA` | `dbt_analytics/profiles.yml` | `ANALYTICS` | Base schema; dbt appends `_STAGING` and `_MARTS` per `dbt_project.yml`. |
| `ATMOSYNC_STAGING_SCHEMA` | `backend/app/core/config.py` | `ANALYTICS_STAGING` | Must match dbt's staging schema (`<DBT_TARGET_SCHEMA>_STAGING`). |
| `ATMOSYNC_MARTS_SCHEMA` | `backend/app/core/config.py` | `ANALYTICS_MARTS` | Must match dbt's marts schema (`<DBT_TARGET_SCHEMA>_MARTS`). |

---

## 3. Where to Update Credentials After Trial Creation

1. **Local `.env` (gitignored):** Update the `SNOWFLAKE_*` values locally before running `dbt seed`, `dbt run`, or the Kafka consumer. Do **not** commit `.env`.
2. **Render Dashboard (`atmosync-api` Web Service → Environment):** Update `SNOWFLAKE_ACCOUNT`, `SNOWFLAKE_USER`, `SNOWFLAKE_PASSWORD`, `SNOWFLAKE_WAREHOUSE`, `SNOWFLAKE_DATABASE`, `SNOWFLAKE_SCHEMA`, and `SNOWFLAKE_ROLE`, then trigger a manual deploy/restart if needed.
3. **Apache Superset (`dashboard/.env`, optional local BI):** Update the Snowflake SQLAlchemy connection in Superset UI (`snowflake://<user>:<password>@<account>/ATMOSYNC_DB/ANALYTICS_MARTS?warehouse=ATMOSYNC_WH&role=<role>`).
