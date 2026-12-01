WITH controlled_fixture AS (

    SELECT 1 AS ID, 'Rice' AS COMMODITY_NAME,
           'Grains' AS CATEGORY, 60 AS PRICE,
           100 AS QUANTITY, 'Chennai' AS LOCATION

    UNION ALL
    SELECT 2, NULL, 'Fruits', 120, 50, 'Chennai'

    UNION ALL
    SELECT 3, 'Mangoes', NULL, 120, 50, 'Chennai'

    UNION ALL
    SELECT 4, 'Wheat', 'Grains', NULL, 50, 'Salem'

    UNION ALL
    SELECT 5, 'Tomatoes', 'Vegetables', 0, 50, 'Salem'

    UNION ALL
    SELECT 6, 'Bananas', 'Fruits', 50, NULL, 'Trichy'

    UNION ALL
    SELECT 7, 'Rice', 'Grains', 60, 0, 'Coimbatore'

    UNION ALL
    SELECT 8, 'Mangoes', 'Fruits', 120, 50, NULL
),

classified_fixture AS (

    SELECT
        *,
        CASE
            WHEN COMMODITY_NAME IS NULL THEN 'FAIL'
            WHEN CATEGORY IS NULL THEN 'FAIL'
            WHEN PRICE IS NULL THEN 'FAIL'
            WHEN PRICE <= 0 THEN 'FAIL'
            WHEN QUANTITY IS NULL THEN 'FAIL'
            WHEN QUANTITY <= 0 THEN 'FAIL'
            WHEN LOCATION IS NULL THEN 'FAIL'
            ELSE 'PASS'
        END AS QUALITY_CLASSIFICATION
    FROM controlled_fixture
),

fixture_counts AS (

    SELECT
        COUNT(*) AS TOTAL_RECORDS,
        COUNT_IF(QUALITY_CLASSIFICATION = 'PASS') AS PASS_COUNT,
        COUNT_IF(QUALITY_CLASSIFICATION = 'WARNING') AS WARNING_COUNT,
        COUNT_IF(QUALITY_CLASSIFICATION = 'FAIL') AS FAIL_COUNT
    FROM classified_fixture
),

model_counts AS (

    SELECT
        COUNT(*) AS TOTAL_RECORDS,
        COUNT_IF(QUALITY_CLASSIFICATION = 'PASS') AS PASS_COUNT,
        COUNT_IF(QUALITY_CLASSIFICATION = 'WARNING') AS WARNING_COUNT,
        COUNT_IF(QUALITY_CLASSIFICATION = 'FAIL') AS FAIL_COUNT
    FROM {{ ref('fct_commodity_data_quality') }}
)

SELECT
    'FIXTURE_COUNT_MISMATCH' AS CHECK_NAME,
    TOTAL_RECORDS,
    PASS_COUNT,
    WARNING_COUNT,
    FAIL_COUNT
FROM fixture_counts
WHERE TOTAL_RECORDS <> 8
   OR PASS_COUNT <> 1
   OR WARNING_COUNT <> 0
   OR FAIL_COUNT <> 7

UNION ALL

SELECT
    'MODEL_COUNT_RECONCILIATION_FAILED',
    TOTAL_RECORDS,
    PASS_COUNT,
    WARNING_COUNT,
    FAIL_COUNT
FROM model_counts
WHERE TOTAL_RECORDS <> PASS_COUNT + WARNING_COUNT + FAIL_COUNT