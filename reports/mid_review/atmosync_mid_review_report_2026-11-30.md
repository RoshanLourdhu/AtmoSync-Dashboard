# AtmoSync — Mid-Review Technical & Functional Report

**Date:** 2026-11-30  
**Repository:** `https://github.com/RoshanLourdhu/AtmoSync-Dashboard.git`  
**Branch:** `roshan`  
**Dashboard:** `http://localhost:8088/superset/dashboard/1/` (Apache Superset `6.1.0`, Dashboard ID `1`)

---

## 1. Project Overview
AtmoSync (*Micro-Climate Arbitrage Analytics*) is an end-to-end IoT telemetry, data quality, spoilage-risk, and rerouting decision-support platform for perishable cold-chain cargo (`Avocados`, `Mangoes`, `Bananas`).

## 2. Business Problem & Proposed Solution
- **Problem:** Temperature excursions, excess humidity, and mechanical vibration during refrigerated transport degrade produce before arrival at distant destination markets, causing silent spoilage losses.
- **Solution:** Stream 7-field container telemetry via Apache Kafka into Snowflake `RAW`, validate and transform readings with dbt (`ANALYTICS_STAGING`, `ANALYTICS_MARTS`), estimate remaining time-to-spoilage, evaluate route transit feasibility against simulated market alternatives, and surface real-time operational KPIs and rerouting recommendations in Apache Superset.

## 3. System Architecture
```mermaid
flowchart LR
    SIM["Python Sensor Simulator<br/>(5s continuous CLI)"] --> PROD["Kafka Producer<br/>(container-sensor-data)"]
    PROD --> KAFKA["Apache Kafka<br/>(Docker KRaft, 3 partitions)"]
    KAFKA --> CONS["Kafka Consumer<br/>(7-field JSON Schema + DLQ)"]
    CONS --> SFRAW["Snowflake RAW<br/>(ATMOSYNC_DB.RAW.SENSOR_READINGS)"]
    SFRAW --> DBT["dbt Analytics<br/>(Automated 60s Scheduler)"]
    DBT --> STG["ANALYTICS_STAGING<br/>(STG_SENSOR_READINGS view)"]
    DBT --> MARTS["ANALYTICS_MARTS<br/>(DQ, Spoilage, Routes, Arbitrage)"]
    STG --> SUP["Apache Superset<br/>(Dashboard ID 1, 30s Auto-Refresh)"]
    MARTS --> SUP
    MARTS --> ALERT["Critical Alert Manager<br/>(Console / Slack / Email)"]
```

## 4. Technology Stack
- **Simulation & Streaming:** Python `3.11.9`, `confluent-kafka`, Apache Kafka `3.7.1` (KRaft Docker).
- **Data Warehouse & Modeling:** Snowflake (`ATMOSYNC_DB`), `snowflake-connector-python`, `dbt-core` `1.13.0-b1` + `dbt-snowflake` `1.12.5`.
- **BI & Metadata:** Apache Superset `6.1.0`, PostgreSQL `13`, Redis `6`.
- **Validation & Testing:** `jsonschema`, `pytest`, custom dbt singular/schema tests, Superset YAML config/filter validators.

## 5. Data Flow (Simulator → Dashboard)
1. `SensorSimulator` generates 7-field readings (`C001` Avocados, `C002` Mangoes, `C003` Bananas) every `5s`.
2. `SensorKafkaProducer` validates against `sensor_reading.schema.json` and publishes keyed by `container_id` to `container-sensor-data`.
3. `SensorKafkaConsumer` polls batches, quarantines poison pills with redacted logs, inserts valid rows into `ATMOSYNC_DB.RAW.SENSOR_READINGS`, and commits Kafka offsets only after Snowflake commit succeeds.
4. `scripts/run_dbt_scheduler.py` periodically runs `dbt run` against `ANALYTICS` (`ANALYTICS_STAGING` + `ANALYTICS_MARTS`).
5. Superset Dashboard ID `1` (`refresh_frequency: 30`, `NullCache`) queries Snowflake and renders 12 charts/KPIs across 5 sections with 10 native filters.

