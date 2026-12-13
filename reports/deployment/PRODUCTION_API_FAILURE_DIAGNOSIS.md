# AtmoSync — Production API Failure Diagnosis

**Date:** 2026-12-13  
**Frontend URL:** `https://atmosync-dashboard-1.onrender.com`  
**Backend URL:** `https://atmosync-dashboard.onrender.com`  
**Latest Integration Commit on `origin/main`:** `57711489ef290fea0f4ab061f28ae4d9d9a2e328` (`5771148`)

---

## 1. Executive Root Cause

**Both Render services are still serving pre-`5771148` builds.** Commit `5771148` (which configures `https://atmosync-dashboard.onrender.com` in `frontend/src/api/client.ts`, removes `"PREVIEW MODE"` in `frontend/src/components/Layout.tsx`, and allows `https://atmosync-dashboard-1.onrender.com` in `backend/app/core/config.py`) has **not been deployed** on either Render service yet.

No additional application code changes are required; both Render services need a **Manual Deploy / Clear Build Cache & Deploy** from `origin/main` (`5771148`).

---

## 2. Live Deployment Verification Evidence

### A. Live Frontend Bundle (`https://atmosync-dashboard-1.onrender.com`)
- `GET https://atmosync-dashboard-1.onrender.com/` → `200 OK`
- Embedded script tag: `<script type="module" crossorigin src="/assets/index-7hHFOP8a.js"></script>`
  *(Whereas commit `5771148` builds `/assets/index-DRbKhqdn.js`.)*
- Live bundle inspection (`/assets/index-7hHFOP8a.js`, 2,588,599 bytes):
  - Contains `https://atmosync-dashboard.onrender.com`: **`False`**
  - Contains `"Backend Unavailable"`: **`False`**
  - Contains `"PREVIEW MODE"`: **`True`**
  - Contains relative `/api/overview`, `/api/alerts`, `/api/pipeline/health`: **`True`**

### B. Exact Failing Requests Reproduced (Overview Load)
Because the old bundle (`index-7hHFOP8a.js`) uses relative `/api/*` paths on the Static Site origin:
- `GET https://atmosync-dashboard-1.onrender.com/api/overview` → **HTTP `404`** (`'Not Found\n'`) → triggers `"Data Service Unavailable — Request failed (404)"`
- `GET https://atmosync-dashboard-1.onrender.com/api/alerts` → **HTTP `404`** (`'Not Found\n'`)
- `GET https://atmosync-dashboard-1.onrender.com/api/pipeline/health` → **HTTP `404`** (`'Not Found\n'`) → sets `pipeline = null` in `Layout.tsx`, causing the old bundle to display **`PREVIEW MODE`** in the header.

### C. Live Backend Endpoints & CORS (`https://atmosync-dashboard.onrender.com`)
Probed with `Origin: https://atmosync-dashboard-1.onrender.com`:

| Endpoint | `OPTIONS` Preflight | `Access-Control-Allow-Origin` | `GET` Status | Response Summary |
| :--- | :--- | :--- | :--- | :--- |
| `/api/health` | `400` | `None` | `200` | `{"status":"ok","snowflake_connected":true,...}` |
| `/api/pipeline/health` | `400` | `None` | `200` | `{"overall_status":"OFFLINE",...}` |
| `/api/overview` | `400` | `None` | `200` | `{"containers_monitored":0,...}` |
| `/api/alerts` | `400` | `None` | `200` | `[]` |
| `/api/containers` | `400` | `None` | `200` | `[]` |
| `/api/routes` | `400` | `None` | `200` | `[]` |
| `/api/routes/navigation` | `400` | `None` | `200` | `{"provider":{...},"containers":[],"routes":[]}` |
| `/api/data-quality` | `400` | `None` | `200` | `{"total_events":0,"pass_rate_pct":100.0,...}` |
| `/api/data-quality/artifacts` | `400` | `None` | `200` | `{"schema_validation":{...}}` |
| `/api/superset/health` | `400` | `None` | `200` | `{"status":"OFFLINE",...}` |

- All 10 FastAPI endpoints exist and return valid `200 OK` JSON matching the frontend TypeScript contracts.
- `OPTIONS` returning `400` and `Access-Control-Allow-Origin: None` confirms the live backend is also running pre-`5771148` code (before `https://atmosync-dashboard-1.onrender.com` was added to `DEFAULT_CORS_ORIGINS` in `backend/app/core/config.py`).

---

## 3. All 8 Dashboard Pages — API Call Audit

All 8 pages use `frontend/src/api/client.ts` (`resolveApiBaseUrl()`):
1. **Overview (`/`):** `GET /api/overview`, `GET /api/alerts`
2. **3D Shipment Tracking (`/tracking`):** `GET /api/routes/navigation`
3. **Sensor Monitoring (`/sensors`):** `GET /api/containers`, `GET /api/containers/{id}/sensors`
4. **Spoilage Intelligence (`/spoilage`):** `GET /api/containers`, `GET /api/containers/{id}/risk`
5. **Route Intelligence (`/routes`):** `GET /api/routes`
6. **Data Quality (`/data-quality`):** `GET /api/data-quality`, `GET /api/data-quality/artifacts`
7. **System Operations (`/operations`):** `GET /api/pipeline/health`
8. **Superset Analytics (`/analytics`):** `GET /api/superset/health`

*(Note: `ATMOSYNC_DB.RAW.SENSOR_READINGS` currently has `0` rows in the new Snowflake account, so once deployed, Overview/Containers/Routes/Data Quality will legitimately display `0` / empty lists until local simulator + consumer + dbt stream telemetry into Snowflake.)*

---

## 4. Files Changed & Verification Results

- **Code Files Changed:** None (commit `5771148` already contains the complete fix).
- **Report Created:** `reports/deployment/PRODUCTION_API_FAILURE_DIAGNOSIS.md`
- **Local Verification Results (on `5771148`):**
  - `npx tsc -b`: **Passed** (`0` errors)
  - `npm run build`: **Passed** (`dist/assets/index-DRbKhqdn.js` built)
  - `node tests/navigation.test.mjs`: **Passed** (`FRONTEND_NAVIGATION_TESTS_PASSED`)
  - `pytest tests/test_backend_api.py -v`: **4 passed**

---

## 5. Required Render Dashboard Action

1. **Backend (`atmosync-dashboard` Web Service):** Trigger **Manual Deploy → Deploy latest commit** (`5771148`), then verify `OPTIONS /api/overview` with `Origin: https://atmosync-dashboard-1.onrender.com` returns `200` and `Access-Control-Allow-Origin: https://atmosync-dashboard-1.onrender.com`.
2. **Frontend (`atmosync-dashboard-1` Static Site):** Trigger **Manual Deploy → Clear build cache & deploy** (`5771148`), then verify `https://atmosync-dashboard-1.onrender.com/` serves `/assets/index-DRbKhqdn.js` (not `index-7hHFOP8a.js`) and loads live data from `https://atmosync-dashboard.onrender.com`.
