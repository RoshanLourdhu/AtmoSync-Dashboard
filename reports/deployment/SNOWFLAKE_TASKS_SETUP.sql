-- =============================================================================
-- AtmoSync — Phase 3 Snowflake Scheduled Analytics Refresh Task
-- File: reports/deployment/SNOWFLAKE_TASKS_SETUP.sql
-- Purpose: Automatically refresh ANALYTICS_MARTS tables on a conservative
--          schedule after Cloudflare Worker inserts into RAW.SENSOR_READINGS.
--
-- Materialization & DAG Notes:
--   - ANALYTICS_STAGING.STG_SENSOR_READINGS is a VIEW (auto-updates live).
--   - ANALYTICS_MARTS.FCT_SENSOR_DATA_QUALITY is a TRANSIENT TABLE.
--   - ANALYTICS_MARTS.FCT_SPOILAGE_RISK is an INCREMENTAL TRANSIENT TABLE (MERGE).
--   - ANALYTICS_MARTS.FCT_ROUTE_MARKET_OPTIONS is a TRANSIENT TABLE.
--   - ANALYTICS_MARTS.FCT_ARBITRAGE_OPPORTUNITIES is a TRANSIENT TABLE.
--
-- Execution: Run as ACCOUNTADMIN in Snowsight Worksheet.
-- =============================================================================

USE ROLE ACCOUNTADMIN;
USE WAREHOUSE ATMOSYNC_WH;
USE DATABASE ATMOSYNC_DB;
USE SCHEMA ANALYTICS_MARTS;

-- Ensure conservative auto-suspend on X-Small warehouse
ALTER WAREHOUSE ATMOSYNC_WH SET
    WAREHOUSE_SIZE = 'XSMALL'
    AUTO_SUSPEND = 60
    AUTO_RESUME = TRUE;

-- Grant task execution privilege to ATMOSYNC_INGEST_ROLE (which owns all 4 mart tables)
GRANT ROLE ATMOSYNC_INGEST_ROLE TO ROLE ACCOUNTADMIN;
GRANT EXECUTE TASK ON ACCOUNT TO ROLE ATMOSYNC_INGEST_ROLE;
GRANT CREATE TASK ON SCHEMA ATMOSYNC_DB.ANALYTICS_MARTS TO ROLE ATMOSYNC_INGEST_ROLE;

-- Remove any prior ACCOUNTADMIN-owned task (does not touch tables or data)
DROP TASK IF EXISTS ATMOSYNC_DB.ANALYTICS_MARTS.TASK_REFRESH_ANALYTICS_MARTS;

-- Switch to ATMOSYNC_INGEST_ROLE so the task executes as the mart table owner
USE ROLE ATMOSYNC_INGEST_ROLE;
USE WAREHOUSE ATMOSYNC_WH;
USE DATABASE ATMOSYNC_DB;
USE SCHEMA ANALYTICS_MARTS;

-- Single consolidated task runs all 4 marts back-to-back inside one 60s
-- warehouse resume window (minimizes free-trial credit consumption).
-- Schedule: 5 and 35 minutes past each hour (5 min after */30 Cloudflare Cron).
CREATE OR REPLACE TASK ATMOSYNC_DB.ANALYTICS_MARTS.TASK_REFRESH_ANALYTICS_MARTS
    WAREHOUSE = ATMOSYNC_WH
    SCHEDULE = 'USING CRON 5,35 * * * * UTC'
    COMMENT = 'Refreshes AtmoSync ANALYTICS_MARTS in DAG order after scheduled RAW ingestion'