## 6. Kafka Topic & Canonical Event Schema
- **Topic:** `container-sensor-data` (`3` partitions, replication factor `1`).
- **Canonical 7-Field Schema (`shared/schemas/sensor_reading.schema.json`):** `container_id`, `shipment_id`, `commodity`, `temperature`, `humidity`, `vibration`, `timestamp` (strictly preserved; no GPS fields).

## 7. Snowflake Database & Table Structure (`ATMOSYNC_DB`)
- `RAW.SENSOR_READINGS` (`93` rows, `3,584 B`, permanent): `EVENT_PAYLOAD` (`VARIANT`), `KAFKA_TOPIC`, `KAFKA_PARTITION`, `KAFKA_OFFSET`, `INGESTED_AT`.
- `ANALYTICS_STAGING.STG_SENSOR_READINGS` (`VIEW`): unpacks 7 fields and deduplicates by `(container_id, recorded_at)`.
- `ANALYTICS_MARTS.FCT_SENSOR_DATA_QUALITY` (`93` rows, transient table): 11 anomaly flags + `PASS`/`WARNING`/`FAIL`.
- `ANALYTICS_MARTS.FCT_SPOILAGE_RISK` (`93` rows, incremental transient merge): rolling 6-reading exposure + `estimated_time_to_spoilage_hours`.
- `ANALYTICS_MARTS.MOCK_MARKET_ROUTES` (`12` rows, dbt seed, `SIMULATED_REFERENCE_DATA`).
- `ANALYTICS_MARTS.FCT_ROUTE_MARKET_OPTIONS` (`12` rows, transient table): container × destination feasibility & net benefit.
- `ANALYTICS_MARTS.FCT_ARBITRAGE_OPPORTUNITIES` (`3` rows, transient table): best feasible action per container.

## 8. dbt Model Descriptions
- `stg_sensor_readings`: JSON VARIANT unpacking + `ROW_NUMBER()` deduplication.
- `fct_sensor_data_quality`: Completeness, physical bounds, operational anomalies, duplicates, clock drift.
- `fct_spoilage_risk`: Rolling 6-reading exposure factors, composite `spoilage_score`, `risk_level`, `estimated_time_to_spoilage_hours`.
- `fct_route_market_options`: Joins latest container risk to `mock_market_routes` for all destination options.
- `fct_arbitrage_opportunities`: Ranks feasible routes per container and outputs `recommended_destination` and `is_reroute_candidate`.

## 9. Spoilage Risk Methodology & Assumptions
- **Baseline Shelf Life (Simulated Heuristic):** `Avocados = 72h`, `Mangoes = 96h`, `Bananas = 120h`.
- **Rolling Exposure:** Uses `AVG(...) OVER (PARTITION BY container_id ORDER BY recorded_at ROWS BETWEEN 5 PRECEDING AND CURRENT ROW)` so single readings are not treated in isolation.
- **Composite Score:** `0.6 * temp_risk_flag + 0.3 * hum_risk_flag + 0.1 * vib_risk_flag` (`CRITICAL >= 0.70`, `WARNING >= 0.30`, `NORMAL < 0.30`).
- **Limitation:** Heuristic model; not scientifically calibrated biological decay.

## 10. Route Feasibility Methodology
- Enforces a `4.0`-hour safety margin: `is_route_feasible = estimated_time_to_spoilage_hours > (transit_hours + 4.0)`.
- Infeasible routes are blocked from reroute recommendations (`assert_no_infeasible_reroute_recommendation.sql`).

## 11. Simulated Financial Arbitrage Methodology
- `expected_gross_revenue = shipment_quantity_kg * market_price_per_kg`
- `estimated_transport_cost = shipment_quantity_kg * transportation_cost_per_kg`
- `estimated_net_revenue = expected_gross_revenue - estimated_transport_cost`
- `estimated_net_benefit = estimated_net_revenue - baseline_recoverable_net_revenue` (or `-estimated_transport_cost` if infeasible).
- **Explicit Disclaimer:** All prices, quantities, distances, and transit hours come from `mock_market_routes.csv` (`SIMULATED_REFERENCE_DATA`), not live market feeds or real GPS.

