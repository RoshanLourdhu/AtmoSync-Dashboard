"""Unit tests for the supporting Streamlit Data Quality Monitor."""

import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Tuple

import pytest

# Ensure repository root is importable when pytest runs from any working directory.
REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from dashboard import streamlit_app


class _DummyColumn:
    def __init__(self, metrics: List[Tuple[str, Any]]):
        self._metrics = metrics

    def metric(self, label: str, value: Any) -> None:
        self._metrics.append((label, value))


class _DummyStreamlit:
    """Minimal Streamlit double for headless page-rendering tests."""

    def __init__(self, button_pressed: bool = False):
        self.headers: List[str] = []
        self.subheaders: List[str] = []
        self.errors: List[str] = []
        self.warnings: List[str] = []
        self.infos: List[str] = []
        self.successes: List[str] = []
        self.metrics: List[Tuple[str, Any]] = []
        self.codes: List[Tuple[str, str]] = []
        self.jsons: List[Any] = []
        self.downloads: List[Dict[str, Any]] = []
        self.writes: List[str] = []
        self._button_pressed = button_pressed

    def header(self, text: str) -> None:
        self.headers.append(text)

    def subheader(self, text: str) -> None:
        self.subheaders.append(text)

    def error(self, text: str) -> None:
        self.errors.append(text)

    def warning(self, text: str) -> None:
        self.warnings.append(text)

    def info(self, text: str) -> None:
        self.infos.append(text)

    def success(self, text: str) -> None:
        self.successes.append(text)

    def write(self, text: str) -> None:
        self.writes.append(text)

    def columns(self, count: int) -> List[_DummyColumn]:
        return [_DummyColumn(self.metrics) for _ in range(count)]

    def button(self, _label: str) -> bool:
        return self._button_pressed

    def code(self, body: str, language: str = "") -> None:
        self.codes.append((body, language))

    def json(self, body: Any) -> None:
        self.jsons.append(body)

    def download_button(self, **kwargs: Any) -> None:
        self.downloads.append(kwargs)


def test_load_yaml_config_valid(tmp_path: Path) -> None:
    cfg = tmp_path / "valid.yaml"
    cfg.write_text("datasets:\n  - name: ds1\ncharts: []\n", encoding="utf-8")

    data, err = streamlit_app.load_yaml_config(cfg)
    assert err is None
    assert data == {"datasets": [{"name": "ds1"}], "charts": []}


def test_load_yaml_config_missing_and_malformed(tmp_path: Path) -> None:
    missing = tmp_path / "missing.yaml"
    data, err = streamlit_app.load_yaml_config(missing)
    assert data is None
    assert err is not None and "not found" in err

    bad_yaml = tmp_path / "bad.yaml"
    bad_yaml.write_text("datasets: [unclosed", encoding="utf-8")
    data, err = streamlit_app.load_yaml_config(bad_yaml)
    assert data is None
    assert err is not None and "Failed to parse" in err

    list_yaml = tmp_path / "list.yaml"
    list_yaml.write_text("- item1\n- item2\n", encoding="utf-8")
    data, err = streamlit_app.load_yaml_config(list_yaml)
    assert data is None
    assert err == "Configuration root must be a YAML mapping/object."


def test_load_quality_report_from_valid_file(tmp_path: Path) -> None:
    report_file = tmp_path / "report.json"
    expected = {"total_records": 10, "quality_score": 95.0}
    report_file.write_text(json.dumps(expected), encoding="utf-8")

    report, source, notice = streamlit_app.load_quality_report_with_status(report_file)
    assert report == expected
    assert source == "file"
    assert notice is None


def test_load_quality_report_fallback_on_missing_empty_malformed_and_nondict(
    tmp_path: Path,
) -> None:
    fallback_payload = {"total_records": 4, "quality_score": 75.0}
    fallback = lambda: fallback_payload

    # Missing file falls back cleanly without warning
    report, source, notice = streamlit_app.load_quality_report_with_status(
        tmp_path / "absent.json", fallback_fn=fallback
    )
    assert report == fallback_payload
    assert source == "sample"
    assert notice is None

    # Empty file falls back with warning
    empty_file = tmp_path / "empty.json"
    empty_file.write_text("   \n", encoding="utf-8")
    report, source, notice = streamlit_app.load_quality_report_with_status(
        empty_file, fallback_fn=fallback
    )
    assert report == fallback_payload
    assert source == "sample"
    assert notice is not None and "empty" in notice

    # Malformed JSON falls back with warning
    bad_json = tmp_path / "bad.json"
    bad_json.write_text("{not valid json", encoding="utf-8")
    report, source, notice = streamlit_app.load_quality_report_with_status(
        bad_json, fallback_fn=fallback
    )
    assert report == fallback_payload
    assert source == "sample"
    assert notice is not None and "Failed to load" in notice

    # Non-dict JSON root falls back with warning
    list_json = tmp_path / "list.json"
    list_json.write_text("[1, 2, 3]", encoding="utf-8")
    report, source, notice = streamlit_app.load_quality_report_with_status(
        list_json, fallback_fn=fallback
    )
    assert report == fallback_payload
    assert source == "sample"
    assert notice is not None and "JSON object" in notice


