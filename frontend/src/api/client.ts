import type {
  AlertItem,
  ContainerSummary,
  DataQualityArtifactsResponse,
  DataQualityOverview,
  HealthResponse,
  OverviewResponse,
  PipelineHealthResponse,
  RouteMarketOption,
  RouteNavigationResponse,
  SensorReadingPoint,
  SpoilageRiskPoint,
  SupersetHealthResponse,
} from "../types/api";

const DEFAULT_PROD_API_BASE_URL = "https://atmosync-dashboard.onrender.com";

function resolveApiBaseUrl(): string {
  const configured = (
    import.meta.env.VITE_API_BASE_URL ??
    import.meta.env.VITE_API_URL ??
    ""
  )
    .trim()
    .replace(/\/+$/, "");

  if (import.meta.env.DEV) {
    return configured;
  }
  if (!configured || /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(configured)) {
    return DEFAULT_PROD_API_BASE_URL;
  }
  return configured;
}

const API_BASE_URL = resolveApiBaseUrl();

function buildApiUrl(path: string): string {
  return API_BASE_URL ? `${API_BASE_URL}${path}` : path;
}

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(buildApiUrl(path));
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

import {
  PREVIEW_ALERTS,
  PREVIEW_CONTAINERS_LIST,
  PREVIEW_DATA_QUALITY,
  PREVIEW_DATA_QUALITY_ARTIFACTS,
  PREVIEW_OVERVIEW,
  PREVIEW_ROUTES,
  PREVIEW_ROUTES_NAVIGATION,
  getPreviewRisk,
  getPreviewSensors,
} from "./previewData";

export interface ApiResult<T> {
  data: T;
  isPreview: boolean;
  reason?: string;
}

async function withPreviewFallback<T>(
  loader: () => Promise<T>,
  previewData: T
): Promise<ApiResult<T>> {
  try {
    const data = await loader();
    return { data, isPreview: false };
  } catch (err) {
    if (!import.meta.env.DEV) {
      throw err instanceof Error
        ? err
        : new Error("Backend / Snowflake unavailable");
    }
    const reason =
      err instanceof Error
        ? err.message
        : "Backend / Snowflake unavailable";
    return { data: previewData, isPreview: true, reason };
  }
}

export const api = {
  getHealth: () => fetchJson<HealthResponse>("/api/health"),
  getPipelineHealth: () => fetchJson<PipelineHealthResponse>("/api/pipeline/health"),
  getSupersetHealth: () => fetchJson<SupersetHealthResponse>("/api/superset/health"),
  getOverview: () => fetchJson<OverviewResponse>("/api/overview"),
  getContainers: () => fetchJson<ContainerSummary[]>("/api/containers"),
  getContainerSensors: (id: string) =>
    fetchJson<SensorReadingPoint[]>(`/api/containers/${encodeURIComponent(id)}/sensors`),
  getContainerRisk: (id: string) =>
    fetchJson<SpoilageRiskPoint[]>(`/api/containers/${encodeURIComponent(id)}/risk`),
  getRoutes: (containerId?: string) =>
    fetchJson<RouteMarketOption[]>(
      containerId ? `/api/routes?container_id=${encodeURIComponent(containerId)}` : "/api/routes"
    ),
  getRecommendations: () => fetchJson<ContainerSummary[]>("/api/routes/recommendations"),
  getRoutesNavigation: (containerId?: string) =>
    fetchJson<RouteNavigationResponse>(
      containerId
        ? `/api/routes/navigation?container_id=${encodeURIComponent(containerId)}`
        : "/api/routes/navigation"
    ),
  getAlerts: () => fetchJson<AlertItem[]>("/api/alerts"),
  getDataQuality: () => fetchJson<DataQualityOverview>("/api/data-quality"),
  getDataQualityArtifacts: () =>
    fetchJson<DataQualityArtifactsResponse>("/api/data-quality/artifacts"),
};

export const apiWithFallback = {
  getOverview: () => withPreviewFallback(() => api.getOverview(), PREVIEW_OVERVIEW),
  getContainers: () => withPreviewFallback(() => api.getContainers(), PREVIEW_CONTAINERS_LIST),
  getContainerSensors: (id: string) =>
    withPreviewFallback(() => api.getContainerSensors(id), getPreviewSensors(id)),
  getContainerRisk: (id: string) =>
    withPreviewFallback(() => api.getContainerRisk(id), getPreviewRisk(id)),
  getRoutes: (containerId?: string) =>
    withPreviewFallback(
      () => api.getRoutes(containerId),
      containerId
        ? PREVIEW_ROUTES.filter((r) => r.container_id === containerId)
        : PREVIEW_ROUTES
    ),
  getRecommendations: () =>
    withPreviewFallback(() => api.getRecommendations(), PREVIEW_CONTAINERS_LIST),
  getRoutesNavigation: (containerId?: string) =>
    withPreviewFallback(
      () => api.getRoutesNavigation(containerId),
      containerId
        ? {
            ...PREVIEW_ROUTES_NAVIGATION,
            containers: PREVIEW_ROUTES_NAVIGATION.containers.filter(
              (c) => c.container_id === containerId
            ),
            routes: PREVIEW_ROUTES_NAVIGATION.routes.filter(
              (r) => r.container_id === containerId
            ),
          }
        : PREVIEW_ROUTES_NAVIGATION
    ),
  getAlerts: () => withPreviewFallback(() => api.getAlerts(), PREVIEW_ALERTS),
  getDataQuality: () =>
    withPreviewFallback(() => api.getDataQuality(), PREVIEW_DATA_QUALITY),
  getDataQualityArtifacts: () =>
    withPreviewFallback(
      () => api.getDataQualityArtifacts(),
      PREVIEW_DATA_QUALITY_ARTIFACTS
    ),
};
