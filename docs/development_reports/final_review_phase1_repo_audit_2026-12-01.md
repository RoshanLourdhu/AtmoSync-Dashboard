# AtmoSync Final Review – Phase 1 Repository Audit

**Date:** 2026-12-01  
**Workspace:** `D:\Infotach Internship\Project-1-AtmoSync`  
**Checked-Out Branch:** `main` (`44542adf9f17b3c698e528d4626ae15682721cb9`, synced with `origin/main`)  
**Owner (Final Review):** Roshan (Project Lead & Sole Developer for Final Review Enhancements)

---

## 1. Existing Implemented Functionality (Preserved)
- **IoT Simulator & Streaming:** `sensor_simulator/simulator.py` (5s continuous CLI), `streaming/producer/producer.py`, `streaming/consumer/consumer.py` (`container-sensor-data`, 3 partitions, post-insert offset commits).
- **Schema Contract:** `shared/schemas/sensor_reading.schema.json` (7 mandatory fields: `container_id`, `shipment_id`, `commodity`, `temperature`, `humidity`, `vibration`, `timestamp`; **no GPS fields**).
- **Snowflake Ingestion:** `snowflake/connection.py` (`get_snowflake_config`, `get_snowflake_connection`) and `snowflake/ingestion.py` (`ATMOSYNC_DB.RAW.SENSOR_READINGS`).
- **dbt Models & Seed (`ATMOSYNC_DB`):**
  1. `ANALYTICS_STAGING.STG_SENSOR_READINGS` (`VIEW`): `CONTAINER_ID`, `SHIPMENT_ID`, `COMMODITY`, `TEMPERATURE`, `HUMIDITY`, `VIBRATION`, `RECORDED_AT`, `KAFKA_TOPIC`, `KAFKA_PARTITION`, `KAFKA_OFFSET`, `INGESTED_AT`.
  2. `ANALYTICS_MARTS.FCT_SENSOR_DATA_QUALITY` (`BASE TABLE`): 11 quality flags, `QUALITY_STATUS`, `QUALITY_ISSUE_REASONS`, `DUPLICATE_OCCURRENCE_RANK`.
  3. `ANALYTICS_MARTS.FCT_SPOILAGE_RISK` (`INCREMENTAL TRANSIENT TABLE`): `ROLLING_AVG_TEMP`, `ROLLING_AVG_HUMIDITY`, `ROLLING_AVG_VIBRATION`, `BASELINE_SHELF_LIFE_HOURS`, `TEMPERATURE_EXPOSURE_FACTOR`, `HUMIDITY_EXPOSURE_FACTOR`, `VIBRATION_EXPOSURE_FACTOR`, `SPOILAGE_SCORE`, `RISK_LEVEL`, `ESTIMATED_TIME_TO_SPOILAGE_HOURS`, `ESTIMATED_REMAINING_SHELF_LIFE`.
  4. `ANALYTICS_MARTS.FCT_ROUTE_MARKET_OPTIONS` (`BASE TABLE`): `ORIGIN_CITY`, `DESTINATION_CITY`, `IS_BASELINE_DESTINATION`, `MARKET_PRICE_PER_KG`, `SHIPMENT_QUANTITY_KG`, `DISTANCE_KM`, `TRANSIT_HOURS`, `TRANSPORTATION_COST_PER_KG`, `SAFETY_MARGIN_HOURS`, `IS_ROUTE_FEASIBLE`, `EXPECTED_GROSS_REVENUE`, `ESTIMATED_TRANSPORT_COST`, `ESTIMATED_NET_REVENUE`, `BASELINE_RECOVERABLE_NET_REVENUE`, `ESTIMATED_NET_BENEFIT`, `FINANCIAL_OPPORTUNITY_STATUS`, `DATA_SOURCE_LABEL`.
  5. `ANALYTICS_MARTS.FCT_ARBITRAGE_OPPORTUNITIES` (`BASE TABLE`): 1 row per `CONTAINER_ID` with `RECOMMENDED_DESTINATION`, `TRANSIT_HOURS`, `IS_ROUTE_FEASIBLE`, `ESTIMATED_NET_REVENUE`, `ESTIMATED_NET_BENEFIT`, `FINANCIAL_OPPORTUNITY_STATUS`, `LOGISTICS_ACTION_RECOMMENDATION`, `IS_REROUTE_CANDIDATE`, `DATA_SOURCE_LABEL`.
- **Alerting & Dashboards:** `shared/alerting/critical_alerts.py` (`CriticalAlertManager`), Apache Superset Dashboard `ID=1` (`http://localhost:8088/superset/dashboard/1/`), Streamlit Data Quality UI (`dashboard/streamlit_app.py`, `http://localhost:8501/`).

---

## 2. New Final Review Architecture (`backend/` + `frontend/`)
- **`backend/` (FastAPI):** Read-only REST API layer (`GET /api/health`, `/api/overview`, `/api/containers`, `/api/containers/{id}`, `/api/containers/{id}/sensors`, `/api/containers/{id}/risk`, `/api/routes`, `/api/routes/recommendations`, `/api/alerts`, `/api/data-quality`) querying existing Snowflake marts/staging views via `snowflake/connection.py` and reusing `CriticalAlertManager` without duplicating dbt business logic.
- **`frontend/` (React + TypeScript + Vite + Tailwind CSS + Framer Motion + Three.js / React Three Fiber + MapLibre GL JS + Recharts):** Dark logistics Command Centre (`AtmoSync – Intelligent Cold-Chain Command Centre`) with 7 pages, simulated 3D truck journey along `Hosur` → candidate city coordinates (explicitly labeled simulated; no live GPS), and direct Analytics navigation to Superset (`http://localhost:8088/superset/dashboard/1/`).
