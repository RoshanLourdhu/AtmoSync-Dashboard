"""Unit tests for continuous sensor simulation CLI and streaming runner."""
from __future__ import annotations

import json
from unittest.mock import MagicMock, patch

import pytest

from sensor_simulator.simulator import (
    build_cli_parser,
    main,
    run_continuous_simulation,
)
from streaming.producer.producer import ProducerStats


def test_cli_parser_defaults_and_overrides() -> None:
    parser = build_cli_parser()
    defaults = parser.parse_args([])
    assert defaults.interval == 5.0
    assert defaults.max_cycles is None
    assert defaults.topic is None
    assert defaults.dry_run is False

    custom = parser.parse_args(
        ["--interval", "2.5", "--max-cycles", "4", "--topic", "container-sensor-data", "--dry-run"]
    )
    assert custom.interval == 2.5
    assert custom.max_cycles == 4
    assert custom.topic == "container-sensor-data"
    assert custom.dry_run is True


def test_run_continuous_simulation_dry_run_emits_valid_batches(capsys: pytest.CaptureFixture[str]) -> None:
    summary = run_continuous_simulation(interval_seconds=0.0, max_cycles=2, dry_run=True)
    assert summary == {"produced": 6, "delivered": 0, "failed": 0}

    lines = [line for line in capsys.readouterr().out.splitlines() if line.strip()]
    assert len(lines) == 6
    first = json.loads(lines[0])
    assert set(first.keys()) == {
        "container_id",
        "shipment_id",
        "commodity",
        "temperature",
        "humidity",
        "vibration",
        "timestamp",
    }


def test_run_continuous_simulation_streams_via_kafka_producer() -> None:
    mock_stats = ProducerStats(produced=9, delivered=9, produce_failed=0, delivery_failed=0)
    mock_producer = MagicMock()
    mock_producer.stream_simulation.return_value = mock_stats

    with patch("streaming.producer.producer.SensorKafkaProducer", return_value=mock_producer):
        summary = run_continuous_simulation(
            interval_seconds=0.0,
            max_cycles=3,
            topic="container-sensor-data",
            dry_run=False,
        )

    assert summary == {"produced": 9, "delivered": 9, "failed": 0}
    mock_producer.stream_simulation.assert_called_once()
    kwargs = mock_producer.stream_simulation.call_args.kwargs
    assert kwargs["max_cycles"] == 3
    assert kwargs["interval_seconds"] == 0.0
    assert kwargs["topic"] == "container-sensor-data"


def test_run_continuous_simulation_rejects_negative_interval() -> None:
    with pytest.raises(ValueError, match="interval_seconds"):
        run_continuous_simulation(interval_seconds=-1.0, dry_run=True)


def test_cli_main_dry_run_exit_zero() -> None:
    rc = main(["--interval", "0", "--max-cycles", "1", "--dry-run"])
    assert rc == 0
