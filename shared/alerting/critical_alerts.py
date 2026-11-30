"""Critical container spoilage-risk alerting for AtmoSync.

Evaluates analytics mart records (e.g. FCT_ARBITRAGE_OPPORTUNITIES / FCT_SPOILAGE_RISK)
without altering the canonical seven-field Kafka sensor event schema.
"""
from __future__ import annotations

import json
import logging
import os
import smtplib
import urllib.error
import urllib.request
from dataclasses import dataclass
from email.message import EmailMessage
from typing import Any, Iterable, Protocol

logger = logging.getLogger("atmosync.alerting")


@dataclass(frozen=True)
class CriticalAlert:
    """Structured alert payload for a container reaching critical spoilage risk."""

    container_id: str
    shipment_id: str
    commodity: str
    risk_level: str
    timestamp: str
    spoilage_score: float | None = None
    estimated_time_to_spoilage_hours: float | None = None
    recommended_destination: str | None = None

    def format_message(self) -> str:
        parts = [
            f"[AtmoSync {self.risk_level} ALERT]",
            f"container={self.container_id}",
            f"shipment={self.shipment_id}",
            f"commodity={self.commodity}",
            f"timestamp={self.timestamp}",
        ]
        if self.spoilage_score is not None:
            parts.append(f"spoilage_score={self.spoilage_score:.2f}")
        if self.estimated_time_to_spoilage_hours is not None:
            parts.append(f"est_tts_hrs={self.estimated_time_to_spoilage_hours:.1f}")
        if self.recommended_destination:
            parts.append(f"recommended_dest={self.recommended_destination}")
        return " | ".join(parts)


@dataclass(frozen=True)
class AlertDeliveryResult:
    """Outcome of attempting to deliver a CriticalAlert."""

    status: str  # DELIVERED | SKIPPED_DUPLICATE | NOT_CONFIGURED | FAILED
    channel: str
    alert: CriticalAlert
    detail: str = ""


class AlertNotifier(Protocol):
    """Notification backend interface."""

    channel_name: str

    def send(self, alert: CriticalAlert) -> AlertDeliveryResult: ...


class ConsoleAlertNotifier:
    """Console/log notifier for local verification and Mid-Review demos."""

    channel_name = "console"

    def send(self, alert: CriticalAlert) -> AlertDeliveryResult:
        msg = alert.format_message()
        logger.warning(msg)
        return AlertDeliveryResult(
            status="DELIVERED",
            channel=self.channel_name,
            alert=alert,
            detail=msg,
        )


