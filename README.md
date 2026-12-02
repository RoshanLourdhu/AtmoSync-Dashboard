# AtmoSync – dbt Data Transformation & Analytics

This repository contains the dbt transformation layer for **AtmoSync: Micro-Climate Arbitrage Analytics**, built on top of the **Snowflake Data Cloud**.

The dbt project ingests raw IoT sensor telemetry, customer benchmarks, and commodity market data, providing clean staging models, data quality assertions, and analytical data marts.

---

## 1. Project Directory Structure

```text
AtmoSync-Nisha-Workspace/
├── .gitignore                      # Excludes profiles.yml, .env, target/, and logs
├── README.md                       # Comprehensive project documentation
├── dbt_project.yml                 # Main dbt project configuration (profile: my_dbt_project)
├── profiles.yml.example            # Template for ~/.dbt/profiles.yml (credential-free)
├── data_cleaning.ipynb             # Exploratory analysis and CSV preprocessing notebook
├── models/
│   ├── example/                    # Starter dbt models
│   │   ├── my_first_dbt_model.sql
│   │   ├── my_second_dbt_model.sql
│   │   └── schema.yml              # Starter model tests
│   ├── staging/                    # Staging views (materialized as view)
│   │   ├── sources.yml             # Snowflake source declarations
│   │   ├── schema.yml              # Column documentation and schema tests
│   │   ├── stg_commodity.sql       # Commodity inventory and pricing staging
│   │   ├── stg_customer.sql        # Customer dimension staging (from TPCH_SF1)
│   │   └── stg_sensor.sql          # IoT telemetry staging with deduplication
│   └── marts/                      # Analytical marts (materialized as table)
│       ├── fct_commodity_condition.sql # Pricing and stock status classifications
│       └── schema.yml              # Fact mart data quality tests
└── tests/                          # Singular SQL data quality assertions
    ├── assert_commodity_id_unique.sql
    ├── assert_commodity_price_positive.sql
    └── assert_commodity_quantity_positive.sql
```

---

## 2. Snowflake Profile Configuration (`profiles.yml`)

The project expects a profile named **`my_dbt_project`** inside your home dbt directory:
- **WSL / Linux:** `/home/nisha/.dbt/profiles.yml`
- **Windows:** `%USERPROFILE%\.dbt\profiles.yml`

### Setup in WSL (Copy-Paste Command)

Run the following command inside your WSL terminal to generate a safe template:

```bash
mkdir -p ~/.dbt

cat << 'EOF' > ~/.dbt/profiles.yml
my_dbt_project:
  target: dev
  outputs:
    dev:
      type: snowflake
      account: "YOUR_ACCOUNT_IDENTIFIER"     # e.g., xy12345.us-east-1
      user: "YOUR_SNOWFLAKE_USER"
      password: "YOUR_SNOWFLAKE_PASSWORD"
      role: "ACCOUNTADMIN"                   # Or SYSADMIN / ATMOSYNC_INGEST_ROLE
      database: "SNOWFLAKE_LEARNING_DB"      # Or ATMOSYNC_DB
      warehouse: "COMPUTE_WH"                # Or ATMOSYNC_WH
      schema: "PUBLIC"                       # Or ANALYTICS
      threads: 4
      client_session_keep_alive: False
EOF
```

> [!CAUTION]
> **Credential Security Notice:**
> If any Snowflake password was previously shared in terminal logs or screenshots, treat it as compromised and request an immediate credential rotation from the account administrator before proceeding. Never commit `profiles.yml` or `.env` to Git.

---

## 3. Environment Variable Support

As best practice, you can supply credentials via environment variables:

```bash
export SNOWFLAKE_ACCOUNT="xy12345.us-east-1"
export SNOWFLAKE_USER="nisha"
export SNOWFLAKE_PASSWORD="<your_password>"
export SNOWFLAKE_ROLE="ACCOUNTADMIN"
export SNOWFLAKE_DATABASE="SNOWFLAKE_LEARNING_DB"
export SNOWFLAKE_WAREHOUSE="COMPUTE_WH"
export SNOWFLAKE_SCHEMA="PUBLIC"
```

---

## 4. Models and Business Logic

