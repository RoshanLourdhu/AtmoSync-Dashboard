# AtmoSync — Windows Setup, Startup & Mid-Review Demo Guide

## 1. Windows Setup Guide
1. **Prerequisites:** Docker Desktop running, Python `3.11+` installed, `.venv` created at `D:\Infotach Internship\Project-1-AtmoSync\.venv`.
2. **Environment Files:**
   - Ensure root `.env` exists (copied from `.env.example`) with Kafka and Snowflake credentials (`SNOWFLAKE_SCHEMA=RAW` for ingestion).
   - Ensure `dashboard/.env` exists (copied from `dashboard/.env.example`) for Superset/PostgreSQL/Redis.
   - Ensure `dbt_analytics/profiles.yml` exists (copied from `dbt_analytics/profiles.yml.example`, which defaults `DBT_TARGET_SCHEMA` to `ANALYTICS`).
3. **Start Docker Services:**
   ```powershell
   Set-Location "D:\Infotach Internship\Project-1-AtmoSync"
   docker compose -f docker-compose.kafka.yml up -d
   docker compose -f dashboard\docker-compose.yml up -d
   docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
   ```

---

## 2. Step-by-Step Startup & Shutdown Guide

### Startup (3 Terminals + Browser)
- **Terminal 1 — Kafka-to-Snowflake Consumer:**
  ```powershell
  Set-Location "D:\Infotach Internship\Project-1-AtmoSync"
  .\.venv\Scripts\python.exe -m streaming.consumer.consumer
  ```
- **Terminal 2 — Continuous IoT Sensor Simulator (5s interval):**
  ```powershell
  Set-Location "D:\Infotach Internship\Project-1-AtmoSync"
  .\.venv\Scripts\python.exe -m sensor_simulator.simulator --interval 5.0
  ```
- **Terminal 3 — Automated dbt Scheduler (60s interval, `ANALYTICS` schema):**
  ```powershell
  Set-Location "D:\Infotach Internship\Project-1-AtmoSync"
  .\.venv\Scripts\python.exe scripts\run_dbt_scheduler.py --interval 60.0
  ```
- **Browser — Apache Superset Dashboard:**
  Open `http://localhost:8088/superset/dashboard/1/` (login `admin` / `admin` if prompted).

### Shutdown (Graceful Order)
1. Press `Ctrl+C` in **Terminal 2** (stops simulator and flushes Kafka producer).
2. Press `Ctrl+C` in **Terminal 1** (commits final batch, closes Kafka consumer & Snowflake connection).
3. Press `Ctrl+C` in **Terminal 3** (exits dbt scheduler after current run completes).
4. *(Optional)* Stop Docker containers without deleting volumes:
   ```powershell
   docker compose -f dashboard\docker-compose.yml down
   docker compose -f docker-compose.kafka.yml down
   ```

---

## 3. Sample Verification Commands & Expected Outputs
- **Kafka lag check:**
  ```powershell
  docker exec atmosync-kafka /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --group atmosync-sensor-consumer --describe
  ```
  Expected: `LAG = 0` across partitions `0`, `1`, `2`.
- **Pipeline smoke test:**
  ```powershell
  .\.venv\Scripts\python.exe scripts\smoke_test_pipeline_e2e.py --mode simulation
  ```
  Expected: `Overall Status: PASSED`, `Stages Passed: 10 / 10`.
- **dbt verification:**
  ```powershell
  Set-Location "D:\Infotach Internship\Project-1-AtmoSync\dbt_analytics"
  ..\.venv\Scripts\dbt.exe test --profiles-dir .
  ```
  Expected: `Done. PASS=86 WARN=0 ERROR=0`.

---

