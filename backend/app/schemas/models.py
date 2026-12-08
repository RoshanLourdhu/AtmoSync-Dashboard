"""Pydantic response schemas matching AtmoSync Snowflake/dbt models."""
from __future__ import annotations

from typing import Optional
from pydantic import BaseModel


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    snowflake_connected: bool
    snowflake_detail: str
    superset_url: str
    streamlit_url: str


class ContainerSummary(BaseModel):
    container_id: str
    shipment_id: str
    commodity: str
    temperature: float
    humidity: float
    vibration: float
    recorded_at: str
    risk_level: str
    spoilage_score: float
    estimated_time_to_spoilage_hours: Optional[float] = None
    estimated_remaining_shelf_life: Optional[float] = None
    origin_city: Optional[str] = None
    recommended_destination: Optional[str] = None
    distance_km: Optional[float] = None
    transit_hours: Optional[float] = None
    is_route_feasible: Optional[bool] = None
    expected_gross_revenue: Optional[float] = None
    estimated_transport_cost: Optional[float] = None
    estimated_net_revenue: Optional[float] = None
    estimated_net_benefit: Optional[float] = None
    financial_opportunity_status: Optional[str] = None
    logistics_action_recommendation: Optional[str] = None
    is_reroute_candidate: Optional[bool] = None
    data_source_label: Optional[str] = None


class SensorReadingPoint(BaseModel):
    container_id: str
    shipment_id: str
    commodity: str
    temperature: float
    humidity: float
    vibration: float
    recorded_at: str
    ingested_at: Optional[str] = None


class SpoilageRiskPoint(BaseModel):
    container_id: str
    shipment_id: str
    commodity: str
    temperature: float
    humidity: float
    vibration: float
    recorded_at: str
    rolling_avg_temp: Optional[float] = None
    rolling_avg_humidity: Optional[float] = None
    rolling_avg_vibration: Optional[float] = None
    temp_threshold_c: Optional[float] = None
    baseline_shelf_life_hours: Optional[float] = None
    temperature_exposure_factor: Optional[float] = None
    humidity_exposure_factor: Optional[float] = None
    vibration_exposure_factor: Optional[float] = None
    spoilage_score: float
    risk_level: str
    estimated_time_to_spoilage_hours: Optional[float] = None
    estimated_remaining_shelf_life: Optional[float] = None


class RouteMarketOption(BaseModel):
    container_id: str
    shipment_id: str
    commodity: str
    risk_level: str
    spoilage_score: float
    estimated_time_to_spoilage_hours: Optional[float] = None
    origin_city: str
    destination_city: str
    is_baseline_destination: bool
    market_price_per_kg: float
    shipment_quantity_kg: float
    distance_km: float
    transit_hours: float
    transportation_cost_per_kg: float
    safety_margin_hours: float
    is_route_feasible: bool
    expected_gross_revenue: float
    estimated_transport_cost: float
    estimated_net_revenue: float
    estimated_net_benefit: float
    financial_opportunity_status: str
    data_source_label: str


class AlertItem(BaseModel):
    container_id: str
    shipment_id: str
    commodity: str
    risk_level: str
    timestamp: str
    spoilage_score: Optional[float] = None
    estimated_time_to_spoilage_hours: Optional[float] = None
    recommended_destination: Optional[str] = None
    status: str
    channel: str
    message: str


class DataQualityOverview(BaseModel):
    total_events: int
    pass_count: int
    warning_count: int
    fail_count: int
    pass_rate_pct: float
    duplicate_events: int
    temp_anomalies: int
    vibration_alerts: int
    recent_records: list[dict]
    quality_trend: list[dict] = []


class DataQualityArtifactsResponse(BaseModel):
    schema_validation: dict
    yaml_config_validation: dict
    json_report_status: str
    json_report_error: Optional[str] = None
    json_report: Optional[dict] = None


class PipelineHealthResponse(BaseModel):
    overall_status: str
    checked_at: str
    freshness_threshold_seconds: int
    freshness_age_seconds: Optional[float] = None
    latest_event_at: Optional[str] = None
    latest_ingested_at: Optional[str] = None
    consumer_lag: Optional[int] = None
    services: dict[str, dict]


class RouteNavigationResponse(BaseModel):
    provider: dict
    containers: list[dict]
    routes: list[dict]


class OverviewResponse(BaseModel):
    containers_monitored: int
    critical_risk_containers: int
    warning_risk_containers: int
    normal_risk_containers: int
    reroute_candidates: int
    total_net_arbitrage_benefit: float
    total_sensor_readings: int
    data_quality_pass_rate_pct: float
    latest_recorded_at: Optional[str] = None
    data_source_note: str
    containers: list[ContainerSummary]
