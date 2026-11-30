{{ config(materialized='table') }}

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
    FROM {{ ref('fct_route_market_options') }}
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
