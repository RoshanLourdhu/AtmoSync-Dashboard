#!/usr/bin/env python3
"""Automated dbt scheduler for AtmoSync ANALYTICS transformations.

Periodically runs ``dbt run`` against Snowflake using the project's virtual
environment without overlapping concurrent executions or leaking secrets.
Preserves ``SNOWFLAKE_SCHEMA=RAW`` for Kafka ingestion while setting
``DBT_TARGET_SCHEMA=ANALYTICS`` for dbt staging/mart builds.
"""
from __future__ import annotations

import argparse
import logging
import os
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DBT_DIR = PROJECT_ROOT / "dbt_analytics"
DEFAULT_INTERVAL_SECONDS = 60.0
DEFAULT_TARGET_SCHEMA = "ANALYTICS"

_SECRET_LINE_RE = re.compile(
    r"(password|secret|token|private_key|passphrase)", re.IGNORECASE
)

logger = logging.getLogger("atmosync.dbt_scheduler")


@dataclass
class SchedulerSummary:
    """Summary of a bounded or interrupted dbt scheduler session."""

    cycles_attempted: int = 0
    succeeded: int = 0
    failed: int = 0
    skipped_overlap: int = 0
    last_exit_code: int = 0


def resolve_dbt_executable() -> str:
    """Locate the dbt CLI inside the active/project virtual environment."""
    candidates = [
        Path(sys.executable).parent / "dbt.exe",
        Path(sys.executable).parent / "dbt",
        PROJECT_ROOT / ".venv" / "Scripts" / "dbt.exe",
        PROJECT_ROOT / ".venv" / "bin" / "dbt",
    ]
    for candidate in candidates:
        if candidate.is_file():
            return str(candidate)
    found = shutil.which("dbt")
    if found:
        return found
    raise FileNotFoundError(
        "Could not locate dbt executable in .venv or PATH."
    )


def sanitize_dbt_output(text: str) -> str:
    """Strip lines that may reference credential keys from subprocess logs."""
    safe_lines = [
        line for line in text.splitlines() if not _SECRET_LINE_RE.search(line)
    ]
    return "\n".join(safe_lines)


def build_dbt_env(
    *,
    env_file: Path | None = PROJECT_ROOT / ".env",
    target_schema: str = DEFAULT_TARGET_SCHEMA,
    base_env: dict[str, str] | None = None,
) -> dict[str, str]:
    """Build subprocess env preserving SNOWFLAKE_SCHEMA=RAW and setting DBT_TARGET_SCHEMA."""
    if env_file is not None and env_file.is_file():
        load_dotenv(env_file, override=False)

    env = dict(os.environ if base_env is None else base_env)
    env["DBT_TARGET_SCHEMA"] = target_schema
    # Preserve SNOWFLAKE_SCHEMA=RAW for ingestion if unset; never overwrite RAW.
    env.setdefault("SNOWFLAKE_SCHEMA", "RAW")
    if "SNOWFLAKE_HOME" not in env:
        fallback_home = Path(env.get("TEMP") or env.get("TMP") or str(PROJECT_ROOT)) / "dbt_snowflake_home"
        fallback_home.mkdir(parents=True, exist_ok=True)
        env["SNOWFLAKE_HOME"] = str(fallback_home)
    return env


def execute_dbt_run(
    *,
    dbt_dir: Path = DEFAULT_DBT_DIR,
    profiles_dir: Path | None = None,
    target_schema: str = DEFAULT_TARGET_SCHEMA,
    include_tests: bool = False,
    runner: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
) -> tuple[int, float]:
    """Run ``dbt run`` (and optionally ``dbt test``) once and return (exit_code, duration_s)."""
    dbt_exe = resolve_dbt_executable()
    effective_profiles_dir = profiles_dir or dbt_dir
    env = build_dbt_env(target_schema=target_schema)

    commands = [[dbt_exe, "run", "--profiles-dir", str(effective_profiles_dir)]]
    if include_tests:
        commands.append(
            [dbt_exe, "test", "--profiles-dir", str(effective_profiles_dir)]
        )

    t0 = time.monotonic()
    for cmd in commands:
        proc = runner(
            cmd,
            cwd=str(dbt_dir),
            env=env,
            capture_output=True,
            text=True,
        )
        safe_out = sanitize_dbt_output((proc.stdout or "") + "\n" + (proc.stderr or ""))
        if proc.returncode != 0:
            duration = round(time.monotonic() - t0, 2)
            tail = "\n".join(safe_out.splitlines()[-15:])
            logger.error(
                "dbt command failed (exit_code=%d, duration=%.2fs):\n%s",
                proc.returncode,
                duration,
                tail,
            )
            return proc.returncode, duration

    duration = round(time.monotonic() - t0, 2)
    return 0, duration


