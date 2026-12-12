-- =============================================================================
-- AtmoSync — Complete Snowflake Free-Trial Account Setup Script
-- File: reports/deployment/SNOWFLAKE_SETUP.sql
-- Purpose: Idempotently recreate all Snowflake compute, database, schemas,
--          raw landing table, and role privileges in a fresh Snowflake account.
--
-- Canonical 7-Field Event Schema (preserved in EVENT_PAYLOAD VARIANT):
--   container_id, shipment_id, commodity, temperature, humidity, vibration, timestamp
--
-- Execution: Run as ACCOUNTADMIN (or a role with CREATE DATABASE / WAREHOUSE /
--            ROLE privileges) in a Snowflake Worksheet or SnowSQL.
-- =============================================================================

-- 1. Compute Warehouse (X-Small with aggressive auto-suspend for free-trial credits)
CREATE WAREHOUSE IF NOT EXISTS ATMOSYNC_WH
    WITH
        WAREHOUSE_SIZE = 'XSMALL'
        AUTO_SUSPEND = 60
        AUTO_RESUME = TRUE
        INITIALLY_SUSPENDED = TRUE
        COMMENT = 'AtmoSync X-Small compute warehouse with 60s auto-suspend to conserve free-trial credits';

-- 2. Database
CREATE DATABASE IF NOT EXISTS ATMOSYNC_DB
    COMMENT = 'AtmoSync real-time container monitoring, spoilage prediction, and commodity arbitrage database';

-- 3. Schemas (RAW ingestion + dbt ANALYTICS_STAGING and ANALYTICS_MARTS)
CREATE SCHEMA IF NOT EXISTS ATMOSYNC_DB.RAW
    COMMENT = 'Landing zone for raw validated Kafka sensor events';

CREATE SCHEMA IF NOT EXISTS ATMOSYNC_DB.ANALYTICS_STAGING
    COMMENT = 'dbt staging views (STG_SENSOR_READINGS) unpacked from RAW.SENSOR_READINGS';

CREATE SCHEMA IF NOT EXISTS ATMOSYNC_DB.ANALYTICS_MARTS
    COMMENT = 'dbt seed tables and analytical marts (DQ, Spoilage, Routes, Arbitrage)';

-- 4. Context
USE WAREHOUSE ATMOSYNC_WH;
USE DATABASE ATMOSYNC_DB;
USE SCHEMA RAW;

-- 5. RAW Landing Table (matches snowflake/sql/001_create_raw_sensor_readings.sql)
CREATE TABLE IF NOT EXISTS ATMOSYNC_DB.RAW.SENSOR_READINGS (
    EVENT_PAYLOAD       VARIANT         NOT NULL
        COMMENT 'Raw validated JSON event payload adhering to shared/schemas/sensor_reading.schema.json (7 fields)',
    KAFKA_TOPIC         VARCHAR(255)    NOT NULL    DEFAULT 'container-sensor-data'
        COMMENT 'Source Kafka topic from which the event was consumed',
    KAFKA_PARTITION     NUMBER(10, 0)
        COMMENT 'Kafka partition ID from which the message was read',
    KAFKA_OFFSET        NUMBER(38, 0)
        COMMENT 'Kafka message offset within the partition',
    INGESTED_AT         TIMESTAMP_TZ    NOT NULL    DEFAULT CURRENT_TIMESTAMP()
        COMMENT 'Timestamp with timezone recording when the record was inserted into Snowflake'
)
COMMENT = 'Landing table for validated IoT container environmental readings ingested via Kafka consumer';

-- 6. Role & Least-Privilege Grants (matches ATMOSYNC_INGEST_ROLE in dbt/Superset templates)
-- Note: After creating your service/trial user, grant this role to that user:
--   GRANT ROLE ATMOSYNC_INGEST_ROLE TO USER "<YOUR_SNOWFLAKE_USER>";
CREATE ROLE IF NOT EXISTS ATMOSYNC_INGEST_ROLE
    COMMENT = 'Application role for AtmoSync Kafka ingestion, dbt transformations, FastAPI, and Superset';

GRANT USAGE, OPERATE ON WAREHOUSE ATMOSYNC_WH TO ROLE ATMOSYNC_INGEST_ROLE;
GRANT USAGE ON DATABASE ATMOSYNC_DB TO ROLE ATMOSYNC_INGEST_ROLE;

-- RAW schema grants (Kafka consumer INSERT + FastAPI/dbt SELECT)
GRANT USAGE, CREATE TABLE ON SCHEMA ATMOSYNC_DB.RAW TO ROLE ATMOSYNC_INGEST_ROLE;
GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA ATMOSYNC_DB.RAW TO ROLE ATMOSYNC_INGEST_ROLE;
GRANT SELECT, INSERT ON FUTURE TABLES IN SCHEMA ATMOSYNC_DB.RAW TO ROLE ATMOSYNC_INGEST_ROLE;

-- ANALYTICS_STAGING schema grants (dbt CREATE VIEW + FastAPI/Superset SELECT)
GRANT USAGE, CREATE VIEW, CREATE TABLE ON SCHEMA ATMOSYNC_DB.ANALYTICS_STAGING TO ROLE ATMOSYNC_INGEST_ROLE;
GRANT SELECT ON ALL VIEWS IN SCHEMA ATMOSYNC_DB.ANALYTICS_STAGING TO ROLE ATMOSYNC_INGEST_ROLE;
GRANT SELECT ON FUTURE VIEWS IN SCHEMA ATMOSYNC_DB.ANALYTICS_STAGING TO ROLE ATMOSYNC_INGEST_ROLE;
GRANT SELECT ON ALL TABLES IN SCHEMA ATMOSYNC_DB.ANALYTICS_STAGING TO ROLE ATMOSYNC_INGEST_ROLE;
GRANT SELECT ON FUTURE TABLES IN SCHEMA ATMOSYNC_DB.ANALYTICS_STAGING TO ROLE ATMOSYNC_INGEST_ROLE;

-- ANALYTICS_MARTS schema grants (dbt seed/marts + FastAPI/Superset SELECT)
GRANT USAGE, CREATE TABLE, CREATE VIEW ON SCHEMA ATMOSYNC_DB.ANALYTICS_MARTS TO ROLE ATMOSYNC_INGEST_ROLE;
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA ATMOSYNC_DB.ANALYTICS_MARTS TO ROLE ATMOSYNC_INGEST_ROLE;
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON FUTURE TABLES IN SCHEMA ATMOSYNC_DB.ANALYTICS_MARTS TO ROLE ATMOSYNC_INGEST_ROLE;
GRANT SELECT ON ALL VIEWS IN SCHEMA ATMOSYNC_DB.ANALYTICS_MARTS TO ROLE ATMOSYNC_INGEST_ROLE;
GRANT SELECT ON FUTURE VIEWS IN SCHEMA ATMOSYNC_DB.ANALYTICS_MARTS TO ROLE ATMOSYNC_INGEST_ROLE;

-- 7. Verification Queries (run after executing steps 1-6)
SHOW WAREHOUSES LIKE 'ATMOSYNC_WH';
SHOW SCHEMAS IN DATABASE ATMOSYNC_DB;
DESCRIBE TABLE ATMOSYNC_DB.RAW.SENSOR_READINGS;
