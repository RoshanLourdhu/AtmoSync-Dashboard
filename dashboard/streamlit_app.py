"""Streamlit application for AtmoSync – Data Quality Monitor.

Integrates existing configuration validation and data‑quality report generation.
The app provides four main sections via a sidebar:

1. Overview – high‑level counts and a validation trigger.
2. Configuration Validation – runs the dashboard config validator and displays
   results, errors and warnings.
3. Data Quality – generates (or loads) a data‑quality report and visualises the
   key metrics and outlier statistics.
4. Reports – shows the raw JSON report and offers a download button.
5. About – project description.

All heavy lifting (validation, report generation) re‑uses the existing
functions in ``dashboard_config_validator.py`` and ``report_generator.py``.
"""

import json
import pathlib
from typing import Any, Callable, Dict, List, Optional, Tuple

import yaml

try:
    import streamlit as st
except ImportError:  # pragma: no cover - allows headless unit testing
    st = None  # type: ignore[assignment]

try:
    import pandas as pd
except ImportError:  # pragma: no cover - optional for headless environments
    pd = None  # type: ignore[assignment]

try:
    import plotly.express as px
except ImportError:  # pragma: no cover - optional for headless environments
    px = None  # type: ignore[assignment]

# ---------------------------------------------------------------------------
# Helper paths – keep them relative to this file for portability.
# ---------------------------------------------------------------------------
ROOT_DIR = pathlib.Path(__file__).parent
CONFIG_PATH = ROOT_DIR / "dashboards" / "datasets_and_charts.yaml"
REPORT_JSON_PATH = ROOT_DIR / "data_quality" / "data_quality_report.json"

SAMPLE_SENSOR_DATA: List[Dict[str, Any]] = [
    {
        "container_id": "C101",
        "shipment_id": "SHIP-001",
        "commodity": "Bananas",
        "timestamp": "2026-11-20T10:00:00Z",
        "temperature": 14.5,
        "humidity": 85.0,
        "vibration": 0.15,
    },
    {
        "container_id": "C102",
        "shipment_id": "SHIP-002",
        "commodity": "Vaccines",
        "timestamp": "2026-11-20T10:05:00Z",
        "temperature": 4.0,
        "humidity": 50.0,
        "vibration": 0.05,
    },
    {
        "container_id": "C101",
        "shipment_id": "SHIP-001",
        "commodity": "Bananas",
        "timestamp": "2026-11-20T10:00:00Z",
        "temperature": 14.5,
        "humidity": 85.0,
        "vibration": 0.15,
    },
    {
        "container_id": "C103",
        "shipment_id": "SHIP-003",
        "commodity": "Fresh Fish",
        "timestamp": "invalid-date",
        "temperature": 100.0,
        "humidity": 120.0,
        "vibration": -1.0,
    },
]


def _cache_resource(fn: Callable[..., Any]) -> Callable[..., Any]:
    """Apply st.cache_resource when Streamlit is available."""
    if st is not None and hasattr(st, "cache_resource"):
        return st.cache_resource(show_spinner=False)(fn)
    return fn


# ---------------------------------------------------------------------------
# Lazy imports of the project's business logic (kept outside the top‑level
# to avoid import‑time side effects when the module is imported by the test
# suite).
# ---------------------------------------------------------------------------
@_cache_resource
def load_config_validator():
    from dashboard.data_quality.dashboard_config_validator import (
        validate_dashboard_config,
    )

    return validate_dashboard_config


@_cache_resource
def load_report_generator():
    from dashboard.data_quality import report_generator as rg

    gen_fn = getattr(rg, "generate_quality_report", None) or getattr(
        rg, "generate_quality_report_new"
    )
    return gen_fn, rg.export_report


# ---------------------------------------------------------------------------
# Pure, testable data-loading and validation helpers
# ---------------------------------------------------------------------------
def load_yaml_config(
    config_path: pathlib.Path = CONFIG_PATH,
) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """Load and validate the root structure of a YAML dashboard config."""
    if not config_path.is_file():
        return None, f"Configuration file not found: {config_path}"
    try:
        raw_text = config_path.read_text(encoding="utf-8")
        parsed = yaml.safe_load(raw_text)
    except Exception as exc:
        return None, f"Failed to parse configuration file: {exc}"

    if parsed is None:
        return {}, None
    if not isinstance(parsed, dict):
        return None, "Configuration root must be a YAML mapping/object."
    return parsed, None


