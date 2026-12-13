# AtmoSync — Render RSA Authentication Fix Report

**Date:** 2026-12-13  
**Target Service:** `https://atmosync-dashboard.onrender.com` (`/api/health`)  
**Status:** Hardened in code; Render environment-variable update & redeploy required

---

## 1. Root Cause Analysis

On Render, `/api/health` returned:
> `"Snowflake configuration/connection error: Snowflake private key file not found: keys/atmosync_rsa_key.p8"`

Inspection of `snowflake/connection.py` and the codebase confirmed:
1. **No Hardcoded Default Path:** `snowflake/connection.py` does **not** default to `keys/atmosync_rsa_key.p8` anywhere in the codebase.
2. **Environment Configuration on Render:** Render's environment had `SNOWFLAKE_PRIVATE_KEY_PATH=keys/atmosync_rsa_key.p8` configured (a local-only gitignored path that does not exist in the Render container) while `SNOWFLAKE_PRIVATE_KEY` was either unset or empty/whitespace, causing `_load_private_key_bytes()` to attempt reading `keys/atmosync_rsa_key.p8`.
3. **Edge-Case Hardening:** `_load_private_key_bytes()` also needed normalization for surrounding quotes (`"..."` / `'...'`) and `\r\n` / `\\r\\n` / `\\n` newline sequences that can occur when pasting multi-line PEMs into cloud dashboard UIs, plus explicit separation of `SNOWFLAKE_PRIVATE_KEY` vs. `SNOWFLAKE_PRIVATE_KEY_PATH` in `get_snowflake_config()`.

---

## 2. Files Changed

1. **`snowflake/connection.py`**
   - Explicitly prioritized `SNOWFLAKE_PRIVATE_KEY` over `SNOWFLAKE_PRIVATE_KEY_PATH` in `get_snowflake_config()` (`private_key_path=None` when inline key is non-empty).
   - Hardened `_load_private_key_bytes()` to strip surrounding single/double quotes and normalize `\r\n`, `\\r\\n`, and `\\n` into PEM newlines.
   - Clarified the missing-file error message to remind operators to use `SNOWFLAKE_PRIVATE_KEY` in cloud environments.
2. **`tests/test_snowflake_keypair_auth.py`**
   - Added `test_inline_private_key_takes_priority_over_nonexistent_file_path` (verifying quoted + `\n`-escaped inline encrypted PEM takes precedence over `SNOWFLAKE_PRIVATE_KEY_PATH=keys/nonexistent_render_key.p8`).
   - Added `test_empty_inline_key_falls_back_to_file_path` (verifying whitespace-only `SNOWFLAKE_PRIVATE_KEY` falls back to `SNOWFLAKE_PRIVATE_KEY_PATH`).

---

## 3. Verification Results

- **Pytest (`tests/test_snowflake_keypair_auth.py`, `tests/test_backend_api.py`, `tests/test_snowflake_ingestion.py`, `tests/test_snowflake_batch_ingestion.py`):**  
  Ran **39 tests** (10 key-pair tests, 4 backend API tests, 13 ingestion tests, 12 batch ingestion tests) — all **39 passed**.

---

## 4. Is a New Deployment Commit Required?

- **Yes (Recommended):** Commit and push `snowflake/connection.py`, `tests/test_snowflake_keypair_auth.py`, and this report to `origin/main` so Render receives the quote/newline normalization and explicit priority fix.
- **Required Render Dashboard Environment Variable Action:**
  In Render Dashboard → `atmosync-api` → **Environment**:
  1. **Remove / delete** `SNOWFLAKE_PRIVATE_KEY_PATH` (do not set a local file path on Render).
  2. **Set** `SNOWFLAKE_PRIVATE_KEY` to the full contents of your `.p8` private key (multi-line PEM or `\n`-escaped single line).
  3. **Set** `SNOWFLAKE_PRIVATE_KEY_PASSPHRASE` to your key passphrase.
  4. **Ensure** `SNOWFLAKE_PASSWORD` is unset/deleted and `SNOWFLAKE_USER=ATMOSYNC_SVC_USER`.
  5. Trigger a deploy/restart and verify `GET /api/health` returns `"snowflake_connected": true`.
