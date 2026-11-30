"""Critical container spoilage-risk alerting package (separate from 7-field Kafka contract)."""

from shared.alerting.critical_alerts import (
    AlertDeliveryResult,
    AlertNotifier,
    ConsoleAlertNotifier,
    CriticalAlert,
    CriticalAlertManager,
    EmailAlertNotifier,
    SlackWebhookNotifier,
)

__all__ = [
    "AlertDeliveryResult",
    "AlertNotifier",
    "ConsoleAlertNotifier",
    "CriticalAlert",
    "CriticalAlertManager",
    "EmailAlertNotifier",
    "SlackWebhookNotifier",
]
