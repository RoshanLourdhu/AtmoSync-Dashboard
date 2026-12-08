# AtmoSync — Internship Final-Review Viva Questions & Answers (32 Q&As)

All answers reflect the verified implementation in `D:\Infotach Internship\Project-1-AtmoSync`.

---

### Project Objectives & Architecture
1. **What is the core objective of AtmoSync?**  
   To monitor refrigerated produce containers (`C001` Avocados, `C002` Mangoes, `C003` Bananas), validate 7-field telemetry events via Kafka and JSON Schema, persist raw data into Snowflake, compute rolling spoilage risk and simulated market rerouting options in dbt, and expose insights through a React Command Centre and Apache Superset.
2. **Why is the project called "Micro-Climate Arbitrage Analytics"?**  
   Because it combines container micro-climate telemetry (temperature, humidity, vibration) with simulated destination market economics so at-risk cargo can be evaluated for rerouting to closer, feasible markets before spoilage causes total loss.
3. **What is real vs. simulated in AtmoSync?**  
   *Real:* Kafka broker, Snowflake warehouse (`ATMOSYNC_DB`), dbt transformations, FastAPI REST API, OSRM road geometry, React/Three.js/MapLibre UI, and Apache Superset. *Simulated:* Sensor telemetry generator, market prices, shipment weights, distances, traffic delays, fuel/toll estimates (`SIMULATED_REFERENCE_DATA`), and heuristic spoilage decay. There is no live GPS or live external price feed.

### Kafka Streaming, Producer & Consumer
4. **How is the Kafka topic partitioned and why?**  
   Topic `container-sensor-data` has **3 partitions** and messages are keyed by `container_id` (`C001`, `C002`, `C003`), ensuring per-container ordering while enabling parallel partition distribution.
5. **How does the Kafka producer ensure reliable delivery?**  
   `streaming/producer/producer.py` validates events before publishing, attaches delivery callbacks to track `produced`/`delivered`/`failed` counts, performs bounded retries on `BufferError`, and flushes cleanly on shutdown.
6. **How does the Kafka consumer prevent data loss on Snowflake failures?**  
   `streaming/consumer/consumer.py` disables auto-commit logic in favor of manual offset commits **only after** `Snowflake` batch insertion succeeds. If Snowflake fails, offsets are not committed and the batch is retried.
7. **How does the consumer handle malformed or legacy payloads?**  
   Every message is validated against `shared/schemas/sensor_reading.schema.json` using Draft 2020-12 JSON Schema. Invalid payloads are logged/quarantined safely without crashing valid records in the batch.

### JSON Schema Validation
8. **What are the 7 canonical fields in the sensor event schema?**  
   `container_id` (string), `shipment_id` (string), `commodity` (string), `temperature` (number), `humidity` (number), `vibration` (number), and `timestamp` (RFC 3339 UTC string). No GPS fields exist in the Kafka schema.
9. **Why keep GPS fields out of the Kafka sensor schema?**  
   To preserve strict data-contract alignment across producer, consumer, Snowflake RAW, and dbt staging (`shared/schemas/sensor_reading.schema.json`). Route geometry is handled separately in the FastAPI routing layer via OSRM.

### Snowflake Storage
10. **How is telemetry stored in `ATMOSYNC_DB.RAW.SENSOR_READINGS`?**  
    Each row stores the raw JSON payload in a Snowflake `VARIANT` column (`RAW_PAYLOAD`) along with Kafka metadata (`KAFKA_TOPIC`, `KAFKA_PARTITION`, `KAFKA_OFFSET`) and `INGESTED_AT`.
11. **How does batch ingestion achieve atomicity in Snowflake?**  
    `snowflake/ingestion.py` executes an atomic multi-row `INSERT ... SELECT PARSE_JSON(...) FROM VALUES ...` inside a transaction that commits on success and rolls back on failure.
12. **What schemas exist in `ATMOSYNC_DB`?**  
    `RAW` (raw JSON events), `ANALYTICS_STAGING` (`stg_sensor_readings` view), and `ANALYTICS_MARTS` (`fct_sensor_data_quality`, `fct_spoilage_risk`, `fct_route_market_options`, `fct_arbitrage_opportunities`).

### dbt Transformations & Testing
13. **Why is `fct_spoilage_risk` materialized as an incremental model?**  
    Because sensor readings grow continuously; `fct_spoilage_risk` uses `materialized='incremental'` with `unique_key=['container_id', 'recorded_at']`, `incremental_strategy='merge'`, and a 1-hour `ingested_at` lookback window so new rows are merged efficiently without full table rebuilds.
14. **How does `scripts/run_dbt_scheduler.py` avoid overlapping runs?**  
    It executes `dbt run` sequentially in a loop at a configurable interval (60s in Docker) and waits for each subprocess to finish before scheduling the next cycle.
15. **What do the 86 dbt tests validate?**  
    `not_null`, `unique`, and `accepted_values` constraints across `stg_sensor_readings`, `mock_market_routes`, and all 4 marts (including valid `risk_level`, `financial_opportunity_status`, `data_source_label`, and binary quality flags).

### Spoilage Risk, Arbitrage & Route Recommendations
16. **Why use a 6-reading rolling window in `fct_spoilage_risk` instead of single readings?**  
    Using `ROWS BETWEEN 5 PRECEDING AND CURRENT ROW` prevents transient single-reading spikes from triggering false rerouting and captures sustained thermal/humidity/vibration exposure.
