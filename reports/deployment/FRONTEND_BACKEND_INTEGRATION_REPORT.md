# AtmoSync — Production Frontend-to-Backend Integration Report

**Date:** 2026-12-13  
**Frontend URL:** `https://atmosync-dashboard-1.onrender.com`  
**Backend URL:** `https://atmosync-dashboard.onrender.com`  

---

## 1. Root Cause Analysis

1. **HTTP 404 on All API Requests (`frontend/src/api/client.ts`):**
   - `frontend/src/api/client.ts` previously defaulted `API_BASE_URL` to `""` (relative `/api/*` paths) and only read `VITE_API_BASE_URL` (not `VITE_API_URL`).
   - Because the Render Static Site (`atmosync-dashboard-1.onrender.com`) did not have a `/api/*` rewrite rule or `VITE_API_BASE_URL` set, `fetch("/api/...")` targeted `https://atmosync-dashboard-1.onrender.com/api/...` (the Static Site itself), returning **HTTP 404**.
2. **`PREVIEW MODE` Header Badge (`frontend/src/components/Layout.tsx`):**
   - `Layout.tsx` previously rendered `"PREVIEW MODE"` whenever `api.getPipelineHealth()` failed (`pipeline === null`), even in production builds.
3. **Missing CORS Origin on Backend (`backend/app/core/config.py`):**
   - Probing the live Render backend (`https://atmosync-dashboard.onrender.com/api/*`) with `Origin: https://atmosync-dashboard-1.onrender.com` returned HTTP `200`, but with an **empty** `Access-Control-Allow-Origin` header because `DEFAULT_CORS_ORIGINS` only included `localhost` origins and `CORS_ORIGINS` was not configured on Render.

---

## 2. Files Modified

1. **`frontend/src/api/client.ts`**
   - Added `resolveApiBaseUrl()` supporting `VITE_API_BASE_URL` and `VITE_API_URL`.
   - Set production default base URL to `https://atmosync-dashboard.onrender.com` when `!import.meta.env.DEV`, and rejected any accidental `localhost` / `127.0.0.1` URL in production builds.
   - Preserved local Vite dev proxy (`""` → `/api/*`) when `import.meta.env.DEV` is true.
   - Preserved honest error throwing in production (`!import.meta.env.DEV`) with no silent preview/fake data fallback.
2. **`frontend/src/components/Layout.tsx`**
   - Updated the header status badge so production builds (`!import.meta.env.DEV`) display `"Backend Unavailable"` instead of `"PREVIEW MODE"` when `api.getPipelineHealth()` fails.
3. **`backend/app/core/config.py`**
   - Added `"https://atmosync-dashboard-1.onrender.com"` to `DEFAULT_CORS_ORIGINS` alongside local development origins (`http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:4173`), while keeping `CORS_ORIGINS` env var support.

---

## 3. Correct API Base URL & Endpoint Mapping

- **Production API Base URL:** `https://atmosync-dashboard.onrender.com`
- **Frontend Pages → FastAPI Routes (all `GET`):**
  - **Overview (`/`):** `/api/overview`, `/api/alerts`
  - **3D Shipment Tracking (`/tracking`):** `/api/routes/navigation`
  - **Sensor Monitoring (`/sensors`):** `/api/containers`, `/api/containers/{container_id}/sensors`
  - **Spoilage Intelligence (`/spoilage`):** `/api/containers`, `/api/containers/{container_id}/risk`
  - **Route Intelligence (`/routes`):** `/api/routes`
  - **Data Quality (`/data-quality`):** `/api/data-quality`, `/api/data-quality/artifacts`
  - **System Operations (`/operations`):** `/api/pipeline/health`
  - **Superset Analytics (`/analytics`):** `/api/superset/health`
  - **Health Check:** `/api/health`

---

## 4. Verification Results

- **Live Deployed Backend Probe (`https://atmosync-dashboard.onrender.com`):**
  - `/api/health` → `200`
  - `/api/overview` → `200`
  - `/api/containers` → `200`
  - `/api/routes` → `200`
  - `/api/routes/navigation` → `200`
  - `/api/alerts` → `200`
  - `/api/data-quality` → `200`
  - `/api/data-quality/artifacts` → `200`
  - `/api/pipeline/health` → `200`
  - `/api/superset/health` → `200`
- **CORS Verification (Local Backend `TestClient` with updated `config.py`):**
  - `Origin: https://atmosync-dashboard-1.onrender.com` → `Access-Control-Allow-Origin: https://atmosync-dashboard-1.onrender.com`
  - `Origin: https://evil.example.com` → `Access-Control-Allow-Origin: None` (blocked)
- **Backend API Tests (`pytest tests/test_backend_api.py -v`):** **4 passed** in 16.49s.
- **Frontend TypeScript (`npx tsc -b`):** **Passed** (`0` errors).
- **Frontend Production Build (`npm run build`):** **Passed** (`dist/` built in 22.14s; bundle verified to contain `https://atmosync-dashboard.onrender.com` and zero `localhost:8000`).
- **Frontend Navigation Tests (`node tests/navigation.test.mjs`):** **Passed** (`FRONTEND_NAVIGATION_TESTS_PASSED`).

---

## 5. Next Step

Commit and push `frontend/src/api/client.ts`, `frontend/src/components/Layout.tsx`, `backend/app/core/config.py`, and this report to `origin/main` (upon your approval) so both Render services redeploy with the matching API base URL and CORS origin.