def _generate_sample_quality_report() -> Dict[str, Any]:
    """Generate a quality report using the built-in sample sensor records."""
    generate_report, _ = load_report_generator()
    return generate_report(SAMPLE_SENSOR_DATA)


def load_quality_report_with_status(
    report_path: pathlib.Path = REPORT_JSON_PATH,
    fallback_fn: Optional[Callable[[], Dict[str, Any]]] = None,
) -> Tuple[Optional[Dict[str, Any]], str, Optional[str]]:
    """Load a JSON quality report or fall back to sample generation.

    Returns ``(report, source, warning_or_error)`` where ``source`` is one of
    ``"file"``, ``"sample"``, or ``"error"``.
    """
    warning: Optional[str] = None
    if report_path.is_file():
        try:
            raw_text = report_path.read_text(encoding="utf-8").strip()
            if not raw_text:
                warning = (
                    f"Report file '{report_path.name}' is empty; "
                    "falling back to sample report."
                )
            else:
                parsed = json.loads(raw_text)
                if isinstance(parsed, dict):
                    return parsed, "file", None
                warning = (
                    f"Report file '{report_path.name}' must contain a JSON object; "
                    "falling back to sample report."
                )
        except (OSError, json.JSONDecodeError) as exc:
            warning = (
                f"Failed to load '{report_path.name}' ({exc}); "
                "falling back to sample report."
            )

    generator = fallback_fn or _generate_sample_quality_report
    try:
        generated = generator()
        if isinstance(generated, dict):
            return generated, "sample", warning
        err = "Fallback report generator did not return a JSON object."
    except Exception as exc:
        err = f"Fallback report generation failed: {exc}"

    combined_error = f"{warning} {err}".strip() if warning else err
    return None, "error", combined_error


def _load_or_generate_quality_report() -> Dict[str, Any]:
    """Return a quality report dict (backward-compatible wrapper)."""
    report, _, _ = load_quality_report_with_status()
    return report or {}


def _safe_int(value: Any, default: int = 0) -> int:
    if isinstance(value, bool):
        return default
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _safe_float(value: Any, default: float = 0.0) -> float:
    if isinstance(value, bool):
        return default
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def summarize_quality_issues(report: Dict[str, Any]) -> Dict[str, Any]:
    """Extract normalized quality metrics and validate outlier structure."""
    total_records = _safe_int(report.get("total_records", 0))
    outliers_raw = report.get("outliers", {})
    valid_outliers: Dict[str, float] = {}
    has_malformed_outliers = False

    if outliers_raw is None:
        outliers_raw = {}
    if not isinstance(outliers_raw, dict):
        has_malformed_outliers = True
    else:
        for key, val in outliers_raw.items():
            if isinstance(val, (int, float)) and not isinstance(val, bool):
                valid_outliers[str(key)] = float(val)
            else:
                has_malformed_outliers = True

    return {
        "total_records": total_records,
        "is_empty": total_records == 0,
        "quality_score": _safe_float(report.get("quality_score", 0.0)),
        "missing_values": _safe_int(report.get("missing_values", 0)),
        "duplicate_records": _safe_int(report.get("duplicate_records", 0)),
        "invalid_timestamps": _safe_int(report.get("invalid_timestamps", 0)),
        "invalid_numeric_values": _safe_int(report.get("invalid_numeric_values", 0)),
        "invalid_temperature_records": _safe_int(
            report.get("invalid_temperature_records", 0)
        ),
        "invalid_humidity_records": _safe_int(
            report.get("invalid_humidity_records", 0)
        ),
        "invalid_vibration_records": _safe_int(
            report.get("invalid_vibration_records", 0)
        ),
        "valid_outliers": valid_outliers,
        "has_malformed_outliers": has_malformed_outliers,
    }

