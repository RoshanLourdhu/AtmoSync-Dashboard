"""Unit tests for the automated dbt scheduler (scripts/run_dbt_scheduler.py)."""
from __future__ import annotations

import logging
import subprocess
import threading
from pathlib import Path
from unittest.mock import patch

import pytest

from scripts.run_dbt_scheduler import (
    build_cli_parser,
    build_dbt_env,
    execute_dbt_run,
    main,
    run_dbt_scheduler,
    sanitize_dbt_output,
)


def test_cli_defaults_and_custom_args() -> None:
    parser = build_cli_parser()
    defaults = parser.parse_args([])
    assert defaults.interval == 60.0
    assert defaults.max_cycles is None
    assert defaults.target_schema == "ANALYTICS"
    assert defaults.with_tests is False

    custom = parser.parse_args(
        ["--interval", "30", "--max-cycles", "3", "--target-schema", "ANALYTICS", "--with-tests"]
    )
    assert custom.interval == 30.0
    assert custom.max_cycles == 3
    assert custom.target_schema == "ANALYTICS"
    assert custom.with_tests is True


def test_build_dbt_env_preserves_raw_and_sets_analytics() -> None:
    env = build_dbt_env(
        env_file=None,
        target_schema="ANALYTICS",
        base_env={"SNOWFLAKE_SCHEMA": "RAW", "PATH": "x"},
    )
    assert env["SNOWFLAKE_SCHEMA"] == "RAW"
    assert env["DBT_TARGET_SCHEMA"] == "ANALYTICS"
    assert "SNOWFLAKE_HOME" in env


def test_sanitize_dbt_output_redacts_secret_lines() -> None:
    raw = "Running dbt\npassword: supersecret\ntoken=abc\nDone. PASS=4"
    cleaned = sanitize_dbt_output(raw)
    assert "supersecret" not in cleaned
    assert "token=abc" not in cleaned
    assert "Done. PASS=4" in cleaned


def test_execute_dbt_run_success_and_failure(tmp_path: Path) -> None:
    calls: list[list[str]] = []

    def fake_ok(cmd, **_kwargs):
        calls.append(cmd)
        return subprocess.CompletedProcess(cmd, 0, stdout="Done. PASS=4", stderr="")

    with patch("scripts.run_dbt_scheduler.resolve_dbt_executable", return_value="dbt"):
        code, _ = execute_dbt_run(
            dbt_dir=tmp_path,
            profiles_dir=tmp_path,
            include_tests=True,
            runner=fake_ok,
        )
    assert code == 0
    assert len(calls) == 2
    assert calls[0][1] == "run"
    assert calls[1][1] == "test"

    def fake_fail(cmd, **_kwargs):
        return subprocess.CompletedProcess(cmd, 2, stdout="", stderr="Compilation Error")

    with patch("scripts.run_dbt_scheduler.resolve_dbt_executable", return_value="dbt"):
        code, _ = execute_dbt_run(dbt_dir=tmp_path, profiles_dir=tmp_path, runner=fake_fail)
    assert code == 2


def test_run_dbt_scheduler_max_cycles_and_nonzero_exit_on_failure() -> None:
    summary = run_dbt_scheduler(
        interval_seconds=0.0,
        max_cycles=2,
        executor=lambda **_kw: (0, 0.1),
    )
    assert summary.cycles_attempted == 2
    assert summary.succeeded == 2
    assert summary.failed == 0

    with patch("scripts.run_dbt_scheduler.run_dbt_scheduler") as mock_sched:
        mock_sched.return_value.failed = 1
        assert main(["--interval", "0", "--max-cycles", "1"]) == 1


def test_run_dbt_scheduler_graceful_shutdown_via_stop_event() -> None:
    stop_evt = threading.Event()
    calls = 0

    def fake_exec(**_kw):
        nonlocal calls
        calls += 1
        stop_evt.set()
        return 0, 0.05

    summary = run_dbt_scheduler(
        interval_seconds=10.0,
        max_cycles=None,
        stop_event=stop_evt,
        executor=fake_exec,
    )
    assert calls == 1
    assert summary.succeeded == 1


def test_run_dbt_scheduler_prevents_overlapping_runs() -> None:
    busy_lock = threading.Lock()
    busy_lock.acquire()
    stop_evt = threading.Event()

    def _release_later() -> None:
        stop_evt.set()
        busy_lock.release()

    timer = threading.Timer(0.15, _release_later)
    timer.start()
    try:
        summary = run_dbt_scheduler(
            interval_seconds=0.05,
            max_cycles=1,
            stop_event=stop_evt,
            run_lock=busy_lock,
            executor=lambda **_kw: (0, 0.01),
        )
    finally:
        timer.cancel()

    assert summary.skipped_overlap >= 1
    assert summary.cycles_attempted == 0


def test_run_dbt_scheduler_handles_executor_exception(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.INFO)

    def boom(**_kw):
        raise RuntimeError("transient warehouse timeout")

    summary = run_dbt_scheduler(
        interval_seconds=0.0,
        max_cycles=1,
        executor=boom,
    )
    assert summary.failed == 1
    assert summary.succeeded == 0
    assert any("transient warehouse timeout" in r.message for r in caplog.records)
