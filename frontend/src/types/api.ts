export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  snowflake_connected: boolean;
  snowflake_detail: string;
  superset_url: string;
}

export interface ContainerSummary {
  container_id: string;
  shipment_id: string;
  commodity: string;
  temperature: number;
  humidity: number;
  vibration: number;
  recorded_at: string;
  risk_level: string;
  spoilage_score: number;
  estimated_time_to_spoilage_hours: number | null;
  estimated_remaining_shelf_life: number | null;
  origin_city: string | null;
  recommended_destination: string | null;
  distance_km: number | null;
  transit_hours: number | null;
  is_route_feasible: boolean | null;
  expected_gross_revenue: number | null;
  estimated_transport_cost: number | null;
  estimated_net_revenue: number | null;
  estimated_net_benefit: number | null;
  financial_opportunity_status: string | null;
  logistics_action_recommendation: string | null;
  is_reroute_candidate: boolean | null;
  data_source_label: string | null;
}

export interface OverviewResponse {
  containers_monitored: number;
  critical_risk_containers: number;
  warning_risk_containers: number;
  normal_risk_containers: number;
  reroute_candidates: number;
  total_net_arbitrage_benefit: number;
  total_sensor_readings: number;
  data_quality_pass_rate_pct: number;
  latest_recorded_at: string | null;
  data_source_note: string;
  containers: ContainerSummary[];
}

export interface SensorReadingPoint {
  container_id: string;
  shipment_id: string;
  commodity: string;
  temperature: number;
  humidity: number;
  vibration: number;
  recorded_at: string;
  ingested_at: string | null;
}

export interface SpoilageRiskPoint {
  container_id: string;
  shipment_id: string;
  commodity: string;
  temperature: number;
  humidity: number;
  vibration: number;
  recorded_at: string;
  rolling_avg_temp: number | null;
  rolling_avg_humidity: number | null;
  rolling_avg_vibration: number | null;
  temp_threshold_c: number | null;
  baseline_shelf_life_hours: number | null;
  temperature_exposure_factor: number | null;
  humidity_exposure_factor: number | null;
  vibration_exposure_factor: number | null;
  spoilage_score: number;
  risk_level: string;
  estimated_time_to_spoilage_hours: number | null;
  estimated_remaining_shelf_life: number | null;
}

export interface RouteMarketOption {
  container_id: string;
  shipment_id: string;
  commodity: string;
  risk_level: string;
  spoilage_score: number;
  estimated_time_to_spoilage_hours: number | null;
  origin_city: string;
  destination_city: string;
  is_baseline_destination: boolean;
  market_price_per_kg: number;
  shipment_quantity_kg: number;
  distance_km: number;
  transit_hours: number;
  transportation_cost_per_kg: number;
  safety_margin_hours: number;
  is_route_feasible: boolean;
  expected_gross_revenue: number;
  estimated_transport_cost: number;
  estimated_net_revenue: number;
  estimated_net_benefit: number;
  financial_opportunity_status: string;
  data_source_label: string;
}

export interface AlertItem {
  container_id: string;
  shipment_id: string;
  commodity: string;
  risk_level: string;
  timestamp: string;
  spoilage_score: number | null;
  estimated_time_to_spoilage_hours: number | null;
  recommended_destination: string | null;
  status: string;
  channel: string;
  message: string;
}

export interface DataQualityOverview {
  total_events: number;
  pass_count: number;
  warning_count: number;
  fail_count: number;
  pass_rate_pct: number;
  duplicate_events: number;
  temp_anomalies: number;
  vibration_alerts: number;
  recent_records: Record<string, unknown>[];
  quality_trend?: {
    bucket: string;
    total_count: number;
    pass_count: number;
    issue_count: number;
  }[];
}

export interface SupersetHealthResponse {
  status: string;
  ownership: string;
  url: string;
  dashboard_reachable: boolean;
  auth_required: boolean;
  detail: string;
}

export interface DataQualityArtifactsResponse {
  schema_validation: {
    schema_name: string;
    required_fields: string[];
    status: string;
  };
  yaml_config_validation: {
    status: string;
    config_path?: string;
    summary: {
      total_datasets?: number;
      validated_datasets?: number;
      total_metrics?: number;
      validated_metrics?: number;
      total_charts?: number;
      validated_charts?: number;
      total_filters?: number;
      validated_filters?: number;
    };
    errors: string[];
    warnings: string[];
  };
  json_report_status: string;
  json_report_error: string | null;
  json_report: {
    total_records?: number;
    quality_score?: number;
    missing_values?: number;
    duplicate_records?: number;
    invalid_timestamps?: number;
    invalid_numeric_values?: number;
    invalid_humidity_records?: number;
    invalid_vibration_records?: number;
    invalid_temperature_records?: number;
    outliers?: Record<string, number>;
    validation_status?: string;
  } | null;
}

export type PipelineState = "LIVE" | "DELAYED" | "PREVIEW" | "OFFLINE" | "ERROR" | "STARTING";

export interface PipelineServiceStatus {
  status: PipelineState | string;
  ownership: string;
  detail: string;
  pid?: number | null;
  lag?: number | null;
  latest_run_at?: string | null;
  raw_row_count?: number;
  url?: string;
}

export interface PipelineHealthResponse {
  overall_status: PipelineState | string;
  checked_at: string;
  freshness_threshold_seconds: number;
  freshness_age_seconds: number | null;
  latest_event_at: string | null;
  latest_ingested_at: string | null;
  consumer_lag: number | null;
  services: Record<string, PipelineServiceStatus>;
}

export interface TollPlazaInfo {
  name: string;
  coords: [number, number];
  estimated_cost_inr: number;
}

export interface RouteTurnStep {
  instruction: string;
  maneuver_type: string;
  modifier: string;
  road_name: string;
  distance_m: number;
  duration_s: number;
  cumulative_distance_km: number;
  location: [number, number];
}

export interface EnrichedRouteOption extends RouteMarketOption {
  corridor_name: string;
  polyline: [number, number][];
  steps?: RouteTurnStep[];
  is_road_geometry_verified?: boolean;
  route_geometry_source?: string;
  routing_error?: string | null;
  road_distance_km?: number | null;
  road_duration_hours?: number | null;
  traffic_status: string;
  traffic_delay_hours: number;
  traffic_mode: "LIVE" | "SIMULATED" | string;
  estimated_fuel_liters: number;
  estimated_fuel_cost: number;
  estimated_toll_cost: number;
  toll_plaza_count: number;
  toll_plazas: TollPlazaInfo[];
  cost_estimation_mode: "VERIFIED" | "ESTIMATED" | string;
  remaining_safety_margin_hours: number | null;
  estimated_arrival_iso: string;
}

export interface ContainerDecisionSummary extends ContainerSummary {
  decision?: "CONTINUE CURRENT ROUTE" | "REROUTE TO ALTERNATIVE MARKET" | "HOLD / REVIEW" | string;
  rationale?: string;
}

export interface RouteNavigationResponse {
  provider: {
    provider_name: string;
    road_geometry_provider?: string;
    live_traffic_enabled: boolean;
    traffic_mode: string;
    cost_mode: string;
    attribution?: string;
  };
  containers: ContainerDecisionSummary[];
  routes: EnrichedRouteOption[];
}
