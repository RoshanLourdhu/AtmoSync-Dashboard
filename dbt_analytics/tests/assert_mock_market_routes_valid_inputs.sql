-- Fails if any simulated market route has negative transit/distance/cost or non-positive price/quantity.
SELECT *
FROM {{ ref('mock_market_routes') }}
WHERE transit_hours < 0
   OR distance_km < 0
   OR transportation_cost_per_kg < 0
   OR shipment_quantity_kg <= 0
   OR market_price_per_kg <= 0