# ---------------------------------------------------------------------------
# UI helpers
# ---------------------------------------------------------------------------
def sidebar_nav() -> str:
    """Render the sidebar navigation and return the selected page name."""
    st.sidebar.title("AtmoSync – Data Quality Monitor")
    page = st.sidebar.radio(
        "Navigation",
        (
            "Overview",
            "Configuration Validation",
            "Data Quality",
            "Reports",
            "About",
        ),
    )
    return page

# ---------------------------------------------------------------------------
# Page implementations
# ---------------------------------------------------------------------------
def page_overview():
    st.header("Overview")
    config, config_error = load_yaml_config(CONFIG_PATH)
    if config_error is not None or config is None:
        st.error(config_error or "Unable to read configuration file.")
        return

    # Basic counts (datasets, metrics, charts, filters)
    datasets = config.get("datasets", [])
    datasets_list = datasets if isinstance(datasets, list) else []
    charts = config.get("charts", [])
    filters = config.get("filters", [])

    total_datasets = len(datasets_list)
    total_metrics = sum(
        len(ds.get("metrics", []))
        for ds in datasets_list
        if isinstance(ds, dict) and isinstance(ds.get("metrics"), list)
    )
    total_charts = len(charts) if isinstance(charts, list) else 0
    total_filters = len(filters) if isinstance(filters, list) else 0

    col1, col2, col3, col4 = st.columns(4)
    col1.metric("Datasets", total_datasets)
    col2.metric("Metrics", total_metrics)
    col3.metric("Charts", total_charts)
    col4.metric("Filters", total_filters)

    # Validation status (lazy – on button press)
    if st.button("Run Configuration Validation"):
        validate_fn = load_config_validator()
        result = validate_fn(config)
        has_errors = bool(result.get("errors"))
        status = "FAIL" if has_errors else "PASS"
        if has_errors:
            st.error(f"Validation result: **{status}**")
        else:
            st.success(f"Validation result: **{status}**")
        if result.get("errors"):
            st.error("**Errors**")
            for e in result["errors"]:
                st.write(f"- {e}")
        if result.get("warnings"):
            st.warning("**Warnings**")
            for w in result["warnings"]:
                st.write(f"- {w}")


def page_configuration_validation():
    st.header("Configuration Validation")
    config, config_error = load_yaml_config(CONFIG_PATH)
    if config_error is not None or config is None:
        st.error(config_error or "Unable to read configuration file.")
        return

    validate_fn = load_config_validator()
    result = validate_fn(config)
    status = "PASS" if not result.get("errors") else "FAIL"
    st.subheader(f"Validation Status: {status}")

    summary = result.get("summary", {})
    if summary:
        col1, col2, col3, col4 = st.columns(4)
        col1.metric("Datasets", f"{summary.get('validated_datasets',0)}/{summary.get('total_datasets',0)}")
        col2.metric("Metrics", f"{summary.get('validated_metrics',0)}/{summary.get('total_metrics',0)}")
        col3.metric("Charts", f"{summary.get('validated_charts',0)}/{summary.get('total_charts',0)}")
        col4.metric("Filters", f"{summary.get('validated_filters',0)}/{summary.get('total_filters',0)}")

    if result.get("errors"):
        st.error("**Errors**")
        for e in result["errors"]:
            st.write(f"- {e}")
    if result.get("warnings"):
        st.warning("**Warnings**")
        for w in result["warnings"]:
            st.write(f"- {w}")

def _render_report_source_notice(source: str, notice: Optional[str]) -> None:
    """Display status banners for fallback or malformed report inputs."""
    if notice:
        st.warning(notice)
    if source == "sample":
        st.info("Showing built-in sample data-quality report (no exported JSON report loaded).")