### Staging Layer (`models/staging/`)
- **`stg_sensor`**: Ingests raw cold chain IoT telemetry from `RAW_SENSOR`, enforcing uppercase column naming, explicit Snowflake data types (`FLOAT`, `TIMESTAMP_TZ`), and deduplicating latest readings per `SENSOR_ID` using `QUALIFY ROW_NUMBER() = 1`.
- **`stg_customer`**: Extracts customer benchmark records from `SNOWFLAKE_SAMPLE_DATA.TPCH_SF1.CUSTOMER`.
- **`stg_commodity`**: Ingests perishable commodity inventory and market prices from `RAW_COMMODITY` with structured schema and type casting.

### Marts Layer (`models/marts/`)
- **`fct_commodity_condition`**: Computes core business logic:
  - **Price Status**:
    - `>= 100` $\rightarrow$ `High Price`
    - `>= 50` $\rightarrow$ `Medium Price`
    - `< 50` $\rightarrow$ `Low Price`
  - **Stock Status**:
    - `<= 10` $\rightarrow$ `Low Stock`
    - `<= 50` $\rightarrow$ `Medium Stock`
    - `> 50` $\rightarrow$ `Available Stock`

---

## 5. Data Quality and Testing

The project implements both generic schema tests and singular business rule tests:

1. **Generic Schema Tests:**
   - `unique` and `not_null` on `COMMODITY_ID`, `SENSOR_ID`, and `CUSTOMER_ID`.
   - `accepted_values` on `CATEGORY`: `['Fruits', 'Grains', 'Vegetables']`.
   - `accepted_values` on `PRICE_STATUS`: `['High Price', 'Medium Price', 'Low Price']`.
   - `accepted_values` on `STOCK_STATUS`: `['Low Stock', 'Medium Stock', 'Available Stock']`.
2. **Singular SQL Tests (`tests/`):**
   - **`assert_commodity_price_positive.sql`**: Ensures no commodity has a price $\le 0$ or `NULL`.
   - **`assert_commodity_quantity_positive.sql`**: Ensures no inventory item has a quantity $\le 0$ or `NULL`.
   - **`assert_commodity_id_unique.sql`**: Fails if any duplicate `COMMODITY_ID` exists in staging.

---

## 6. Execution Instructions (WSL)

Run these commands inside your project directory in WSL:

```bash
# 1. Verify profile and Snowflake connectivity
dbt debug

# 2. Validate Jinja syntax and model DAG without database execution
dbt parse

# 3. Compile SQL models and assert queries
dbt compile

# 4. Execute transformations against Snowflake
dbt run

# 5. Execute all generic and singular data quality tests
dbt test
```

---

## 7. Known Production Integration Roadmap

- **Production Source Alignment**: Roshan's streaming ingestion pipeline loads IoT events into `ATMOSYNC_DB.RAW.SENSOR_READINGS` with JSON variant payloads (`EVENT_PAYLOAD`). When integrating into production, update `sources.yml` to point to `ATMOSYNC_DB.RAW.SENSOR_READINGS`.

## Spoilage Risk Rules and Assumptions

The current spoilage model uses the following project-defined shelf-life assumptions:

| Commodity Category | Shelf Life |
|---|---:|
| Fruits | 5 days |
| Vegetables | 7 days |
| Grains | 30 days |

### Spoilage Calculation

- DAYS_STORED is calculated using RECORDED_AT and CURRENT_DATE().
- When DAYS_STORED is greater than or equal to SHELF_LIFE_DAYS, SPOILAGE_PERCENTAGE is 100.
- Before the shelf-life threshold, SPOILAGE_PERCENTAGE is 0.
- Unknown categories produce NULL shelf-life and spoilage values.
- SPOILED_QUANTITY and GOOD_QUANTITY are calculated from QUANTITY.

### Assumptions and Limitations

These shelf-life values are project assumptions and have not been independently verified against commodity-specific industry standards.

The model uses RECORDED_AT as the storage-age reference date. Actual storage conditions, temperature variations, humidity, and commodity-specific handling are not currently incorporated into the spoilage calculation.

A SQL data test validates the shelf-life and spoilage calculation rules.
## dbt Profile Configuration

### 1. profiles.yml Location

dbt reads the Snowflake connection profile from:

- Windows: `%USERPROFILE%\.dbt\profiles.yml`
- This file must remain outside the Git repository.
- Never commit `profiles.yml`, passwords, tokens, private keys, or other credentials.