17. **What are the commodity temperature thresholds and baseline shelf lives?**  
    `Avocados`: `8.0°C` / `72h`; `Mangoes`: `10.5°C` / `96h`; `Bananas`: `15.0°C` / `120h`.
18. **How is the composite `spoilage_score` calculated?**  
    Weighted heuristic: `0.6 * Temp_Factor + 0.3 * Humidity_Factor + 0.1 * Vibration_Factor`.
19. **What is the mandatory route feasibility rule in `fct_route_market_options` / `fct_arbitrage_opportunities`?**  
    A route is feasible only if `estimated_time_to_spoilage_hours > transit_hours + 4.0` (4.0-hour safety margin). Infeasible routes are never recommended, even if they have higher gross revenue.
20. **What happens if no destination route is feasible?**  
    `fct_arbitrage_opportunities` outputs `NO_FEASIBLE_ROUTE_LIQUIDATE_LOCALLY` and `LOCAL_LIQUIDATION_REQUIRED`.

### React, 3D Tracking & MapLibre
21. **How is the React frontend structured and connected to FastAPI?**  
    Built with React, TypeScript, and Vite (`frontend/`), featuring 8 pages routed via React Router. Vite proxies `/api/*` requests to `http://fastapi:8000` (inside Docker) or `http://127.0.0.1:8000`.
22. **What 3D truck model is used and how is it rendered?**  
    The supplied `reefer-semi.glb` (8.05 MB, CC BY 4.0 license) served from `frontend/public/models/reefer-semi.glb` and loaded with `useGLTF` from `@react-three/drei` inside React Three Fiber (`TruckScene3D.tsx`).
23. **How does MapLibre render road routes without GPS fields in Kafka?**  
    `backend/app/services/routing_provider.py` fetches real road geometry from OSRM (OpenStreetMap, with local JSON cache fallback `osrm_route_cache.json`) for Hosur → Bengaluru/Chennai/Hyderabad/Mumbai, and `Tracking3DPage.tsx` animates a simulated truck along the polyline with `Follow Truck` / `Free Explore`, `Fit Route`, and `Forward` / `Reverse` controls.

### Superset & Data Quality
24. **How is Apache Superset integrated into AtmoSync?**  
    Superset `6.1.0` runs in Docker (`dashboard-superset-1` on `:8088` with PostgreSQL and Redis), hosts Dashboard `ID=1` (5 datasets, 12 charts/KPIs, 10 native filters, 30s auto-refresh), and is monitored by FastAPI `/api/superset/health` and linked from `/analytics`.
25. **What does the Data Quality page validate?**  
    11 Snowflake quality flags (`fct_sensor_data_quality`), 7-field JSON Schema compliance, Superset YAML config validation (`datasets_and_charts.yaml`), hourly pass/issue trends, and JSON quality report export.

### Performance Optimization & Testing
26. **What caused the slow `/api/overview` latency (`7.66s`–`52.7s`) in Phase 7?**  
    `SnowflakeRepository._query()` opened and closed a fresh Snowflake HTTPS session (`~1.3s` login + `~0.3s` logout) on every SQL query, and `get_overview()` ran 3 data-quality queries even though it only needed `pass_rate_pct`.
27. **How did Phase 8A optimize this without sacrificing data freshness?**  
    Added `threading.local()` Snowflake connection reuse in `SnowflakeRepository` (with automatic single retry on stale sessions) and `include_details=False` on `get_overview()`, reducing `/api/overview` from `7.662s` to `0.626s` (**12.2× faster**) and cutting Snowflake logins from `14` (across 6 calls) to `2` total across ~30+ queries.
28. **Why is `threading.local()` safe for concurrent FastAPI requests?**  
    FastAPI runs synchronous `def` routes in AnyIO's worker threadpool; each thread owns its own isolated Snowflake connection, so concurrent threads never share mutable DB session state.
29. **What bug did Phase 7 visual QA catch in `snowflake_repo.py`?**  
    `get_container_sensors`, `get_container_risk_history`, and the quality trend query used `ORDER BY ... ASC LIMIT ...`, returning old historical rows instead of the latest live readings. Fixed to `ORDER BY ... DESC LIMIT ...` reversed in Python (`[::-1]`), with a regression test added.
30. **Why do Python, dbt, and Vite run inside Linux Docker containers on Windows?**  
    Windows Smart App Control (`VerifiedAndReputablePolicyState = 1`) blocked 4 unsigned Windows native binaries (`dbt.exe`, `sf_core_python`, `cimpl`, `rollup.win32-x64-msvc.node`). Containerizing them in Linux Docker (`docker-compose.linux.yml`) resolves the block without weakening Windows security.

### Limitations & Future Improvements
31. **What are the main limitations of the current system?**  
    Simulated telemetry and market reference data (`SIMULATED_REFERENCE_DATA`), no live GPS or external price APIs, heuristic (uncalibrated) spoilage model, OSRM public demo server dependency, and internship-demo scope (not production-hardened).
32. **What would be required to make AtmoSync production-ready?**  
    Real IoT/GPS telematics ingestion, live wholesale market price APIs, scientifically calibrated spoilage models, self-hosted OSRM, secrets management/SSO, and Snowflake clustering keys (`CLUSTER BY`) as data grows past 1 GB.