AS
BEGIN
    -- 1. Data Quality Mart
    CREATE OR REPLACE TRANSIENT TABLE ATMOSYNC_DB.ANALYTICS_MARTS.FCT_SENSOR_DATA_QUALITY AS (
/*
    AtmoSync Sensor Data Quality & Audit Mart (fct_sensor_data_quality)

    Purpose:
    Performs comprehensive data-quality profiling on raw IoT sensor telemetry
    ingested into ATMOSYNC_DB.RAW.SENSOR_READINGS before and alongside downstream consumption.

    Quality Dimensions Evaluated:
    1. Completeness: Presence of all 7 mandatory contract fields.
    2. Validity (Temperature): Bounds checking for physical impossibility (< -50C or > 60C)
       and refrigeration operational departures (< 0C or > 25C).
    3. Validity (Humidity): Physical bounds (0.0 <= humidity <= 100.0) and near-saturation alert (> 95.0%).
    4. Validity (Vibration): Non-negativity (vibration >= 0.0) and severe shock alerts (> 0.50g).
    5. Timeliness & Clock Drift: Missing or future timestamps (> 5 mins in future).
    6. Uniqueness & Deduplication: Duplicate record detection via (container_id, recorded_at).
    7. Commodity Validity: Checks against known perishable commodity registry.

    Classification Statuses:
    - PASS: All mandatory fields present, valid physical ranges, no duplicates, normal operational bounds.
    - WARNING: Structurally valid, but exhibits duplicates, near-saturation humidity, shock vibration, or operational departures.
    - FAIL: Missing mandatory fields, physically impossible values (< -50C or > 60C, humidity < 0 or > 100, vibration < 0), null timestamp.
*/

WITH raw_source AS (
    SELECT
        EVENT_PAYLOAD,
        INGESTED_AT,
        KAFKA_TOPIC,
        KAFKA_PARTITION,
        KAFKA_OFFSET
    FROM ATMOSYNC_DB.RAW.SENSOR_READINGS
),

extracted AS (
    SELECT
        -- Raw payload extraction
        EVENT_PAYLOAD:container_id::STRING          AS container_id,
        EVENT_PAYLOAD:shipment_id::STRING           AS shipment_id,
        EVENT_PAYLOAD:commodity::STRING             AS commodity,
        EVENT_PAYLOAD:temperature::FLOAT            AS temperature,
        EVENT_PAYLOAD:humidity::FLOAT               AS humidity,
        EVENT_PAYLOAD:vibration::FLOAT              AS vibration,
        EVENT_PAYLOAD:timestamp::TIMESTAMP_TZ       AS recorded_at,

        -- Ingestion audit coordinates
        KAFKA_TOPIC                                 AS kafka_topic,
        KAFKA_PARTITION                             AS kafka_partition,
        KAFKA_OFFSET                                AS kafka_offset,
        INGESTED_AT                                 AS ingested_at
    FROM raw_source
),

ranked_records AS (
    SELECT
        *,
        ROW_NUMBER() OVER (
            PARTITION BY container_id, recorded_at
            ORDER BY ingested_at DESC, kafka_offset DESC
        ) AS duplicate_occurrence_rank
    FROM extracted
),

anomaly_evaluated AS (
    SELECT
        container_id,
        shipment_id,
        commodity,
        temperature,
        humidity,
        vibration,
        recorded_at,
        kafka_topic,
        kafka_partition,
        kafka_offset,
        ingested_at,
        duplicate_occurrence_rank,

        -- 1. Missing Required Fields (Fatal)
        CASE
            WHEN container_id IS NULL OR TRIM(container_id) = ''
              OR shipment_id IS NULL OR TRIM(shipment_id) = ''
              OR commodity IS NULL OR TRIM(commodity) = ''
              OR temperature IS NULL
              OR humidity IS NULL
              OR vibration IS NULL
              OR recorded_at IS NULL
            THEN 1 ELSE 0
        END AS is_missing_required_fields,

        -- 2. Temperature Checks
        CASE
            WHEN temperature IS NOT NULL AND (temperature < -50.0 OR temperature > 60.0)
            THEN 1 ELSE 0
        END AS is_temperature_physically_impossible,

        CASE
            WHEN temperature IS NOT NULL AND (temperature < 0.0 OR temperature > 25.0)
            THEN 1 ELSE 0
        END AS is_temperature_operational_anomaly,

        -- 3. Humidity Checks
        CASE
            WHEN humidity IS NOT NULL AND (humidity < 0.0 OR humidity > 100.0)
            THEN 1 ELSE 0
        END AS is_humidity_out_of_bounds,

        CASE
            WHEN humidity IS NOT NULL AND humidity > 95.0
            THEN 1 ELSE 0
        END AS is_humidity_near_saturation,

        -- 4. Vibration Checks
        CASE
            WHEN vibration IS NOT NULL AND vibration < 0.0
            THEN 1 ELSE 0
        END AS is_vibration_negative,

        CASE
            WHEN vibration IS NOT NULL AND vibration > 0.50
            THEN 1 ELSE 0
        END AS is_vibration_shock_alert,

        -- 5. Timestamp Checks
        CASE
            WHEN recorded_at IS NULL THEN 1 ELSE 0
        END AS is_timestamp_missing,

        CASE
            WHEN recorded_at IS NOT NULL AND recorded_at > DATEADD('minute', 5, CURRENT_TIMESTAMP())
            THEN 1 ELSE 0
        END AS is_timestamp_future,

        -- 6. Duplicate Event Check
        CASE
            WHEN duplicate_occurrence_rank > 1 THEN 1 ELSE 0
        END AS is_duplicate_event,

        -- 7. Commodity Validity Check
        CASE
            WHEN commodity IS NOT NULL AND commodity NOT IN ('Avocados', 'Mangoes', 'Bananas')
            THEN 1 ELSE 0
        END AS is_unknown_commodity

    FROM ranked_records
),

classified AS (
    SELECT
        container_id,
        shipment_id,
        commodity,
        temperature,
        humidity,
        vibration,
        recorded_at,
        kafka_topic,
        kafka_partition,
        kafka_offset,
        ingested_at,
        duplicate_occurrence_rank,

        -- Detailed boolean validation flags
        is_missing_required_fields,
        is_temperature_physically_impossible,
        is_temperature_operational_anomaly,
        is_humidity_out_of_bounds,
        is_humidity_near_saturation,
        is_vibration_negative,
        is_vibration_shock_alert,
        is_timestamp_missing,
        is_timestamp_future,
        is_duplicate_event,
        is_unknown_commodity,

        -- Data Quality Status Classification
        CASE
            WHEN is_missing_required_fields = 1
              OR is_temperature_physically_impossible = 1
              OR is_humidity_out_of_bounds = 1
              OR is_vibration_negative = 1
              OR is_timestamp_missing = 1
            THEN 'FAIL'

            WHEN is_duplicate_event = 1
              OR is_timestamp_future = 1
              OR is_temperature_operational_anomaly = 1
              OR is_humidity_near_saturation = 1
              OR is_vibration_shock_alert = 1
              OR is_unknown_commodity = 1
            THEN 'WARNING'

            ELSE 'PASS'
        END AS quality_status,

        -- Descriptive issue reason concatenation for operational investigation
        TRIM(
            CONCAT(
                CASE WHEN is_missing_required_fields = 1 THEN 'MISSING_REQUIRED_FIELDS; ' ELSE '' END,
                CASE WHEN is_temperature_physically_impossible = 1 THEN 'TEMPERATURE_PHYSICALLY_IMPOSSIBLE; ' ELSE '' END,
                CASE WHEN is_humidity_out_of_bounds = 1 THEN 'HUMIDITY_OUT_OF_BOUNDS; ' ELSE '' END,
                CASE WHEN is_vibration_negative = 1 THEN 'VIBRATION_NEGATIVE; ' ELSE '' END,
                CASE WHEN is_timestamp_missing = 1 THEN 'TIMESTAMP_MISSING; ' ELSE '' END,
                CASE WHEN is_timestamp_future = 1 THEN 'TIMESTAMP_IN_FUTURE; ' ELSE '' END,
                CASE WHEN is_duplicate_event = 1 THEN 'DUPLICATE_EVENT; ' ELSE '' END,
                CASE WHEN is_temperature_operational_anomaly = 1 AND is_temperature_physically_impossible = 0 THEN 'TEMPERATURE_OPERATIONAL_ANOMALY; ' ELSE '' END,
                CASE WHEN is_humidity_near_saturation = 1 AND is_humidity_out_of_bounds = 0 THEN 'HUMIDITY_NEAR_SATURATION; ' ELSE '' END,
                CASE WHEN is_vibration_shock_alert = 1 AND is_vibration_negative = 0 THEN 'VIBRATION_SHOCK_ALERT; ' ELSE '' END,
                CASE WHEN is_unknown_commodity = 1 THEN 'UNKNOWN_COMMODITY; ' ELSE '' END
            ),
            '; '
        ) AS quality_issue_reasons

    FROM anomaly_evaluated
)

SELECT * FROM classified
    );

    -- 2. Spoilage Risk Incremental Merge (matches dbt incremental strategy)
    MERGE INTO ATMOSYNC_DB.ANALYTICS_MARTS.FCT_SPOILAGE_RISK AS DEST
    USING (
/*
    AtmoSync Container Spoilage Risk & Time-to-Spoilage Analytical Mart

    Methodology (Simulated Heuristic Model – Not Scientifically Calibrated):
    - Uses a rolling 6-reading window per container (not a single isolated reading)
      to evaluate sustained temperature, humidity, and vibration exposure.
    - Commodity baseline shelf life (hours): Avocados=72, Mangoes=96, Bananas=120.
    - Composite Spoilage Score: 0.6 * Temp + 0.3 * Humidity + 0.1 * Vibration.
    - Estimated Time to Spoilage (hours):
        baseline_shelf_life_hours / combined_decay_rate * (1 - LEAST(0.75, spoilage_score * 0.65))
*/

WITH sensor_readings AS (
    SELECT * FROM ATMOSYNC_DB.ANALYTICS_STAGING.stg_sensor_readings
    
    WHERE ingested_at >= (
        SELECT COALESCE(DATEADD(hour, -1, MAX(ingested_at)), '1900-01-01'::TIMESTAMP_TZ)
        FROM ATMOSYNC_DB.ANALYTICS_MARTS.fct_spoilage_risk
    )
    
),

windowed_exposure AS (
    SELECT
        container_id,
        shipment_id,
        commodity,
        COALESCE(temperature, 0.0) AS temperature,
        COALESCE(humidity, 0.0) AS humidity,
        COALESCE(vibration, 0.0) AS vibration,
        recorded_at,
        ingested_at,

        AVG(COALESCE(temperature, 0.0)) OVER (
            PARTITION BY container_id
            ORDER BY recorded_at
            ROWS BETWEEN 5 PRECEDING AND CURRENT ROW
        ) AS rolling_avg_temp,

        AVG(COALESCE(humidity, 0.0)) OVER (
            PARTITION BY container_id
            ORDER BY recorded_at
            ROWS BETWEEN 5 PRECEDING AND CURRENT ROW
        ) AS rolling_avg_humidity,

        AVG(COALESCE(vibration, 0.0)) OVER (
            PARTITION BY container_id
            ORDER BY recorded_at
            ROWS BETWEEN 5 PRECEDING AND CURRENT ROW
        ) AS rolling_avg_vibration,

        COUNT(*) OVER (
            PARTITION BY container_id
            ORDER BY recorded_at
            ROWS BETWEEN 5 PRECEDING AND CURRENT ROW
        ) AS exposure_reading_count
    FROM sensor_readings
    WHERE recorded_at IS NOT NULL
),

risk_evaluated AS (
    SELECT
        container_id,
        shipment_id,
        commodity,
        temperature,
        humidity,
        vibration,
        recorded_at,
        ingested_at,
        ROUND(rolling_avg_temp, 2) AS rolling_avg_temp,
        ROUND(rolling_avg_humidity, 2) AS rolling_avg_humidity,
        ROUND(rolling_avg_vibration, 3) AS rolling_avg_vibration,
        exposure_reading_count,

        CASE
            WHEN commodity = 'Avocados' THEN 8.0
            WHEN commodity = 'Mangoes' THEN 10.5
            WHEN commodity = 'Bananas' THEN 15.0
            ELSE 10.0
        END AS temp_threshold_c,

        CASE
            WHEN commodity = 'Avocados' THEN 72.0
            WHEN commodity = 'Mangoes' THEN 96.0
            WHEN commodity = 'Bananas' THEN 120.0
            ELSE 72.0
        END AS baseline_shelf_life_hours,

        CASE
            WHEN temperature > (CASE
                WHEN commodity = 'Avocados' THEN 8.0
                WHEN commodity = 'Mangoes' THEN 10.5
                WHEN commodity = 'Bananas' THEN 15.0
                ELSE 10.0
            END) THEN 1
            ELSE 0
        END AS temp_risk_flag,

        CASE
            WHEN humidity > 85.0 THEN 1
            ELSE 0
        END AS hum_risk_flag,

        CASE
            WHEN vibration > 0.28 THEN 1
            ELSE 0
        END AS vib_risk_flag
    FROM windowed_exposure
),

exposure_factors AS (
    SELECT
        *,
        ROUND(
            (0.6 * temp_risk_flag) + (0.3 * hum_risk_flag) + (0.1 * vib_risk_flag),
            2
        ) AS spoilage_score,
        ROUND(
            1.0 + GREATEST(0.0, (rolling_avg_temp - temp_threshold_c) * 0.25),
            4
        ) AS temperature_exposure_factor,
        ROUND(
            1.0 + GREATEST(0.0, (rolling_avg_humidity - 85.0) * 0.04),
            4
        ) AS humidity_exposure_factor,
        ROUND(
            1.0 + GREATEST(0.0, (rolling_avg_vibration - 0.28) * 1.5),
            4
        ) AS vibration_exposure_factor
    FROM risk_evaluated
),

classified AS (
    SELECT
        *,
        CASE
            WHEN spoilage_score >= 0.70 THEN 'CRITICAL'
            WHEN spoilage_score >= 0.30 THEN 'WARNING'
            ELSE 'NORMAL'
        END AS risk_level,
        ROUND(
            GREATEST(
                0.5,
                (baseline_shelf_life_hours / NULLIF(temperature_exposure_factor * humidity_exposure_factor * vibration_exposure_factor, 0))
                * (1.0 - LEAST(0.75, spoilage_score * 0.65))
            ),
            2
        ) AS estimated_time_to_spoilage_hours
    FROM exposure_factors
)

SELECT
    *,
    ROUND(
        LEAST(100.0, (estimated_time_to_spoilage_hours / NULLIF(baseline_shelf_life_hours, 0)) * 100.0),
        1
    ) AS estimated_remaining_shelf_life
FROM classified
    ) AS SRC
    ON DEST.CONTAINER_ID = SRC.CONTAINER_ID
       AND DEST.RECORDED_AT = SRC.RECORDED_AT
    WHEN MATCHED THEN UPDATE SET
        DEST."CONTAINER_ID" = SRC."CONTAINER_ID",
        DEST."SHIPMENT_ID" = SRC."SHIPMENT_ID",
        DEST."COMMODITY" = SRC."COMMODITY",
        DEST."TEMPERATURE" = SRC."TEMPERATURE",
        DEST."HUMIDITY" = SRC."HUMIDITY",
        DEST."VIBRATION" = SRC."VIBRATION",
        DEST."RECORDED_AT" = SRC."RECORDED_AT",
        DEST."INGESTED_AT" = SRC."INGESTED_AT",
        DEST."ROLLING_AVG_TEMP" = SRC."ROLLING_AVG_TEMP",
        DEST."ROLLING_AVG_HUMIDITY" = SRC."ROLLING_AVG_HUMIDITY",
        DEST."ROLLING_AVG_VIBRATION" = SRC."ROLLING_AVG_VIBRATION",
        DEST."EXPOSURE_READING_COUNT" = SRC."EXPOSURE_READING_COUNT",
        DEST."TEMP_THRESHOLD_C" = SRC."TEMP_THRESHOLD_C",
        DEST."BASELINE_SHELF_LIFE_HOURS" = SRC."BASELINE_SHELF_LIFE_HOURS",
        DEST."TEMP_RISK_FLAG" = SRC."TEMP_RISK_FLAG",
        DEST."HUM_RISK_FLAG" = SRC."HUM_RISK_FLAG",
        DEST."VIB_RISK_FLAG" = SRC."VIB_RISK_FLAG",
        DEST."SPOILAGE_SCORE" = SRC."SPOILAGE_SCORE",
        DEST."TEMPERATURE_EXPOSURE_FACTOR" = SRC."TEMPERATURE_EXPOSURE_FACTOR",
        DEST."HUMIDITY_EXPOSURE_FACTOR" = SRC."HUMIDITY_EXPOSURE_FACTOR",
        DEST."VIBRATION_EXPOSURE_FACTOR" = SRC."VIBRATION_EXPOSURE_FACTOR",
        DEST."RISK_LEVEL" = SRC."RISK_LEVEL",
        DEST."ESTIMATED_TIME_TO_SPOILAGE_HOURS" = SRC."ESTIMATED_TIME_TO_SPOILAGE_HOURS",
        DEST."ESTIMATED_REMAINING_SHELF_LIFE" = SRC."ESTIMATED_REMAINING_SHELF_LIFE"
    WHEN NOT MATCHED THEN INSERT ("CONTAINER_ID", "SHIPMENT_ID", "COMMODITY", "TEMPERATURE", "HUMIDITY", "VIBRATION", "RECORDED_AT", "INGESTED_AT", "ROLLING_AVG_TEMP", "ROLLING_AVG_HUMIDITY", "ROLLING_AVG_VIBRATION", "EXPOSURE_READING_COUNT", "TEMP_THRESHOLD_C", "BASELINE_SHELF_LIFE_HOURS", "TEMP_RISK_FLAG", "HUM_RISK_FLAG", "VIB_RISK_FLAG", "SPOILAGE_SCORE", "TEMPERATURE_EXPOSURE_FACTOR", "HUMIDITY_EXPOSURE_FACTOR", "VIBRATION_EXPOSURE_FACTOR", "RISK_LEVEL", "ESTIMATED_TIME_TO_SPOILAGE_HOURS", "ESTIMATED_REMAINING_SHELF_LIFE")
    VALUES (SRC."CONTAINER_ID", SRC."SHIPMENT_ID", SRC."COMMODITY", SRC."TEMPERATURE", SRC."HUMIDITY", SRC."VIBRATION", SRC."RECORDED_AT", SRC."INGESTED_AT", SRC."ROLLING_AVG_TEMP", SRC."ROLLING_AVG_HUMIDITY", SRC."ROLLING_AVG_VIBRATION", SRC."EXPOSURE_READING_COUNT", SRC."TEMP_THRESHOLD_C", SRC."BASELINE_SHELF_LIFE_HOURS", SRC."TEMP_RISK_FLAG", SRC."HUM_RISK_FLAG", SRC."VIB_RISK_FLAG", SRC."SPOILAGE_SCORE", SRC."TEMPERATURE_EXPOSURE_FACTOR", SRC."HUMIDITY_EXPOSURE_FACTOR", SRC."VIBRATION_EXPOSURE_FACTOR", SRC."RISK_LEVEL", SRC."ESTIMATED_TIME_TO_SPOILAGE_HOURS", SRC."ESTIMATED_REMAINING_SHELF_LIFE");

    -- 3. Route Market Options Mart (depends on FCT_SPOILAGE_RISK + MOCK_MARKET_ROUTES)
    CREATE OR REPLACE TRANSIENT TABLE ATMOSYNC_DB.ANALYTICS_MARTS.FCT_ROUTE_MARKET_OPTIONS AS (
/*
    AtmoSync Route Feasibility & Market Arbitrage Matrix (fct_route_market_options)

    Evaluates every monitored container's latest spoilage state against all simulated
    destination market routes in `mock_market_routes` (SIMULATED_REFERENCE_DATA).
    Enforces a 4.0-hour safety margin before arrival:
        is_route_feasible = estimated_time_to_spoilage_hours > (transit_hours + 4.0)
*/

WITH latest_container_status AS (
    SELECT
        container_id,
        shipment_id,
        commodity,
        temperature,
        humidity,
        vibration,
        recorded_at,
        risk_level,
        spoilage_score,
        estimated_time_to_spoilage_hours,
        estimated_remaining_shelf_life,
        ROW_NUMBER() OVER (
            PARTITION BY container_id
            ORDER BY recorded_at DESC
        ) AS recency_rank
    FROM ATMOSYNC_DB.ANALYTICS_MARTS.fct_spoilage_risk
),

active_containers AS (
    SELECT * FROM latest_container_status WHERE recency_rank = 1
),

market_routes AS (
    SELECT * FROM ATMOSYNC_DB.ANALYTICS_MARTS.mock_market_routes
),

evaluated_routes AS (
    SELECT
        c.container_id,
        c.shipment_id,
        c.commodity,
        c.temperature,
        c.humidity,
        c.vibration,
        c.recorded_at,
        c.risk_level,
        c.spoilage_score,
        c.estimated_time_to_spoilage_hours,
        c.estimated_remaining_shelf_life,
        r.origin_city,
        r.destination_city,
        CAST(r.is_baseline_destination AS BOOLEAN) AS is_baseline_destination,
        CAST(r.market_price_per_kg AS DECIMAL(10, 2)) AS market_price_per_kg,
        CAST(r.shipment_quantity_kg AS DECIMAL(10, 2)) AS shipment_quantity_kg,
        CAST(r.distance_km AS DECIMAL(10, 1)) AS distance_km,
        CAST(r.transit_hours AS DECIMAL(10, 2)) AS transit_hours,
        CAST(r.transportation_cost_per_kg AS DECIMAL(10, 2)) AS transportation_cost_per_kg,
        4.0 AS safety_margin_hours,
        CASE
            WHEN c.estimated_time_to_spoilage_hours > (r.transit_hours + 4.0) THEN TRUE
            ELSE FALSE
        END AS is_route_feasible,
        ROUND(r.shipment_quantity_kg * r.market_price_per_kg, 2) AS expected_gross_revenue,
        ROUND(r.shipment_quantity_kg * r.transportation_cost_per_kg, 2) AS estimated_transport_cost,
        ROUND(
            (r.shipment_quantity_kg * r.market_price_per_kg)
            - (r.shipment_quantity_kg * r.transportation_cost_per_kg),
            2
        ) AS estimated_net_revenue,
        r.market_data_timestamp,
        r.data_source_label
    FROM active_containers c
    INNER JOIN market_routes r
        ON c.commodity = r.commodity
),

baseline_net AS (
    SELECT
        container_id,
        MAX(
            CASE
                WHEN is_baseline_destination AND is_route_feasible THEN estimated_net_revenue
                WHEN is_baseline_destination AND NOT is_route_feasible THEN 0.0
                ELSE NULL
            END
        ) AS baseline_recoverable_net_revenue
    FROM evaluated_routes
    GROUP BY container_id
)

SELECT
    e.*,
    COALESCE(b.baseline_recoverable_net_revenue, 0.0) AS baseline_recoverable_net_revenue,
    ROUND(
        CASE
            WHEN e.is_route_feasible THEN e.estimated_net_revenue - COALESCE(b.baseline_recoverable_net_revenue, 0.0)
            ELSE -e.estimated_transport_cost
        END,
        2
    ) AS estimated_net_benefit,
    CASE
        WHEN NOT e.is_route_feasible THEN 'INFEASIBLE_SPOILS_IN_TRANSIT'
        WHEN e.risk_level IN ('CRITICAL', 'WARNING')
             AND (e.estimated_net_revenue - COALESCE(b.baseline_recoverable_net_revenue, 0.0)) > 0
             THEN 'PROFITABLE_REROUTE'
        WHEN e.risk_level IN ('CRITICAL', 'WARNING')
             THEN 'FEASIBLE_LOSS_MITIGATION'
        ELSE 'MAINTAIN_BASELINE'
    END AS financial_opportunity_status
FROM evaluated_routes e
LEFT JOIN baseline_net b
    ON e.container_id = b.container_id
    );

    -- 4. Arbitrage Opportunities Mart (depends on FCT_ROUTE_MARKET_OPTIONS)
    CREATE OR REPLACE TRANSIENT TABLE ATMOSYNC_DB.ANALYTICS_MARTS.FCT_ARBITRAGE_OPPORTUNITIES AS (
/*
    AtmoSync Commodity Arbitrage & Rerouting Intelligence Mart (fct_arbitrage_opportunities)

    Selects the top feasible destination route per container using simulated market
    reference data (`mock_market_routes`, labeled SIMULATED_REFERENCE_DATA) and
    `estimated_time_to_spoilage_hours` from `fct_spoilage_risk`.
    Never recommends rerouting to a destination whose transit_hours + 4.0h safety
    margin exceeds estimated_time_to_spoilage_hours.
*/

WITH ranked_options AS (
    SELECT
        *,
        ROW_NUMBER() OVER (
            PARTITION BY container_id
            ORDER BY
                is_route_feasible DESC,
                CASE
                    WHEN risk_level = 'NORMAL' AND is_baseline_destination THEN 1
                    ELSE 0
                END DESC,
                estimated_net_revenue DESC,
                transit_hours ASC
        ) AS route_rank
    FROM ATMOSYNC_DB.ANALYTICS_MARTS.fct_route_market_options
)

SELECT
    container_id,
    shipment_id,
    commodity,
    temperature,
    humidity,
    vibration,
    recorded_at,
    risk_level,
    spoilage_score,
    estimated_time_to_spoilage_hours,
    estimated_remaining_shelf_life,
    origin_city,
    CASE
        WHEN is_route_feasible THEN destination_city
        ELSE 'NO_FEASIBLE_ROUTE_LIQUIDATE_LOCALLY'
    END AS recommended_destination,
    distance_km,
    transit_hours,
    is_route_feasible,
    expected_gross_revenue,
    estimated_transport_cost,
    estimated_net_revenue,
    estimated_net_benefit,
    financial_opportunity_status,
    CASE
        WHEN NOT is_route_feasible THEN 'LOCAL_LIQUIDATION_REQUIRED'
        WHEN risk_level = 'CRITICAL' AND is_route_feasible THEN 'REROUTE_TO_' || UPPER(destination_city)
        WHEN risk_level = 'WARNING' AND is_route_feasible THEN 'EXPEDITE_TO_' || UPPER(destination_city)
        ELSE 'MAINTAIN_SCHEDULE'
    END AS logistics_action_recommendation,
    CASE
        WHEN risk_level IN ('CRITICAL', 'WARNING') AND is_route_feasible THEN TRUE
        ELSE FALSE
    END AS is_reroute_candidate,
    data_source_label
FROM ranked_options
WHERE route_rank = 1
    );
END;

-- Tasks are created SUSPENDED by default; resume & run once to verify:
ALTER TASK ATMOSYNC_DB.ANALYTICS_MARTS.TASK_REFRESH_ANALYTICS_MARTS RESUME;
EXECUTE TASK ATMOSYNC_DB.ANALYTICS_MARTS.TASK_REFRESH_ANALYTICS_MARTS;

-- Verification:
SHOW TASKS IN SCHEMA ATMOSYNC_DB.ANALYTICS_MARTS;