### 2. Profile Expectations

The profile name must match the `profile` value in `dbt_project.yml`.

For this project:

- Profile name: `my_dbt_project`
- Target: `dev`
- Adapter: `snowflake`

Example configuration (use your own local credentials):

```yaml
my_dbt_project:
  target: dev
  outputs:
    dev:
      type: snowflake
      account: <your_snowflake_account>
      user: <your_snowflake_username>
      password: "{{ env_var('DBT_ENV_SECRET_PASSWORD') }}"
      role: SYSADMIN
      database: SNOWFLAKE_LEARNING_DB
      warehouse: COMPUTE_WH
      schema: PUBLIC
      threads: 4
```

Do not replace placeholders with real credentials in committed documentation.

### 3. Target Configuration

The `dev` target is intended for development and validation.

Before running dbt, verify:

- The Snowflake account and username are correct.
- The selected role has the required permissions.
- The warehouse is available.
- The database and schema exist.
- The target points to the intended development environment.

### 4. Safe Execution Commands

Run commands from the project root with the virtual environment activated.

```powershell
# Validate dbt configuration and connection
dbt debug

# Validate project configuration
dbt parse

# Compile SQL without executing models
dbt compile

# Run a selected model
dbt run --select stg_sensor

# Run selected data tests
dbt test --select stg_sensor

# Run all data tests
dbt test
```

Use `dbt run`, `dbt build`, and `dbt seed` carefully because they can create or modify objects in Snowflake.

Review the selected models and active target before execution.

### 5. Credential Safety

- Keep `profiles.yml` in the user's `.dbt` directory.
- Use environment variables for passwords.
- Never paste passwords or tokens into SQL files or README documentation.
- Keep `.env` and other secret files out of Git.
- Review `git status` and staged changes before committing.
- Never use `git add .` without reviewing the files.

Example PowerShell environment variable:

```powershell
$env:DBT_ENV_SECRET_PASSWORD = "your_password"
```

This sets the password for the current PowerShell session only.

Data Quality Classification and Issue Precedence

The "fct_commodity_data_quality" model classifies commodity records into PASS, WARNING, and FAIL.

Classification Rules

Classification| Rule
PASS| All required commodity fields are valid
WARNING| Reserved for future non-critical data quality issues
FAIL| Required fields are missing or contain invalid values

Issue Rule Precedence

When multiple issues occur in one record, the first matching rule is applied:

1. Missing Commodity Name
2. Missing Category
3. Missing Price
4. Invalid Price
5. Missing Quantity
6. Invalid Quantity
7. Missing Location
8. Valid

Only the first matching issue is reported in "DATA_QUALITY_STATUS".

Validation

- Classification values are tested using accepted values.
- Issue precedence is verified using eight SQL test scenarios.
- The precedence test passed successfully.

Current data: 5 PASS, 0 WARNING, 0 FAIL.

WARNING classification is reserved for future non-critical validation rules.

Data Quality Reconciliation

- Compares the total records in "stg_commodity" with "fct_commodity_data_quality".
- Verifies that PASS, WARNING, and FAIL counts add up to the total model records.
- Uses a controlled fixture containing 5 records:
  - PASS: 2
  - WARNING: 1
  - FAIL: 2
- The reconciliation SQL test checks source-to-model count consistency and classification totals.
- Validation: "assert_data_quality_reconciliation" passed successfully.


dbt Execution Results and Evidence

1. Data Quality Tests

- Total tests executed: 57
- Passed: 57
- Failed: 0
- Warnings: 0
- Execution status: Successful

2. dbt Model Execution

- Models executed: 14
- Successful model builds: 14
- Failed models: 0

3. Sample Output Evidence

The "STG_COMMODITY" model was validated using Snowflake SQL.

Sample query:

SELECT *
FROM SNOWFLAKE_LEARNING_DB.PUBLIC.STG_COMMODITY
LIMIT 10;

The sample output contains commodity records with:

- COMMODITY_ID
- COMMODITY_NAME
- CATEGORY
- PRICE
- QUANTITY
- LOCATION
- RECORDED_AT

4. Execution Environment

The dbt model and test results above were obtained through Snowflake execution. Sample output was retrieved from Snowflake query results.

Offline validation and Snowflake execution results should be reported separately.