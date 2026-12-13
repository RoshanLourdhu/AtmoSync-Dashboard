# AtmoSync — Frontend Response Mismatch & CORS Investigation Report

**Date:** 2026-12-13  
**Frontend URL:** `https://atmosync-dashboard-1.onrender.com`  
**Backend URL:** `https://atmosync-dashboard.onrender.com`

---

## 1. Exact Failing Operation & Observed Discrepancy

- **Browser Network Tab:** `GET /api/overview`, `GET /api/alerts`, and `GET /api/pipeline/health` all show **HTTP `200`**.
- **UI Symptoms:**
  - Overview page displays `"Data Service Unavailable — Failed to fetch"`.
  - Header displays `"Backend Unavailable"`.

---

## 2. Live Evidence & Actual vs. Expected Responses

### Live Frontend (`https://atmosync-dashboard-1.onrender.com`)
- Serving `/assets/index-DRbKhqdn.js` (commit `5771148` is live on the frontend).
- Requests `https://atmosync-dashboard.onrender.com/api/overview`, `/api/alerts`, and `/api/pipeline/health`.

### Live Backend (`https://atmosync-dashboard.onrender.com`)
Probed with `Origin: https://atmosync-dashboard-1.onrender.com`:

| Endpoint | `OPTIONS` Preflight | `Access-Control-Allow-Origin` | `GET` Status | Actual JSON Payload |
| :--- | :--- | :--- | :--- | :--- |
| `/api/overview` | `400` | **`None`** | `200` | `{"containers_monitored":0,"critical_risk_containers":0,...,"containers":[]}` |
| `/api/alerts` | `400` | **`None`** | `200` | `[]` |
| `/api/pipeline/health` | `400` | **`None`** | `200` | `{"overall_status":"OFFLINE",...}` |

- **Schema Comparison:** All JSON fields and types match `frontend/src/types/api.ts` and `OverviewPage.tsx` expectations. Empty `containers: []` and `alerts: []` are handled cleanly by `OverviewPage.tsx` (renders `0` KPIs, not an error).

---

## 3. Root Cause

1. **Browser CORS Blocking on HTTP `200` Responses:**
   - The backend returned HTTP `200` for `/api/overview`, `/api/alerts`, and `/api/pipeline/health`, which is why the browser Network tab showed `200`.
   - However, `Access-Control-Allow-Origin` was **missing (`None`)** (and `OPTIONS` preflight returned `400`). Consequently, the browser blocked JavaScript from reading the response bodies and rejected every `fetch()` Promise with `TypeError: Failed to fetch`.
   - `OverviewPage.tsx` caught `TypeError: Failed to fetch` and displayed `"Data Service Unavailable — Failed to fetch"`, while `Layout.tsx` caught it on `api.getPipelineHealth()` and displayed `"Backend Unavailable"`.
2. **Why `Access-Control-Allow-Origin` Was Missing:**
   - Either the Render backend (`atmosync-dashboard`) has not yet redeployed commit `5771148`, **or** a `CORS_ORIGINS` environment variable set in the Render Dashboard overrode `DEFAULT_CORS_ORIGINS` in `backend/app/core/config.py`.

---

## 4. Fix Applied & Regression Tests

- **`backend/app/core/config.py`:** Updated `_parse_cors_origins()` so `CORS_ORIGINS` is **merged** with `DEFAULT_CORS_ORIGINS` (`tuple(dict.fromkeys((*DEFAULT_CORS_ORIGINS, *extra)))`), ensuring `https://atmosync-dashboard-1.onrender.com` is never accidentally overridden by `CORS_ORIGINS` in Render Dashboard.
- **`tests/test_backend_api.py`:** Added `test_cors_allows_render_frontend_even_when_env_adds_other_origins` verifying `OPTIONS` (`200`) and `GET` (`200`) with `Access-Control-Allow-Origin: https://atmosync-dashboard-1.onrender.com` while blocking disallowed origins.

---

## 5. Verification Results

- **Backend API Tests (`pytest tests/test_backend_api.py -v`):** **5 passed**
- **Frontend (`npx tsc -b && npm run build && node tests/navigation.test.mjs`):** **Passed** (`0` TypeScript errors, `dist/` built, `FRONTEND_NAVIGATION_TESTS_PASSED`)
