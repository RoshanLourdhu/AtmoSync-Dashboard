# AtmoSync — Cloudflare Worker Phase 1 Authentication Report

**Date:** 2026-12-13  
**Project Directory:** `cloud/cloudflare-worker/`  
**Target Snowflake Account:** `SJ37226.ap-southeast-7.aws` (`ATMOSYNC_SVC_USER` / `ATMOSYNC_INGEST_ROLE` / `ATMOSYNC_WH` / `ATMOSYNC_DB`)  
**Status:** Phase 1 Complete (Local tests & live Snowflake SQL API v2 verified; **not deployed or committed**)

---

## 1. Deliverables Created (`cloud/cloudflare-worker/`)

- `cloud/cloudflare-worker/package.json` — Zero-runtime-dependency Node/Worker ESM project (`npm test` runs `node --test tests/worker.test.mjs`).
- `cloud/cloudflare-worker/wrangler.toml` — Worker config (`atmosync-telemetry-worker`, `compatibility_date = "2025-01-01"`, hourly cron trigger, non-secret `[vars]` only).
- `cloud/cloudflare-worker/.dev.vars.example` — Local `wrangler dev` secret template (no real secrets).
- `cloud/cloudflare-worker/src/snowflakeJwt.js` — Web Crypto `RS256` JWT signer (`KEYPAIR_JWT`), normalizing account locator (`SJ37226`), caching minted JWTs for 50 minutes, and rejecting encrypted PKCS#8 PEMs with an explicit 10 ms CPU explanation.
- `cloud/cloudflare-worker/src/snowflakeSqlApi.js` — Snowflake SQL API v2 client (`POST /api/v2/statements`) + strict 7-field event contract validator (`validateSevenFieldEvent`).
- `cloud/cloudflare-worker/src/index.js` — Worker `fetch` (`/health`) and `scheduled` handlers.
- `cloud/cloudflare-worker/tests/worker.test.mjs` — 5 unit tests covering locator normalization, encrypted PEM rejection, RS256 JWT signature verification, SQL API v2 request formatting, and 7-field schema validation.

---

## 2. Encrypted PKCS#8 Key Handling & CPU Time Measurements

### Empirical CPU Measurements (Node 24.14.1 Web Crypto API)
1. **Encrypted PKCS#8 (`PBES2` / `PBKDF2-HMAC-SHA256`, 600,000 iterations — format used by `keys/atmosync_rsa_key_v2.p8`):**
   - `crypto.subtle.deriveBits("PBKDF2", ...)` alone measured **`160.168 ms` CPU time**.
   - **Conclusion:** Decrypting an AES-encrypted PKCS#8 key inside the Worker **exceeds Cloudflare Workers Free's `10 ms` CPU limit by ~16×** and is **not feasible** on the Free plan. Additionally, `crypto.subtle.importKey("pkcs8", ...)` natively accepts only **unencrypted** PKCS#8 DER bytes.
2. **Unencrypted PKCS#8 (`SNOWFLAKE_PRIVATE_KEY` stored in Cloudflare's encrypted Secrets Vault) + pre-computed `SNOWFLAKE_PUBLIC_KEY_FP`:**
   - 10 uncached runs of `pemToPkcs8Der` + `crypto.subtle.importKey("pkcs8")` + `crypto.subtle.sign("RSASSA-PKCS1-v1_5")`:
     - **Min:** `1.385 ms`
     - **Avg:** **`2.153 ms`**
     - **Max:** `5.805 ms`
   - *(Note: first cold Web Crypto call in Node measured `12.179 ms` due to one-time Node OpenSSL provider init; in Cloudflare Workers V8 isolates, Web Crypto is pre-initialized and cached JWTs reuse the token in `< 0.1 ms`.)*

---

## 3. Local Unit Tests & Live Snowflake SQL API v2 Verification

- **Worker Unit Tests (`npm test` in `cloud/cloudflare-worker/`):**  
  **5 passed, 0 failed** in `433.36 ms`.
- **Live Snowflake SQL API v2 Verification (`POST https://sj37226.ap-southeast-7.aws.snowflakecomputing.com/api/v2/statements`):**
  - Authenticated as `ATMOSYNC_SVC_USER` using its existing registered public key (unencrypted PKCS#8 DER derived in memory for the test; no keys written to disk or printed).
  - `SQL_API_STATUS: OK` (`933.0 ms` wall-clock round trip; network I/O wait does not count toward Cloudflare's 10 ms CPU budget).
  - Returned row: `['ATMOSYNC_SVC_USER', 'ATMOSYNC_INGEST_ROLE', 'ATMOSYNC_WH', 'ATMOSYNC_DB']`.

---

## 4. Phase 1 Feasibility Verdict

**YES — Snowflake SQL API v2 authentication is technically feasible within Cloudflare Workers Free's `10 ms` CPU limit**, **provided** that:
1. The private key stored in Cloudflare's encrypted Secrets Vault (`wrangler secret put SNOWFLAKE_PRIVATE_KEY`) is **unencrypted PKCS#8** (never committed to Git, and encrypted at rest by Cloudflare Secrets).
2. `SNOWFLAKE_PUBLIC_KEY_FP` (`SHA256:...`) is stored as a pre-computed secret/var so the Worker does not spend CPU hashing SPKI bytes on every cold start.
3. The local encrypted `keys/atmosync_rsa_key_v2.p8` + `.env` passphrase remain unchanged for local Python/Kafka/dbt usage.
