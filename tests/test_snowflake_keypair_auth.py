"""Unit tests for Snowflake RSA key-pair and backward-compatible password auth."""
from __future__ import annotations

from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from snowflake.connection import (
    SnowflakeConnectionError,
    get_snowflake_config,
    get_snowflake_connection,
)


def _generate_pkcs8_pem(passphrase: str | None = None) -> str:
    """Generate an ephemeral in-memory RSA-2048 PKCS#8 PEM key for testing."""
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    encryption = (
        serialization.BestAvailableEncryption(passphrase.encode("utf-8"))
        if passphrase
        else serialization.NoEncryption()
    )
    return key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=encryption,
    ).decode("utf-8")


def _set_base_snowflake_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SNOWFLAKE_ACCOUNT", "test_org-test_acct")
    monkeypatch.setenv("SNOWFLAKE_USER", "ATMOSYNC_SVC_USER")
    monkeypatch.setenv("SNOWFLAKE_WAREHOUSE", "ATMOSYNC_WH")
    monkeypatch.setenv("SNOWFLAKE_DATABASE", "ATMOSYNC_DB")
    monkeypatch.setenv("SNOWFLAKE_SCHEMA", "RAW")
    monkeypatch.setenv("SNOWFLAKE_ROLE", "ATMOSYNC_INGEST_ROLE")
    for var in (
        "SNOWFLAKE_PASSWORD",
        "SNOWFLAKE_PRIVATE_KEY",
        "SNOWFLAKE_PRIVATE_KEY_PATH",
        "SNOWFLAKE_PRIVATE_KEY_PASSPHRASE",
    ):
        monkeypatch.delenv(var, raising=False)


def test_password_auth_backward_compatible(monkeypatch: pytest.MonkeyPatch) -> None:
    _set_base_snowflake_env(monkeypatch)
    monkeypatch.setenv("SNOWFLAKE_PASSWORD", "test-secret-pwd")

    cfg = get_snowflake_config()
    assert cfg["password"] == "test-secret-pwd"
    assert "private_key" not in cfg


def test_missing_all_auth_raises_error(monkeypatch: pytest.MonkeyPatch) -> None:
    _set_base_snowflake_env(monkeypatch)

    with pytest.raises(SnowflakeConnectionError, match="Missing required Snowflake authentication"):
        get_snowflake_config()


def test_inline_unencrypted_private_key_with_escaped_newlines(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set_base_snowflake_env(monkeypatch)
    pem = _generate_pkcs8_pem()
    escaped_pem = pem.strip().replace("\n", "\\n")
    monkeypatch.setenv("SNOWFLAKE_PRIVATE_KEY", escaped_pem)

    cfg = get_snowflake_config()
    assert isinstance(cfg["private_key"], bytes)
    assert len(cfg["private_key"]) > 100
    assert "password" not in cfg


def test_inline_encrypted_private_key_with_passphrase(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set_base_snowflake_env(monkeypatch)
    passphrase = "ephemeral-test-passphrase"
    monkeypatch.setenv("SNOWFLAKE_PRIVATE_KEY", _generate_pkcs8_pem(passphrase=passphrase))
    monkeypatch.setenv("SNOWFLAKE_PRIVATE_KEY_PASSPHRASE", passphrase)

    cfg = get_snowflake_config()
    assert isinstance(cfg["private_key"], bytes)
    assert "password" not in cfg


def test_private_key_file_path_loading(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _set_base_snowflake_env(monkeypatch)
    passphrase = "file-key-passphrase"
    key_file = tmp_path / "test_rsa_key.p8"
    key_file.write_text(_generate_pkcs8_pem(passphrase=passphrase), encoding="utf-8")

    monkeypatch.setenv("SNOWFLAKE_PRIVATE_KEY_PATH", str(key_file))
    monkeypatch.setenv("SNOWFLAKE_PRIVATE_KEY_PASSPHRASE", passphrase)

    cfg = get_snowflake_config()
    assert isinstance(cfg["private_key"], bytes)
    assert "password" not in cfg


def test_wrong_passphrase_raises_without_leaking_secrets(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set_base_snowflake_env(monkeypatch)
    pem = _generate_pkcs8_pem(passphrase="correct-passphrase")
    monkeypatch.setenv("SNOWFLAKE_PRIVATE_KEY", pem)
    monkeypatch.setenv("SNOWFLAKE_PRIVATE_KEY_PASSPHRASE", "wrong-passphrase")

    with pytest.raises(SnowflakeConnectionError) as exc_info:
        get_snowflake_config()

    msg = str(exc_info.value)
    assert "correct-passphrase" not in msg
    assert "wrong-passphrase" not in msg
    assert "BEGIN ENCRYPTED PRIVATE KEY" not in msg


def test_missing_private_key_file_raises(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _set_base_snowflake_env(monkeypatch)
    monkeypatch.setenv("SNOWFLAKE_PRIVATE_KEY_PATH", str(tmp_path / "nonexistent.p8"))

    with pytest.raises(SnowflakeConnectionError, match="not found"):
        get_snowflake_config()


def test_get_snowflake_connection_passes_private_key_bytes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set_base_snowflake_env(monkeypatch)
    monkeypatch.setenv("SNOWFLAKE_PRIVATE_KEY", _generate_pkcs8_pem())

    mock_conn = MagicMock()
    with patch("snowflake.connector.connect", return_value=mock_conn) as mock_connect:
        conn = get_snowflake_connection()

    assert conn is mock_conn
    mock_connect.assert_called_once()
    kwargs = mock_connect.call_args.kwargs
    assert isinstance(kwargs["private_key"], bytes)
    assert "password" not in kwargs
    assert kwargs["user"] == "ATMOSYNC_SVC_USER"
    assert kwargs["role"] == "ATMOSYNC_INGEST_ROLE"


def test_inline_private_key_takes_priority_over_nonexistent_file_path(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set_base_snowflake_env(monkeypatch)
    passphrase = "priority-test-passphrase"
    pem = _generate_pkcs8_pem(passphrase=passphrase)
    escaped_pem = pem.strip().replace("\n", "\\n")
    monkeypatch.setenv("SNOWFLAKE_PRIVATE_KEY", f'"{escaped_pem}"')
    monkeypatch.setenv("SNOWFLAKE_PRIVATE_KEY_PATH", "keys/nonexistent_render_key.p8")
    monkeypatch.setenv("SNOWFLAKE_PRIVATE_KEY_PASSPHRASE", passphrase)

    cfg = get_snowflake_config()
    assert isinstance(cfg["private_key"], bytes)
    assert "password" not in cfg


def test_empty_inline_key_falls_back_to_file_path(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _set_base_snowflake_env(monkeypatch)
    key_file = tmp_path / "fallback_key.p8"
    key_file.write_text(_generate_pkcs8_pem(), encoding="utf-8")
    monkeypatch.setenv("SNOWFLAKE_PRIVATE_KEY", "   ")
    monkeypatch.setenv("SNOWFLAKE_PRIVATE_KEY_PATH", str(key_file))

    cfg = get_snowflake_config()
    assert isinstance(cfg["private_key"], bytes)
    assert "password" not in cfg