## 12. Superset Dashboard Overview (Dashboard ID `1`)
- **Title:** `AtmoSync – Cold-Chain Operations & Quality Intelligence` (`Published: True`, `refresh_frequency: 30`, light theme `#F4F8FC` / `#FFFFFF`).
- **5 Sections, 12 Charts/KPIs, 5 Datasets, 10 Scoped Native Filters:**
  - **A. Operational Overview:** `Containers Monitored` (`3`), `Critical Risk Containers` (`3`).
  - **B. Environmental Monitoring:** `Temperature Fluctuations Over Time`, `Humidity Monitoring`, `Vibration Monitoring` (`93` rows each).
  - **C. Quality & Spoilage Analytics:** `Spoilage Risk Distribution` (`CRITICAL: 11, WARNING: 13, NORMAL: 69`), `Sensor Data Quality` (`PASS: 92, WARNING: 1`).
  - **D. Arbitrage & Rerouting Intelligence:** `Arbitrage & Rerouting Opportunities` (15 columns).
  - **E. Spoilage Arbitrage & Route Feasibility (Simulated):** `Total Net Arbitrage Benefit` (`3,000.0`), `Estimated Time to Spoilage by Container`, `Feasible vs Infeasible Routes by Destination City`, `Destination Market Net Revenue Comparison`.

## 13. Automation & Scheduler Instructions
- `python -m streaming.consumer.consumer` (continuous Kafka → Snowflake batch ingestion).
- `python -m sensor_simulator.simulator --interval 5.0` (continuous 5s IoT stream).
- `python scripts/run_dbt_scheduler.py --interval 60.0` (non-overlapping 60s dbt refresh targeting `ANALYTICS`).

## 14. Alerting Status
- Implemented `shared/alerting/critical_alerts.py` (`CriticalAlertManager`, `ConsoleAlertNotifier`, `SlackWebhookNotifier`, `EmailAlertNotifier`) with `(container_id, timestamp)` deduplication and 5 passing unit tests.
- **Delivery Status:** Console/test mode verified (`DELIVERED`); Slack & Email return `NOT_CONFIGURED` until `ATMOSYNC_SLACK_WEBHOOK_URL` or `ATMOSYNC_SMTP_*` environment variables are provided.

## 15. Test & Verification Results
- **Python Automated Tests (`pytest`):** `168 passed, 0 failed` across simulator, consumer, producer, validator, Snowflake ingestion, alerting, scheduler, E2E integration, smoke tests, and `dashboard/data_quality/` (`test_report_generator.py` excluded due to Windows WDAC blocking `pandas._libs.tslibs.period`).
- **dbt:** `dbt seed` (`PASS=1`), `dbt parse`/`compile` (`exit 0`), `dbt run` (`PASS=5`), `dbt test` (`PASS=86`).
- **Live Kafka & Snowflake:** Consumer group `atmosync-sensor-consumer` `LAG=0`, `93` rows in `RAW.SENSOR_READINGS` across `31` timestamps, `0` duplicate Kafka offsets, `0` invalid rows.
- **Superset API:** `12/12` charts and `10/10` filters verified via `/api/v1/chart/data` (`error=None`).
- **Browser Visual Check:** `NOT VERIFIED` via Chrome DevTools (`DevToolsActivePort` disabled on host).

## 16. Performance Findings
- All tables are `< 10 KB` (single micro-partition, `9–15 ms` Snowflake execution). Added `+transient: true` on `marts` and incremental `MERGE` on `fct_spoilage_risk.sql`; deferred `CLUSTER BY` until `> 1 GB` scale.

## 17. Known Limitations
1. Simulated market prices, quantities, and route transit times (`SIMULATED_REFERENCE_DATA`), not live APIs or GPS.
2. Chrome visual inspection of Dashboard 1 requires manual browser opening (`DevToolsActivePort` unavailable).
3. Slack/Email live alerting requires external webhook/SMTP credentials.
4. `dbt_analytics/.user.yml` is created locally by `dbt` 1.13 (untracked).

## 18. Future Improvements
- Integrate live wholesale commodity price feeds and GPS/telematics origin-destination tracking.
- Deploy Superset Celery beat/worker for scheduled Alerts & Reports (`ALERT_REPORTS`).
- Enable `CLUSTER BY (TO_DATE(RECORDED_AT), CONTAINER_ID)` when `RAW.SENSOR_READINGS` exceeds `1 GB`.