def page_data_quality():
    st.header("Data Quality")
    report, source, notice = load_quality_report_with_status()
    if report is None:
        st.error(notice or "Unable to obtain a data quality report.")
        return

    _render_report_source_notice(source, notice)
    metrics = summarize_quality_issues(report)

    if metrics["is_empty"]:
        st.warning("Dataset contains 0 records. Quality metrics reflect an empty batch.")

    # Show key KPI cards
    col1, col2, col3 = st.columns(3)
    col1.metric("Total Records", metrics["total_records"])
    col2.metric("Quality Score", f"{metrics['quality_score']}%")
    col3.metric("Missing Values", metrics["missing_values"])

    col4, col5, col6 = st.columns(3)
    col4.metric("Duplicates", metrics["duplicate_records"])
    col5.metric("Invalid Timestamps", metrics["invalid_timestamps"])
    col6.metric("Invalid Numeric", metrics["invalid_numeric_values"])

    col7, col8, col9 = st.columns(3)
    col7.metric("Invalid Temperature", metrics["invalid_temperature_records"])
    col8.metric("Invalid Humidity", metrics["invalid_humidity_records"])
    col9.metric("Invalid Vibration", metrics["invalid_vibration_records"])

    # Outliers bar chart (if present)
    if metrics["has_malformed_outliers"]:
        st.warning("Outlier breakdown contains non-numeric or malformed entries.")

    valid_outliers = metrics["valid_outliers"]
    if valid_outliers:
        st.subheader("Outlier Summary")
        if pd is not None and px is not None:
            df_out = (
                pd.DataFrame(list(valid_outliers.items()), columns=["Metric", "Count"])
                .sort_values("Count", ascending=False)
            )
            fig = px.bar(
                df_out,
                x="Metric",
                y="Count",
                color="Metric",
                title="Outlier Counts per Metric",
            )
            fig.update_layout(showlegend=False, template="plotly_dark")
            st.plotly_chart(fig, use_container_width=True)
        else:
            st.json(valid_outliers)
    else:
        st.info("No outlier information available in the report.")

    st.subheader("Full Report (JSON)")
    st.code(json.dumps(report, indent=4), language="json")


def page_reports():
    st.header("Reports")
    report, source, notice = load_quality_report_with_status()
    if report is None:
        st.warning(notice or "No report data available.")
        return

    _render_report_source_notice(source, notice)
    st.subheader("Data Quality Report JSON")
    st.code(json.dumps(report, indent=4), language="json")
    # Provide a download button – Streamlit expects bytes.
    json_bytes = json.dumps(report, indent=4).encode("utf-8")
    st.download_button(
        label="Download JSON Report",
        data=json_bytes,
        file_name="data_quality_report.json",
        mime="application/json",
    )


def page_about():
    st.header("About AtmoSync – Data Quality Monitor")
    st.markdown(
        """
        **Project Objective**
        : AtmoSync monitors micro‑climate variations inside refrigerated agricultural shipping containers.
        It uses temperature, humidity and vibration sensor data to ensure product quality and to support
        business‑intelligence decisions.

        **Role in AtmoSync Architecture**
        : Apache Superset is the primary BI and executive analytics dashboard for AtmoSync.
        This Streamlit application serves as a supporting data‑quality monitoring and
        Superset configuration‑validation UI.

        **Problem Statement**
        : Sensor streams often contain missing values, duplicates, out‑of‑range readings and timestamp
        anomalies. A systematic data‑quality assessment is required before any downstream analytics.

        **Technology Stack**
        - Python 3.11+
        - Pandas for data manipulation
        - Plotly for interactive visualisations
        - Streamlit for the supporting data‑quality web UI
        - Apache Superset (primary BI platform) with YAML configuration definitions
        - Existing validation modules (`dashboard_config_validator`, `report_generator`)
        """
    )


# ---------------------------------------------------------------------------
# Main entry point
# ---------------------------------------------------------------------------
def main():
    if st is None:
        raise RuntimeError("Streamlit is required to run the Data Quality Monitor UI.")
    st.set_page_config(page_title="AtmoSync – Data Quality Monitor", layout="wide")
    page = sidebar_nav()
    if page == "Overview":
        page_overview()
    elif page == "Configuration Validation":
        page_configuration_validation()
    elif page == "Data Quality":
        page_data_quality()
    elif page == "Reports":
        page_reports()
    elif page == "About":
        page_about()

if __name__ == "__main__":
    main()
