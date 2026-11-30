"""
AtmoSync Sensor Simulator Module.

Generates continuous IoT sensor readings for refrigerated transport containers.
Preserves Sam Roshan's continuous environmental physics, mean-reverting drift,
sensor noise, and transport anomaly injection, while standardizing emitted payloads
to strictly conform to `shared/schemas/sensor_reading.schema.json`.
"""

from __future__ import annotations

import csv
from pathlib import Path
import random
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from shared.validation import validate_sensor_event

CSV_FIELDNAMES = [
    "container_id",
    "shipment_id",
    "commodity",
    "temperature",
    "humidity",
    "vibration",
    "timestamp",
]


def export_events_to_csv(
    events: list[dict[str, Any]],
    filepath: str | Path,
    include_header: bool = True,
) -> int:
    """
    Exports a list of schema-valid sensor telemetry events to a CSV file.
    Enforces official 7-field contract ordering.

    Args:
        events: List of validated sensor event dictionaries.
        filepath: Destination path for the CSV output.
        include_header: Whether to write the header row.

    Returns:
        int: Number of rows written.
    """
    path = Path(filepath)
    path.parent.mkdir(parents=True, exist_ok=True)
    write_header = include_header and (not path.exists() or path.stat().st_size == 0)

    with path.open("a" if path.exists() and not include_header else "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=CSV_FIELDNAMES)
        if write_header:
            writer.writeheader()
        for ev in events:
            validate_sensor_event(ev)
            writer.writerow({k: ev.get(k) for k in CSV_FIELDNAMES})

    return len(events)

# Baseline container registry with target parameters and shipment mappings
DEFAULT_CONTAINERS: list[dict[str, Any]] = [
    {
        "container_id": "C001",
        "shipment_id": "SHIP-1001",
        "commodity": "Avocados",
        "temp_target": 5.5,
        "temp_max": 8.0,
    },
    {
        "container_id": "C002",
        "shipment_id": "SHIP-1002",
        "commodity": "Mangoes",
        "temp_target": 8.0,
        "temp_max": 10.5,
    },
    {
        "container_id": "C003",
        "shipment_id": "SHIP-1003",
        "commodity": "Bananas",
        "temp_target": 13.0,
        "temp_max": 15.0,
    },
]


def clamp(value: float, low: float, high: float) -> float:
    """Clamps a floating-point value within [low, high]."""
    return max(low, min(high, value))


@dataclass
class ContainerState:
    temperature: float
    humidity: float
    vibration: float


class SensorSimulator:
    """
    Simulates real-time IoT environmental readings across monitored containers.
    Preserves Sam's physical simulation equations while strictly conforming
    to the official AtmoSync JSON schema.
    """

    def __init__(
        self,
        containers: list[dict[str, Any]] | None = None,
        initial_states: dict[str, ContainerState] | None = None,
    ) -> None:
        self.containers = containers or [dict(c) for c in DEFAULT_CONTAINERS]
        if initial_states is not None:
            self.state = initial_states
        else:
            self.state = {
                "C001": ContainerState(temperature=5.5, humidity=85.0, vibration=0.15),
                "C002": ContainerState(temperature=8.0, humidity=78.0, vibration=0.12),
                "C003": ContainerState(temperature=13.0, humidity=82.0, vibration=0.18),
            }
            # Initialize any unlisted container with baseline targets
            for c in self.containers:
                cid = c["container_id"]
                if cid not in self.state:
                    self.state[cid] = ContainerState(
                        temperature=float(c.get("temp_target", 8.0)),
                        humidity=80.0,
                        vibration=0.15,
                    )

    def generate_event(
        self,
        container: dict[str, Any],
        timestamp: str | None = None,
    ) -> dict[str, Any]:
        """
        Advances the physical state for a single container and returns a schema-valid event.
        """
        cid = container["container_id"]
        st = self.state[cid]
        temp_target = float(container.get("temp_target", 8.0))

        # Mean-reverting environmental drift + sensor noise (Sam's dynamic equation)
        st.temperature += (temp_target - st.temperature) * 0.15 + random.uniform(-0.25, 0.3)
        st.humidity += random.uniform(-0.6, 0.6)
        st.vibration += (0.15 - st.vibration) * 0.25 + random.uniform(-0.02, 0.03)

        # Inject realistic transport anomalies
        anomaly = random.choices(
            ["NONE", "TEMP_SPIKE", "HIGH_VIBRATION", "SENSOR_FAULT"],
            weights=[82, 9, 6, 3],
        )[0]

        if anomaly == "TEMP_SPIKE":
            st.temperature += random.uniform(2.5, 4.5)
        elif anomaly == "HIGH_VIBRATION":
            st.vibration = random.uniform(0.32, 0.55)

        # Apply realistic physical boundary clamping
        st.temperature = round(clamp(st.temperature, 1.0, 25.0), 2)
        st.humidity = round(clamp(st.humidity, 45.0, 98.0), 2)
        st.vibration = round(clamp(st.vibration, 0.02, 1.0), 3)

        # Use RFC 3339 formatted UTC timestamp conforming to schema pattern
        if timestamp is None:
            event_timestamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        else:
            event_timestamp = timestamp

        event = {
            "container_id": cid,
            "shipment_id": str(container["shipment_id"]),
            "commodity": str(container["commodity"]),
            "temperature": float(st.temperature),
            "humidity": float(st.humidity),
            "vibration": float(st.vibration),
            "timestamp": event_timestamp,
        }

        # Verify strict compliance
        validate_sensor_event(event)
        return event

    def generate_batch(
        self,
        timestamp: str | None = None,
    ) -> list[dict[str, Any]]:
        """Generates one event for each registered container."""
        return [
            self.generate_event(container, timestamp=timestamp)
            for container in self.containers
        ]

    def export_to_csv(
        self,
        filepath: str | Path,
        num_batches: int = 1,
        include_header: bool = True,
    ) -> int:
        """
        Generates `num_batches` of sensor events and exports them to a CSV file.

        Args:
            filepath: Destination CSV file path.
            num_batches: Number of generation rounds to execute.
            include_header: Whether to include the CSV header row.

        Returns:
            int: Total number of records exported.
        """
        all_events: list[dict[str, Any]] = []
        for _ in range(max(1, num_batches)):
            all_events.extend(self.generate_batch())
        return export_events_to_csv(all_events, filepath, include_header=include_header)


def build_cli_parser():
    """Build argument parser for continuous sensor simulation and streaming."""
    import argparse

    parser = argparse.ArgumentParser(
        description="AtmoSync continuous IoT sensor simulator and Kafka streamer."
    )
    parser.add_argument(
        "--interval",
        type=float,
        default=5.0,
        help="Seconds between generated sensor batches (default: 5.0).",
    )
    parser.add_argument(
        "--max-cycles",
        type=int,
        default=None,
        help="Optional maximum number of batches to emit before exiting cleanly.",
    )
    parser.add_argument(
        "--topic",
        type=str,
        default=None,
        help="Target Kafka topic (defaults to KAFKA_TOPIC_SENSOR_DATA or container-sensor-data).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Generate and print sensor events without publishing to Kafka.",
    )
    return parser


def run_continuous_simulation(
    *,
    interval_seconds: float = 5.0,
    max_cycles: int | None = None,
    topic: str | None = None,
    dry_run: bool = False,
) -> dict[str, int]:
    """Run continuous sensor generation (and Kafka streaming unless dry_run=True)."""
    import json
    import logging
    import signal
    import threading
    import time

    if interval_seconds < 0:
        raise ValueError("interval_seconds must be >= 0.")

    logger = logging.getLogger("atmosync.simulator")
    simulator = SensorSimulator()
    stop_event = threading.Event()

    def _handle_signal(_signum: int, _frame: Any) -> None:
        logger.info("Shutdown signal received; stopping continuous simulation.")
        stop_event.set()

    is_main_thread = threading.current_thread() is threading.main_thread()
    previous_sigint = signal.getsignal(signal.SIGINT) if is_main_thread else None
    if is_main_thread:
        signal.signal(signal.SIGINT, _handle_signal)

    try:
        if dry_run:
            generated = 0
            cycles = 0
            while not stop_event.is_set():
                if max_cycles is not None and cycles >= max_cycles:
                    break
                batch = simulator.generate_batch()
                generated += len(batch)
                cycles += 1
                for ev in batch:
                    print(json.dumps(ev), flush=True)
                if interval_seconds > 0 and (max_cycles is None or cycles < max_cycles):
                    stop_event.wait(timeout=interval_seconds)
            logger.info(
                "Dry-run simulation stopped: generated=%d, delivered=0, failed=0",
                generated,
            )
            return {"produced": generated, "delivered": 0, "failed": 0}

        from streaming.producer.producer import ProducerConfig, SensorKafkaProducer

        cfg = ProducerConfig.from_env()
        if topic:
            cfg.topic = topic
        producer = SensorKafkaProducer(config=cfg)
        stats = producer.stream_simulation(
            simulator,
            max_cycles=max_cycles,
            interval_seconds=interval_seconds,
            stop_event=stop_event,
            topic=cfg.topic,
        )
        summary = {
            "produced": stats.produced,
            "delivered": stats.delivered,
            "failed": stats.failed,
        }
        logger.info(
            "Continuous simulation summary: generated=%d, delivered=%d, failed=%d",
            summary["produced"],
            summary["delivered"],
            summary["failed"],
        )
        return summary
    finally:
        if is_main_thread and previous_sigint is not None:
            signal.signal(signal.SIGINT, previous_sigint)


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint for continuous AtmoSync sensor simulation."""
    import logging

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    args = build_cli_parser().parse_args(argv)
    run_continuous_simulation(
        interval_seconds=args.interval,
        max_cycles=args.max_cycles,
        topic=args.topic,
        dry_run=args.dry_run,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