def run_dbt_scheduler(
    *,
    interval_seconds: float = DEFAULT_INTERVAL_SECONDS,
    max_cycles: int | None = None,
    dbt_dir: Path = DEFAULT_DBT_DIR,
    profiles_dir: Path | None = None,
    target_schema: str = DEFAULT_TARGET_SCHEMA,
    include_tests: bool = False,
    stop_event: threading.Event | None = None,
    run_lock: threading.Lock | None = None,
    executor: Callable[..., tuple[int, float]] = execute_dbt_run,
) -> SchedulerSummary:
    """Run dbt periodically without overlapping executions."""
    if interval_seconds < 0:
        raise ValueError("interval_seconds must be >= 0.")

    summary = SchedulerSummary()
    lock = run_lock or threading.Lock()
    stop_evt = stop_event or threading.Event()

    def _handle_signal(_signum: int, _frame: Any) -> None:
        logger.info("Shutdown signal received; stopping dbt scheduler cleanly.")
        stop_evt.set()

    previous_sigint = signal.getsignal(signal.SIGINT)
    if threading.current_thread() is threading.main_thread():
        signal.signal(signal.SIGINT, _handle_signal)

    logger.info(
        "Starting automated dbt scheduler (interval=%.1fs, max_cycles=%s, target_schema=%s)",
        interval_seconds,
        max_cycles,
        target_schema,
    )

    try:
        while not stop_evt.is_set():
            if max_cycles is not None and summary.cycles_attempted >= max_cycles:
                break

            if not lock.acquire(blocking=False):
                summary.skipped_overlap += 1
                logger.warning(
                    "Previous dbt run still in progress; skipping overlapping trigger (skipped=%d).",
                    summary.skipped_overlap,
                )
                if stop_evt.wait(timeout=max(0.1, interval_seconds)):
                    break
                continue

            summary.cycles_attempted += 1
            start_dt = datetime.now(timezone.utc)
            logger.info(
                "dbt cycle %d started at %s (target_schema=%s)",
                summary.cycles_attempted,
                start_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                target_schema,
            )

            try:
                exit_code, duration = executor(
                    dbt_dir=dbt_dir,
                    profiles_dir=profiles_dir,
                    target_schema=target_schema,
                    include_tests=include_tests,
                )
            except Exception as exc:
                exit_code = 1
                duration = round(
                    (datetime.now(timezone.utc) - start_dt).total_seconds(), 2
                )
                logger.error("dbt cycle %d raised exception: %s", summary.cycles_attempted, exc)
            finally:
                lock.release()

            finish_dt = datetime.now(timezone.utc)
            summary.last_exit_code = exit_code
            if exit_code == 0:
                summary.succeeded += 1
                status_label = "SUCCESS"
            else:
                summary.failed += 1
                status_label = "FAILURE"

            has_more = max_cycles is None or summary.cycles_attempted < max_cycles
            sleep_for = max(0.0, interval_seconds - duration) if has_more else 0.0
            next_dt = finish_dt + timedelta(seconds=sleep_for)
            next_str = (
                next_dt.strftime("%Y-%m-%dT%H:%M:%SZ") if has_more else "none (completed)"
            )

            logger.info(
                "dbt cycle %d finished at %s | status=%s | exit_code=%d | duration=%.2fs | next_run=%s",
                summary.cycles_attempted,
                finish_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                status_label,
                exit_code,
                duration,
                next_str,
            )

            if not has_more:
                break
            if sleep_for > 0 and stop_evt.wait(timeout=sleep_for):
                break
    finally:
        if threading.current_thread() is threading.main_thread():
            signal.signal(signal.SIGINT, previous_sigint)

    logger.info(
        "dbt scheduler stopped: attempted=%d, succeeded=%d, failed=%d, skipped_overlap=%d",
        summary.cycles_attempted,
        summary.succeeded,
        summary.failed,
        summary.skipped_overlap,
    )
    return summary


def build_cli_parser() -> argparse.ArgumentParser:
    """Create CLI argument parser for the automated dbt scheduler."""
    parser = argparse.ArgumentParser(
        description="Automated AtmoSync dbt scheduler targeting ANALYTICS schemas."
    )
    parser.add_argument(
        "--interval",
        type=float,
        default=DEFAULT_INTERVAL_SECONDS,
        help="Seconds between dbt run cycles (default: 60.0).",
    )
    parser.add_argument(
        "--max-cycles",
        type=int,
        default=None,
        help="Optional maximum number of cycles before exiting.",
    )
    parser.add_argument(
        "--target-schema",
        type=str,
        default=DEFAULT_TARGET_SCHEMA,
        help="dbt target base schema (default: ANALYTICS).",
    )
    parser.add_argument(
        "--with-tests",
        action="store_true",
        help="Also run 'dbt test' after each successful 'dbt run'.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint for automated dbt scheduling."""
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    args = build_cli_parser().parse_args(argv)
    summary = run_dbt_scheduler(
        interval_seconds=args.interval,
        max_cycles=args.max_cycles,
        target_schema=args.target_schema,
        include_tests=args.with_tests,
    )
    if args.max_cycles is not None and summary.failed > 0:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