class SlackWebhookNotifier:
    """Slack incoming-webhook notifier configured via ATMOSYNC_SLACK_WEBHOOK_URL."""

    channel_name = "slack"

    def __init__(self, webhook_url: str | None = None, timeout: float = 5.0) -> None:
        self.webhook_url = (
            webhook_url
            if webhook_url is not None
            else os.getenv("ATMOSYNC_SLACK_WEBHOOK_URL", "").strip()
        )
        self.timeout = timeout

    def send(self, alert: CriticalAlert) -> AlertDeliveryResult:
        if not self.webhook_url:
            return AlertDeliveryResult(
                status="NOT_CONFIGURED",
                channel=self.channel_name,
                alert=alert,
                detail="ATMOSYNC_SLACK_WEBHOOK_URL is not configured.",
            )
        payload = json.dumps({"text": alert.format_message()}).encode("utf-8")
        req = urllib.request.Request(
            self.webhook_url,
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                return AlertDeliveryResult(
                    status="DELIVERED",
                    channel=self.channel_name,
                    alert=alert,
                    detail=f"HTTP {getattr(resp, 'status', 200)}",
                )
        except Exception as exc:
            logger.error("Slack alert delivery failed for %s: %s", alert.container_id, exc)
            return AlertDeliveryResult(
                status="FAILED",
                channel=self.channel_name,
                alert=alert,
                detail=str(exc),
            )


class EmailAlertNotifier:
    """SMTP email notifier configured via ATMOSYNC_SMTP_* environment variables."""

    channel_name = "email"

    def __init__(
        self,
        smtp_host: str | None = None,
        smtp_port: int | None = None,
        sender: str | None = None,
        recipient: str | None = None,
    ) -> None:
        self.smtp_host = (
            smtp_host if smtp_host is not None else os.getenv("ATMOSYNC_SMTP_HOST", "").strip()
        )
        self.smtp_port = smtp_port if smtp_port is not None else int(os.getenv("ATMOSYNC_SMTP_PORT", "587"))
        self.sender = (
            sender if sender is not None else os.getenv("ATMOSYNC_ALERT_EMAIL_FROM", "").strip()
        )
        self.recipient = (
            recipient if recipient is not None else os.getenv("ATMOSYNC_ALERT_EMAIL_TO", "").strip()
        )

    def send(self, alert: CriticalAlert) -> AlertDeliveryResult:
        if not (self.smtp_host and self.sender and self.recipient):
            return AlertDeliveryResult(
                status="NOT_CONFIGURED",
                channel=self.channel_name,
                alert=alert,
                detail="ATMOSYNC_SMTP_HOST / FROM / TO not configured.",
            )
        msg = EmailMessage()
        msg["Subject"] = f"AtmoSync {alert.risk_level} Alert: {alert.container_id} ({alert.commodity})"
        msg["From"] = self.sender
        msg["To"] = self.recipient
        msg.set_content(alert.format_message())
        try:
            with smtplib.SMTP(self.smtp_host, self.smtp_port, timeout=10) as client:
                client.send_message(msg)
            return AlertDeliveryResult(
                status="DELIVERED",
                channel=self.channel_name,
                alert=alert,
                detail="SMTP message sent",
            )
        except Exception as exc:
            logger.error("Email alert delivery failed for %s: %s", alert.container_id, exc)
            return AlertDeliveryResult(
                status="FAILED",
                channel=self.channel_name,
                alert=alert,
                detail=str(exc),
            )


class CriticalAlertManager:
    """Evaluates container risk records, suppresses duplicates, and dispatches alerts."""

    def __init__(
        self,
        notifier: AlertNotifier | None = None,
        trigger_levels: tuple[str, ...] = ("CRITICAL",),
    ) -> None:
        self.notifier: AlertNotifier = notifier or ConsoleAlertNotifier()
        self.trigger_levels = {lvl.upper() for lvl in trigger_levels}
        self._sent_keys: set[tuple[str, str]] = set()

    @staticmethod
    def _extract_field(record: dict[str, Any], *keys: str, default: Any = None) -> Any:
        for k in keys:
            if k in record and record[k] is not None:
                return record[k]
        return default

    def evaluate_records(self, records: Iterable[dict[str, Any]]) -> list[AlertDeliveryResult]:
        """Evaluate container risk dicts and dispatch non-duplicate alerts."""
        results: list[AlertDeliveryResult] = []
        for rec in records:
            risk = str(self._extract_field(rec, "risk_level", "RISK_LEVEL", default="")).upper()
            if risk not in self.trigger_levels:
                continue

            cid = str(self._extract_field(rec, "container_id", "CONTAINER_ID", default="UNKNOWN"))
            sid = str(self._extract_field(rec, "shipment_id", "SHIPMENT_ID", default="UNKNOWN"))
            comm = str(self._extract_field(rec, "commodity", "COMMODITY", default="UNKNOWN"))
            ts = str(self._extract_field(rec, "timestamp", "recorded_at", "RECORDED_AT", default=""))
            score = self._extract_field(rec, "spoilage_score", "SPOILAGE_SCORE")
            tts = self._extract_field(
                rec, "estimated_time_to_spoilage_hours", "ESTIMATED_TIME_TO_SPOILAGE_HOURS"
            )
            dest = self._extract_field(rec, "recommended_destination", "RECOMMENDED_DESTINATION")

            alert = CriticalAlert(
                container_id=cid,
                shipment_id=sid,
                commodity=comm,
                risk_level=risk,
                timestamp=ts,
                spoilage_score=float(score) if score is not None else None,
                estimated_time_to_spoilage_hours=float(tts) if tts is not None else None,
                recommended_destination=str(dest) if dest is not None else None,
            )

            dedup_key = (cid, ts)
            if dedup_key in self._sent_keys:
                results.append(
                    AlertDeliveryResult(
                        status="SKIPPED_DUPLICATE",
                        channel=self.notifier.channel_name,
                        alert=alert,
                        detail="Duplicate alert suppressed for container and timestamp.",
                    )
                )
                continue

            try:
                outcome = self.notifier.send(alert)
            except Exception as exc:
                outcome = AlertDeliveryResult(
                    status="FAILED",
                    channel=self.notifier.channel_name,
                    alert=alert,
                    detail=str(exc),
                )

            if outcome.status == "DELIVERED":
                self._sent_keys.add(dedup_key)
            results.append(outcome)
        return results
