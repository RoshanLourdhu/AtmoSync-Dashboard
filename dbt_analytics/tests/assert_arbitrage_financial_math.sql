-- Fails if net revenue diverges from (gross revenue - transport cost) beyond rounding tolerance.
SELECT *
FROM {{ ref('fct_route_market_options') }}
WHERE ABS(estimated_net_revenue - ROUND(expected_gross_revenue - estimated_transport_cost, 2)) > 0.01