def test_load_quality_report_error_when_fallback_fails(tmp_path: Path) -> None:
    bad_json = tmp_path / "bad.json"
    bad_json.write_text("{oops", encoding="utf-8")

    def broken_fallback() -> Dict[str, Any]:
        raise RuntimeError("generator unavailable")

    report, source, notice = streamlit_app.load_quality_report_with_status(
        bad_json, fallback_fn=broken_fallback
    )
    assert report is None
    assert source == "error"
    assert notice is not None
    assert "Failed to load" in notice
    assert "generator unavailable" in notice


def test_summarize_quality_issues_handles_empty_and_malformed_outliers() -> None:
    empty_summary = streamlit_app.summarize_quality_issues({"total_records": 0})
    assert empty_summary["is_empty"] is True
    assert empty_summary["total_records"] == 0
    assert empty_summary["valid_outliers"] == {}
    assert empty_summary["has_malformed_outliers"] is False

    mixed_summary = streamlit_app.summarize_quality_issues(
        {
            "total_records": 5,
            "quality_score": 80.0,
            "invalid_temperature_records": 2,
            "invalid_vibration_records": 1,
            "invalid_numeric_values": 3,
            "outliers": {"temperature": 2, "bad_bool": True, "bad_str": "x"},
        }
    )
    assert mixed_summary["is_empty"] is False
    assert mixed_summary["invalid_temperature_records"] == 2
    assert mixed_summary["invalid_vibration_records"] == 1
    assert mixed_summary["invalid_numeric_values"] == 3
    assert mixed_summary["valid_outliers"] == {"temperature": 2.0}
    assert mixed_summary["has_malformed_outliers"] is True

    non_dict_outliers = streamlit_app.summarize_quality_issues(
        {"total_records": 1, "outliers": ["unexpected"]}
    )
    assert non_dict_outliers["valid_outliers"] == {}
    assert non_dict_outliers["has_malformed_outliers"] is True


def test_page_data_quality_empty_and_fallback_banners(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dummy_st = _DummyStreamlit()
    monkeypatch.setattr(streamlit_app, "st", dummy_st)
    monkeypatch.setattr(streamlit_app, "pd", None)
    monkeypatch.setattr(streamlit_app, "px", None)
    monkeypatch.setattr(
        streamlit_app,
        "load_quality_report_with_status",
        lambda: (
            {
                "total_records": 0,
                "quality_score": 100.0,
                "outliers": {"temperature": "bad"},
            },
            "sample",
            "Report file 'data_quality_report.json' is empty; falling back to sample report.",
        ),
    )

    streamlit_app.page_data_quality()

    assert dummy_st.headers == ["Data Quality"]
    assert any("empty; falling back" in w for w in dummy_st.warnings)
    assert any("Dataset contains 0 records" in w for w in dummy_st.warnings)
    assert any("non-numeric or malformed" in w for w in dummy_st.warnings)
    assert any("built-in sample" in i for i in dummy_st.infos)
    metric_labels = [label for label, _ in dummy_st.metrics]
    assert "Invalid Temperature" in metric_labels
    assert "Invalid Vibration" in metric_labels
    assert "Invalid Numeric" in metric_labels


def test_page_reports_renders_json_and_download(monkeypatch: pytest.MonkeyPatch) -> None:
    dummy_st = _DummyStreamlit()
    monkeypatch.setattr(streamlit_app, "st", dummy_st)
    payload = {"total_records": 3, "quality_score": 90.0}
    monkeypatch.setattr(
        streamlit_app,
        "load_quality_report_with_status",
        lambda: (payload, "file", None),
    )

    streamlit_app.page_reports()

    assert dummy_st.headers == ["Reports"]
    assert len(dummy_st.codes) == 1
    assert json.loads(dummy_st.codes[0][0]) == payload
    assert len(dummy_st.downloads) == 1
    assert dummy_st.downloads[0]["file_name"] == "data_quality_report.json"


def test_page_overview_validation_failure_uses_error_banner(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    cfg = tmp_path / "datasets_and_charts.yaml"
    cfg.write_text("datasets: []\ncharts: []\nfilters: []\n", encoding="utf-8")

    dummy_st = _DummyStreamlit(button_pressed=True)
    monkeypatch.setattr(streamlit_app, "st", dummy_st)
    monkeypatch.setattr(streamlit_app, "CONFIG_PATH", cfg)
    monkeypatch.setattr(
        streamlit_app,
        "load_config_validator",
        lambda: (lambda _cfg: {"errors": ["Missing dataset"], "warnings": []}),
    )

    streamlit_app.page_overview()

    assert any("FAIL" in e for e in dummy_st.errors)
    assert dummy_st.successes == []
