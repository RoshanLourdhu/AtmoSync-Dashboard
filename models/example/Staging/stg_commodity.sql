WITH source AS (

    SELECT *
    FROM {{ source('commodity_source', 'RAW_COMMODITY') }}

),

cleaned AS (

    SELECT
        COMMODITY_ID,
        NULLIF(TRIM(COMMODITY_NAME), '') AS COMMODITY_NAME,
        NULLIF(TRIM(CATEGORY), '') AS CATEGORY,
        CAST(PRICE AS NUMBER(10,2)) AS PRICE,
        QUANTITY,
        NULLIF(TRIM(LOCATION), '') AS LOCATION,
        RECORDED_AT,
        RECEIVED_DATE

    FROM source

)

SELECT *
FROM cleaned