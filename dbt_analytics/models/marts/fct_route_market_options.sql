{{ config(materialized='table') }}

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
    FROM {{ ref('fct_spoilage_risk') }}
),

active_containers AS (
    SELECT * FROM latest_container_status WHERE recency_rank = 1
),

market_routes AS (
    SELECT * FROM {{ ref('mock_market_routes') }}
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
