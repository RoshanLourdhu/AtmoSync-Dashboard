WITH test_cases AS (

    SELECT 1 AS TEST_ID, TRUE AS NAME_MISSING, TRUE AS CATEGORY_MISSING,
           FALSE AS PRICE_MISSING, FALSE AS PRICE_INVALID,
           FALSE AS QUANTITY_MISSING, FALSE AS QUANTITY_INVALID,
           FALSE AS LOCATION_MISSING,
           'Missing Commodity Name' AS EXPECTED_STATUS

    UNION ALL
    SELECT 2, FALSE, TRUE, TRUE, FALSE, FALSE, FALSE, FALSE,
           'Missing Category'

    UNION ALL
    SELECT 3, FALSE, FALSE, TRUE, FALSE, TRUE, FALSE, FALSE,
           'Missing Price'

    UNION ALL
    SELECT 4, FALSE, FALSE, FALSE, TRUE, TRUE, FALSE, FALSE,
           'Invalid Price'

    UNION ALL
    SELECT 5, FALSE, FALSE, FALSE, FALSE, TRUE, FALSE, TRUE,
           'Missing Quantity'

    UNION ALL
    SELECT 6, FALSE, FALSE, FALSE, FALSE, FALSE, TRUE, TRUE,
           'Invalid Quantity'

    UNION ALL
    SELECT 7, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, TRUE,
           'Missing Location'

    UNION ALL
    SELECT 8, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE,
           'Valid'
),

actual_results AS (

    SELECT
        *,
        CASE
            WHEN NAME_MISSING THEN 'Missing Commodity Name'
            WHEN CATEGORY_MISSING THEN 'Missing Category'
            WHEN PRICE_MISSING THEN 'Missing Price'
            WHEN PRICE_INVALID THEN 'Invalid Price'
            WHEN QUANTITY_MISSING THEN 'Missing Quantity'
            WHEN QUANTITY_INVALID THEN 'Invalid Quantity'
            WHEN LOCATION_MISSING THEN 'Missing Location'
            ELSE 'Valid'
        END AS ACTUAL_STATUS
    FROM test_cases

)

SELECT *
FROM actual_results
WHERE ACTUAL_STATUS IS DISTINCT FROM EXPECTED_STATUS