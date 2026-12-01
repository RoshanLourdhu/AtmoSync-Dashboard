-- Fails if any spoilage risk row has invalid time-to-spoilage or exposure factors.
SELECT *
FROM {{ ref('fct_spoilage_risk') }}
WHERE estimated_time_to_spoilage_hours <= 0
   OR temperature_exposure_factor < 1.0
   OR humidity_exposure_factor < 1.0
   OR estimated_remaining_shelf_life <= 0
   OR estimated_remaining_shelf_life > 100.0
