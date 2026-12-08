# AtmoSync — Live Internship Demonstration Script (7–10 Minutes)

**Presenter:** Roshan  
**Project:** AtmoSync — Micro-Climate Arbitrage Analytics  
**Runtime:** Linux Docker Stack (`scripts/start_atmosync_linux.ps1`)

---

## Pre-Demo Check (1 Minute Before Presentation)
- Ensure Docker Desktop is running in Linux container mode.
- Open PowerShell at `D:\Infotach Internship\Project-1-AtmoSync`.
- Have Microsoft Edge open with tabs ready (or ready to open):
  - `http://127.0.0.1:5173/` (React Command Centre)
  - `http://localhost:8088/superset/dashboard/1/` (Apache Superset — log in once beforehand)
  - `http://127.0.0.1:8000/docs` (FastAPI Swagger UI, optional)

---

## 1. Introduction (0:00 – 0:45)
**What to say:**
> "Hello everyone. Today I am presenting **AtmoSync — Micro-Climate Arbitrage Analytics**, an end-to-end cold-chain data engineering and operational intelligence platform. It monitors refrigerated produce containers—carrying Avocados, Mangoes, and Bananas—streams telemetry through Apache Kafka into Snowflake, models spoilage risk and rerouting feasibility in dbt, and visualizes live operations in a React 3D Command Centre and Apache Superset."

---

## 2. Explaining the Business Problem (0:45 – 1:30)
**What to say:**
> "In perishable cold-chain logistics, temperature excursions, high humidity, and road vibration reduce shelf life during transit. Traditional monitoring only raises static alerts without answering the operational question: *Can this shipment still reach its planned market safely, or should it be rerouted to a closer market?* AtmoSync bridges sensor telemetry with simulated market economics and a strict 4.0-hour safety margin."
> *(Be explicit: sensor telemetry, market prices, distances, and route journeys are simulated for this internship demonstration—there is no live GPS or external price API.)*

---

## 3. Starting the Linux Docker Stack (1:30 – 2:30)
**Command to run in PowerShell:**
```powershell
cd "D:\Infotach Internship\Project-1-AtmoSync"
.\scripts\start_atmosync_linux.ps1
```
**What to say:**
> "Because Windows Smart App Control blocks four unsigned native binaries (`dbt.exe`, Snowflake's `sf_core_python`, `confluent_kafka`'s `cimpl`, and Rollup's native Node binary), I containerized the Python pipeline, FastAPI, dbt scheduler, and React/Vite frontend in Linux Docker containers alongside Kafka and Superset. This single command starts the entire 9-container stack and verifies `/api/health` and `:5173`."

---

## 4. Demonstrating Live Sensor Ingestion (2:30 – 3:30)
**Commands to run (optional terminal view) or show on System Operations:**
```powershell
docker logs atmosync-simulator --tail 6
docker logs atmosync-consumer --tail 6
```
**What to say:**
> "Here we see the Python simulator publishing 3-container batches (`C001`, `C002`, `C003`) every 5 seconds to Kafka topic `container-sensor-data` across 3 partitions. The Kafka consumer validates every message against our 7-field JSON Schema, inserts batches atomically into `ATMOSYNC_DB.RAW.SENSOR_READINGS`, and commits Kafka offsets only after Snowflake persistence succeeds."

Open `http://127.0.0.1:5173/operations` to show all 10 service cards (`Docker Engine`, `Kafka Broker`, `Kafka Topic`, `Sensor Simulator`, `Kafka Consumer`, `Snowflake`, `dbt Analytics Scheduler`, `FastAPI Backend`, `Apache Superset`, `React Frontend`) reporting `LIVE` with sub-10s data freshness.

---

## 5. Demonstrating the React Overview (3:30 – 4:30)
**URL:** `http://127.0.0.1:5173/`  
**What to say:**
> "On the Overview page, FastAPI serves live Snowflake metrics in under a second thanks to thread-local Snowflake connection reuse. We see 3 monitored containers, total ingested readings (`27,500+`), data quality pass rate, active warning/critical alerts, and an explicit banner noting that market prices and distances are simulated reference data."

---

## 6. Demonstrating Spoilage Intelligence (4:30 – 5:30)
**URL:** `http://127.0.0.1:5173/spoilage`  
**What to say:**
> "Switching to Spoilage Intelligence, dbt evaluates a rolling 6-reading window—not a single noisy reading—against commodity thresholds (`Avocados: 8.0°C`, `Mangoes: 10.5°C`, `Bananas: 15.0°C`). It computes a weighted composite spoilage score (`0.6*Temp + 0.3*Humidity + 0.1*Vibration`) and heuristic Estimated Time-to-Spoilage (TTS) in hours. Let's switch between containers to inspect live `2026-12-04` / `2026-12-08` readings."

---

## 7. Demonstrating Route Intelligence & Arbitrage (5:30 – 6:30)
**URL:** `http://127.0.0.1:5173/routes`  
**What to say:**
> "Route Intelligence compares the baseline Mumbai destination against Bengaluru, Chennai, and Hyderabad. It enforces a strict 4.0-hour safety margin (`TTS > transit_hours + 4.0h`)—infeasible routes are never recommended. For example, when Bananas (`C003`) enter WARNING risk, rerouting to Chennai preserves safety margin and yields `+₹3,000` simulated net benefit."
- Click **Feasible** / **Profitable** / **All Markets** filters.
- Click **Inspect Chennai on 3D Map** (or **Inspect ... on 3D Map**) to deep-link directly into `/tracking`.

---

## 8. Demonstrating the 3D Truck & MapLibre Route (6:30 – 8:00)
**URL:** `http://127.0.0.1:5173/tracking`  
**What to say:**
> "Here is the 3D Shipment Tracking view—explicitly labeled `SIMULATED JOURNEY — NO LIVE GPS`. On the left, MapLibre renders real OpenStreetMap road geometry from OSRM with dashed alternative routes and toll markers. On the right, React Three Fiber renders the supplied `reefer-semi.glb` refrigerated truck."
- Click **Start Navigation** → point out `Route Progress`, live `Simulation Speed`, and the turn-by-turn instruction banner.
- Toggle **Follow Truck / Free Explore**, click **Fit Route**, and toggle **Forward / Reverse**.
- Orbit the 3D truck (`Inspect 360°`) and click **Reset Camera**.

---

## 9. Demonstrating Data Quality (8:00 – 8:45)
**URL:** `http://127.0.0.1:5173/data-quality`  
**What to say:**
> "Data Quality displays the 7-field JSON Schema validation status, Superset YAML config validation (`4/4` datasets, `15/15` charts, `4/4` filters), 11-flag dbt quality profiling, hourly quality trend chart, and the JSON quality report with a Download JSON Report button."

---

## 10. Demonstrating Superset Analytics (8:45 – 9:30)
**URL:** `http://127.0.0.1:5173/analytics` → click **Launch Superset Dashboard** (`http://localhost:8088/superset/dashboard/1/`)  
**What to say:**
> "Finally, for deep historical BI slicing, Apache Superset Dashboard ID 1 connects directly to Snowflake with 5 datasets, 12 charts/KPIs, 10 scoped native filters, and 30-second auto-refresh."

---

## 11. Conclusion (9:30 – 10:00)
**What to say:**
> "To summarize, AtmoSync demonstrates a complete streaming-to-BI cold-chain architecture—Kafka, Snowflake, dbt, FastAPI, React 3D/MapLibre, and Superset—verified with 99 passing Python tests, 86 passing dbt tests, and sub-second warm API responses. Thank you, and I welcome your questions."
