"""Unit tests for AtmoSync critical container alerting."""
from __future__ import annotations

from unittest.mock import patch

import pytest

from shared.alerting import (
    AlertDeliveryResult,
    ConsoleAlertNotifier,
    CriticalAlert,
    CriticalAlertManager,
    EmailAlertNotifier,
    SlackWebhookNotifier,
)


def _sample_record(
    container_id: str = "C003",
    risk_level: str = "CRITICAL",
    timestamp: str = "2026-11-30T10:37:46Z",
) -> dict:
    return {
        "CONTAINER_ID": container_id,
        "SHIPMENT_ID": "SHIP-1003",
        "COMMODITY": "Bananas",
        "RISK_LEVEL": risk_level,
        "RECORDED_AT": timestamp,
        "SPOILAGE_SCORE": 0.7,
        "ESTIMATED_TIME_TO_SPOILAGE_HOURS": 65.4,
        "RECOMMENDED_DESTINATION": "Chennai",
    }


def test_critical_alert_triggered_with_required_fields() -> None:
    mgr = CriticalAlertManager(notifier=ConsoleAlertNotifier())
    results = mgr.evaluate_records([
        _sample_record(container_id="C001", risk_level="NORMAL"),
        _sample_record(container_id="C003", risk_level="CRITICAL"),
    ])

    assert len(results) == 1
    res = results[0]
    assert res.status == "DELIVERED"
    assert res.channel == "console"
    assert res.alert.container_id == "C003"
    assert res.alert.shipment_id == "SHIP-1003"
    assert res.alert.commodity == "Bananas"
    assert res.alert.risk_level == "CRITICAL"
    assert res.alert.timestamp == "2026-11-30T10:37:46Z"


def test_duplicate_alerts_suppressed_for_same_container_and_timestamp() -> None:
    mgr = CriticalAlertManager(notifier=ConsoleAlertNotifier())
    rec = _sample_record()

    first = mgr.evaluate_records([rec])
    second = mgr.evaluate_records([rec])
    newer = mgr.evaluate_records([_sample_record(timestamp="2026-11-30T10:38:00Z")])

    assert first[0].status == "DELIVERED"
    assert second[0].status == "SKIPPED_DUPLICATE"
    assert newer[0].status == "DELIVERED"


def test_unconfigured_slack_and_email_do_not_claim_delivery(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("ATMOSYNC_SLACK_WEBHOOK_URL", raising=False)
    monkeypatch.delenv("ATMOSYNC_SMTP_HOST", raising=False)
    monkeypatch.delenv("ATMOSYNC_ALERT_EMAIL_FROM", raising=False)
    monkeypatch.delenv("ATMOSYNC_ALERT_EMAIL_TO", raising=False)

    alert = CriticalAlert(
        container_id="C003",
        shipment_id="SHIP-1003",
        commodity="Bananas",
        risk_level="CRITICAL",
        timestamp="2026-11-30T10:37:46Z",
    )

    slack_res = SlackWebhookNotifier().send(alert)
    email_res = EmailAlertNotifier().send(alert)
    assert slack_res.status == "NOT_CONFIGURED"
    assert email_res.status == "NOT_CONFIGURED"


def test_notifier_failure_handled_gracefully_and_not_marked_sent() -> None:
    class BrokenNotifier:
        channel_name = "broken"

        def send(self, alert: CriticalAlert) -> AlertDeliveryResult:
            raise RuntimeError("network unreachable")

    mgr = CriticalAlertManager(notifier=BrokenNotifier())
    res = mgr.evaluate_records([_sample_record()])
    assert len(res) == 1
    assert res[0].status == "FAILED"
    assert "network unreachable" in res[0].detail

    # Because delivery failed, a retry for the same key is not suppressed as duplicate.
    retry = mgr.evaluate_records([_sample_record()])
    assert retry[0].status == "FAILED"


def test_slack_notifier_http_error_returns_failed() -> None:
    notifier = SlackWebhookNotifier(webhook_url="https://example.invalid/webhook")
    alert = CriticalAlert("C003", "SHIP-1003", "Bananas", "CRITICAL", "2026-11-30T10:37:46Z")

    with patch("urllib.request.urlopen", side_effect=OSError("connection refused")):
        res = notifier.send(alert)
    assert res.status == "FAILED"
    assert "connection refused" in res.detail
