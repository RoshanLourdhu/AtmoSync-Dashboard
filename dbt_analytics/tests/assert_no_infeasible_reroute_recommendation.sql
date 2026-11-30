-- Fails if a container is recommended for rerouting when arrival exceeds remaining shelf life (with 4h safety margin).
SELECT *
FROM {{ ref('fct_arbitrage_opportunities') }}
WHERE is_reroute_candidate = TRUE
  AND (
      is_route_feasible = FALSE
      OR estimated_time_to_spoilage_hours <= (transit_hours + 4.0)
  )
