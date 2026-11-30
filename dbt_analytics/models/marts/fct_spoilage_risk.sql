{{ config(
    materialized='incremental',
    unique_key=['container_id', 'recorded_at'],
    incremental_strategy='merge',
    transient=true
) }}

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
    SELECT * FROM {{ ref('stg_sensor_readings') }}
    {% if is_incremental() %}
    WHERE ingested_at >= (
        SELECT COALESCE(DATEADD(hour, -1, MAX(ingested_at)), '1900-01-01'::TIMESTAMP_TZ)
        FROM {{ this }}
    )
    {% endif %}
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
