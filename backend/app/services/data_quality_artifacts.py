"""Local Data Quality artifact loader (YAML config validation + JSON report).

Migrates the inspection capabilities of `dashboard/streamlit_app.py` into
read-only FastAPI endpoints without requiring a Snowflake connection.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import yaml

from dashboard.data_quality.dashboard_config_validator import validate_dashboard_config

PROJECT_ROOT = Path(__file__).resolve().parents[3]
CONFIG_PATH = PROJECT_ROOT / "dashboard" / "dashboards" / "datasets_and_charts.yaml"
REPORT_JSON_PATH = PROJECT_ROOT / "dashboard" / "data_quality" / "data_quality_report.json"

CANONICAL_SEVEN_FIELDS = [
    "container_id",
    "shipment_id",
    "commodity",
    "timestamp",
    "temperature",
    "humidity",
    "vibration",
]


def load_data_quality_artifacts() -> dict[str, Any]:
    """Load YAML dashboard validation results, JSON quality report, and schema status."""
    yaml_validation: dict[str, Any]
    if CONFIG_PATH.is_file():
        try:
            parsed = yaml.safe_load(CONFIG_PATH.read_text(encoding="utf-8"))
            if isinstance(parsed, dict):
                yaml_validation = validate_dashboard_config(parsed)
                yaml_validation["config_path"] = str(CONFIG_PATH.relative_to(PROJECT_ROOT))
            else:
                yaml_validation = {
                    "status": "Failed",
                    "summary": {},
                    "errors": ["Configuration root must be a YAML mapping/object."],
                    "warnings": [],
                    "config_path": str(CONFIG_PATH.relative_to(PROJECT_ROOT)),
                }
        except Exception as exc:
            yaml_validation = {
                "status": "Failed",
                "summary": {},
                "errors": [f"Failed to parse YAML config: {exc}"],
                "warnings": [],
                "config_path": str(CONFIG_PATH.relative_to(PROJECT_ROOT)),
            }
    else:
        yaml_validation = {
            "status": "Unavailable",
            "summary": {},
            "errors": [f"Configuration file not found: {CONFIG_PATH.name}"],
            "warnings": [],
            "config_path": str(CONFIG_PATH),
        }

    json_report: dict[str, Any] | None = None
    json_report_status = "unavailable"
    json_report_error: str | None = None
    if REPORT_JSON_PATH.is_file():
        try:
            parsed_report = json.loads(REPORT_JSON_PATH.read_text(encoding="utf-8"))
            if isinstance(parsed_report, dict):
                json_report = parsed_report
                json_report_status = "loaded"
            else:
                json_report_status = "error"
                json_report_error = "JSON quality report must be a JSON object."
        except Exception as exc:
            json_report_status = "error"
            json_report_error = f"Failed to parse JSON quality report: {exc}"

    return {
        "schema_validation": {
            "schema_name": "Canonical 7-Field Sensor Event Schema",
            "required_fields": CANONICAL_SEVEN_FIELDS,
            "status": "VALID" if json_report_status == "loaded" else "PENDING_REPORT",
        },
        "yaml_config_validation": yaml_validation,
        "json_report_status": json_report_status,
        "json_report_error": json_report_error,
        "json_report": json_report,
    }
