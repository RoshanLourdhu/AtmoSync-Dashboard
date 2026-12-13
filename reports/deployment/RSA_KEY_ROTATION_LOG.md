# AtmoSync — Snowflake RSA Key Rotation Log

**Date:** 2026-12-13  
**Target Service User:** `ATMOSYNC_SVC_USER` (Snowflake account `SJ37226.ap-southeast-7.aws`)  
**Reason:** Previous RSA private key was treated as compromised after accidental exposure.

---

## Rotation Actions Performed

1. Generated a new RSA 2048-bit encrypted PKCS#8 private key at `keys/atmosync_rsa_key_v2.p8` (gitignored) with a new randomly generated passphrase.
2. Generated the matching public key at `keys/atmosync_rsa_key_v2.pub` (gitignored).
3. Left the previous key file untouched locally (no secrets exposed or committed).
4. Updated local `.env` (gitignored) to reference `SNOWFLAKE_PRIVATE_KEY_PATH=keys/atmosync_rsa_key_v2.p8` and the new `SNOWFLAKE_PRIVATE_KEY_PASSPHRASE`.

---

## Required Snowflake Registration (Revokes Compromised Key)

Execute in a Snowflake Worksheet as **`ACCOUNTADMIN`** (logged in via Google SSO):

```sql
ALTER USER ATMOSYNC_SVC_USER
    SET RSA_PUBLIC_KEY = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAjc9DUoAubg2u3ADmfo+dF0UCoJ+0mLjyIQPPO+8eGJ8JweK4VcvPjOvnwChL4jyqyZ31whbBGtIA9qRdwAT9Wzzt62/derSesOPnncxg3BAxXv5YR3euIE7wUBwXq2PUboSQse7nuKWpLmvy+3v4aP+dczXO64pBvvYyHD9Ze47SreiBMQWJEJnYuCkT66z7XoszWCAAIIg7QrbzClrd+BfFQY7D1PVS7reyvAb67JgWaQHa/ekqZY/8PpOTu/XUkli4e68lbgvdJhPn7n3+Tb81sX6+HfHVSU/HuM1r2hHN1pR+2bGNROqL/g0grHVHFn/8z5tbb+pJTbpgNFxALQIDAQAB';

-- Confirm the new public key fingerprint matches
DESC USER ATMOSYNC_SVC_USER;
```

## Render Dashboard Update (After Public Key Registration)

In Render Dashboard → `atmosync-api` → **Environment**:
1. Replace `SNOWFLAKE_PRIVATE_KEY` with the contents of `keys/atmosync_rsa_key_v2.p8`.
2. Update `SNOWFLAKE_PRIVATE_KEY_PASSPHRASE` with the new passphrase from local `.env`.
3. Ensure `SNOWFLAKE_PRIVATE_KEY_PATH` is **not** set on Render.
4. Trigger a manual redeploy of `atmosync-api`.