## 4. Mid-Review Demonstration Checklist (12-Step Flow)
- [ ] **1. Docker Services:** `docker ps` shows `atmosync-kafka`, `dashboard-superset-1`, `dashboard-postgres-1`, `dashboard-redis-1` healthy.
- [ ] **2. Consumer Started:** Terminal 1 subscribed to `container-sensor-data`.
- [ ] **3. Simulator Started:** Terminal 2 emitting 7-field JSON events every `5s`.
- [ ] **4. Events Generated:** Show `produced`/`delivered` logs in Terminal 2.
- [ ] **5. Kafka Consumed:** Show batch validation + Snowflake insert + offset commit logs in Terminal 1.
- [ ] **6. Snowflake Landing:** Query `SELECT COUNT(*), MAX(INGESTED_AT) FROM ATMOSYNC_DB.RAW.SENSOR_READINGS;` in Superset SQL Lab.
- [ ] **7. dbt Scheduler:** Show Terminal 3 `dbt cycle ... status=SUCCESS` updating `ANALYTICS_MARTS`.
- [ ] **8. Spoilage & Arbitrage Outputs:** Query `ANALYTICS_MARTS.FCT_ARBITRAGE_OPPORTUNITIES` in SQL Lab.
- [ ] **9. Open Superset:** Navigate to `http://localhost:8088/superset/dashboard/1/`.
- [ ] **10. Sections A–D:** Walk through KPIs, Temperature/Humidity/Vibration trends, Spoilage/DQ donuts, and Arbitrage table; test `Container ID` / `Risk Level` filters.
- [ ] **11. Section E (Route Feasibility & Financial Intelligence):** Show `Total Net Arbitrage Benefit (Simulated)`, `Estimated Time to Spoilage by Container`, `Feasible vs Infeasible Routes`, and `Destination Market Net Revenue Comparison` (note `SIMULATED_REFERENCE_DATA`).
- [ ] **12. Critical Container Alerting:** Run quick console alert demo:
  ```powershell
  .\.venv\Scripts\python.exe -c "from shared.alerting import CriticalAlertManager, ConsoleAlertNotifier; m=CriticalAlertManager(ConsoleAlertNotifier()); print(m.evaluate_records([{'CONTAINER_ID':'C003','SHIPMENT_ID':'SHIP-1003','COMMODITY':'Bananas','RISK_LEVEL':'CRITICAL','RECORDED_AT':'2026-11-30T10:37:46Z','RECOMMENDED_DESTINATION':'Chennai'}]))"
  ```

---

## 5. Spoken Demonstration Script (5–7 Minutes)
1. **Intro (30s):** *"AtmoSync monitors micro-climate conditions inside refrigerated agricultural containers (`Avocados`, `Mangoes`, `Bananas`) to detect spoilage risk early and recommend feasible, profitable rerouting."*
2. **Streaming & Validation (90s):** *"Here in Docker we have Kafka and Superset running. Terminal 2 runs our continuous 5-second IoT simulator emitting our strict 7-field JSON contract. Terminal 1 runs our Kafka consumer, which validates every payload, isolates poison pills, inserts batches into Snowflake `RAW.SENSOR_READINGS`, and commits Kafka offsets only after Snowflake succeeds."*
3. **Snowflake & dbt (90s):** *"In Terminal 3, our automated dbt scheduler transforms `RAW` into `ANALYTICS_STAGING` and `ANALYTICS_MARTS`. `fct_spoilage_risk` uses a rolling 6-reading window to estimate remaining time-to-spoilage, and `fct_route_market_options` / `fct_arbitrage_opportunities` evaluate transit feasibility with a 4-hour safety margin against simulated market routes (`SIMULATED_REFERENCE_DATA`)."*
4. **Superset Dashboard (90s):** *"In Superset Dashboard 1—configured with a light theme, 10 scoped native filters, and 30-second auto-refresh—Sections A–D show live container counts, environmental trends, data quality, and risk distribution. Section E highlights `C003` (`Bananas`, `CRITICAL`), where rerouting to `Chennai` (`7h` transit) is feasible and yields a simulated `+3,000` net benefit over the baseline."*
5. **Alerting & Roadmap (30s):** *"Finally, our `CriticalAlertManager` triggers deduplicated alerts for `CRITICAL` containers via console today and supports Slack/SMTP via environment variables in Phase 2 alongside live market price and GPS feeds."*
