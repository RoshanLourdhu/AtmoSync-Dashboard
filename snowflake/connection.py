"""
Snowflake Database Connection Management.

Provides secure, reusable session management with Snowflake using environment
variables. Ensures credentials remain strictly in environment configurations.
"""
from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from cryptography.hazmat.primitives import serialization
from dotenv import load_dotenv
import snowflake.connector
from snowflake.connector import SnowflakeConnection
from snowflake.connector.errors import Error as SnowflakeConnectorError

# Load variables from .env if present
load_dotenv()


class SnowflakeConnectionError(Exception):
    """Raised when Snowflake connection parameters are missing or connection fails."""


def _load_private_key_bytes(
    private_key_pem: str | None = None,
    private_key_path: str | None = None,
    passphrase: str | None = None,
) -> bytes:
    """Load an encrypted or unencrypted PEM private key into unencrypted PKCS#8 DER bytes."""
    pem_bytes: bytes
    if private_key_pem and private_key_pem.strip():
        normalized = (
            private_key_pem.strip()
            .strip('"')
            .strip("'")
            .replace("\\r\\n", "\n")
            .replace("\r\n", "\n")
            .replace("\\n", "\n")
        )
        pem_bytes = normalized.encode("utf-8")
    elif private_key_path and private_key_path.strip():
        key_file = Path(private_key_path.strip()).expanduser()
        if not key_file.is_file():
            raise SnowflakeConnectionError(
                f"Snowflake private key file not found: {key_file} "
                "(set SNOWFLAKE_PRIVATE_KEY for inline PEM auth in cloud environments)"
            )
        try:
            pem_bytes = key_file.read_bytes()
        except OSError as exc:
            raise SnowflakeConnectionError(
                f"Failed to read Snowflake private key file: {exc}"
            ) from exc
    else:
        raise SnowflakeConnectionError(
            "No Snowflake private key PEM or file path provided."
        )

    pwd_bytes = passphrase.encode("utf-8") if passphrase else None
    try:
        private_key_obj = serialization.load_pem_private_key(
            pem_bytes,
            password=pwd_bytes,
        )
        return private_key_obj.private_bytes(
            encoding=serialization.Encoding.DER,
            format=serialization.PrivateFormat.PKCS8,
            encryption_algorithm=serialization.NoEncryption(),
        )
    except Exception as exc:
        raise SnowflakeConnectionError(
            "Failed to load Snowflake RSA private key (verify PEM format and passphrase)."
        ) from exc


def get_snowflake_config(overrides: dict[str, Any] | None = None) -> dict[str, Any]:
    """
    Retrieve Snowflake connection parameters from environment variables.

    Reads from:
        - SNOWFLAKE_ACCOUNT: Account identifier.
        - SNOWFLAKE_USER: Username.
        - SNOWFLAKE_PASSWORD: Password (required unless key-pair auth is configured).
        - SNOWFLAKE_PRIVATE_KEY: Inline PEM private key (PKCS#8, optional '\\n' escaping).
        - SNOWFLAKE_PRIVATE_KEY_PATH: Path to a local PEM/P8 private key file.
        - SNOWFLAKE_PRIVATE_KEY_PASSPHRASE: Optional passphrase for encrypted private keys.
        - SNOWFLAKE_WAREHOUSE: Compute warehouse.
        - SNOWFLAKE_DATABASE: Target database (defaults to 'ATMOSYNC_DB').
        - SNOWFLAKE_SCHEMA: Target schema (defaults to 'RAW').
        - SNOWFLAKE_ROLE: Optional role name.

    Args:
        overrides: Optional dictionary of parameter overrides.

    Returns:
        dict: Parameters dictionary for snowflake.connector.connect.

    Raises:
        SnowflakeConnectionError: If any required parameter is missing or key loading fails.
    """
    config: dict[str, Any] = {
        "account": os.getenv("SNOWFLAKE_ACCOUNT"),
        "user": os.getenv("SNOWFLAKE_USER"),
        "warehouse": os.getenv("SNOWFLAKE_WAREHOUSE"),
        "database": os.getenv("SNOWFLAKE_DATABASE", "ATMOSYNC_DB"),
        "schema": os.getenv("SNOWFLAKE_SCHEMA", "RAW"),
    }

    password = os.getenv("SNOWFLAKE_PASSWORD")
    if password:
        config["password"] = password

    role = os.getenv("SNOWFLAKE_ROLE")
    if role:
        config["role"] = role

    private_key_pem = os.getenv("SNOWFLAKE_PRIVATE_KEY")
    private_key_path = os.getenv("SNOWFLAKE_PRIVATE_KEY_PATH")
    private_key_passphrase = os.getenv("SNOWFLAKE_PRIVATE_KEY_PASSPHRASE")

    if overrides:
        for key, val in overrides.items():
            if val is None:
                continue
            if key == "private_key_pem":
                private_key_pem = str(val)
            elif key in ("private_key_path", "private_key_file"):
                private_key_path = str(val)
            elif key == "private_key_passphrase":
                private_key_passphrase = str(val)
            else:
                config[key] = val

    required_keys = ["account", "user", "warehouse", "database", "schema"]
    missing = [k for k in required_keys if not config.get(k)]

    if missing:
        missing_vars = [f"SNOWFLAKE_{k.upper()}" for k in missing]
        raise SnowflakeConnectionError(
            f"Missing required Snowflake environment variable(s): {', '.join(missing_vars)}. "
            "Configure them in your local environment or .env file."
        )

    if config.get("private_key"):
        config.pop("password", None)
    elif private_key_pem and private_key_pem.strip():
        config["private_key"] = _load_private_key_bytes(
            private_key_pem=private_key_pem,
            private_key_path=None,
            passphrase=private_key_passphrase,
        )
        config.pop("password", None)
    elif private_key_path and private_key_path.strip():
        config["private_key"] = _load_private_key_bytes(
            private_key_pem=None,
            private_key_path=private_key_path,
            passphrase=private_key_passphrase,
        )
        config.pop("password", None)
    elif not config.get("password"):
        raise SnowflakeConnectionError(
            "Missing required Snowflake authentication: configure either "
            "SNOWFLAKE_PRIVATE_KEY / SNOWFLAKE_PRIVATE_KEY_PATH or SNOWFLAKE_PASSWORD."
        )

    return config


def get_snowflake_connection(
    config: dict[str, Any] | None = None,
    **kwargs: Any,
) -> SnowflakeConnection:
    """
    Create and return an active connection to Snowflake.

    Args:
        config: Explicit connection dictionary. If None, reads from environment variables.
        **kwargs: Additional keyword arguments passed to snowflake.connector.connect.

    Returns:
        SnowflakeConnection: Active database connection session.

    Raises:
        SnowflakeConnectionError: If configuration is invalid or the connection fails.
    """
    params = config.copy() if config else get_snowflake_config()
    params.update(kwargs)

    try:
        connection = snowflake.connector.connect(**params)
        return connection
    except SnowflakeConnectorError as err:
        raise SnowflakeConnectionError(f"Snowflake connection failed: {err}") from err
    except Exception as err:
        raise SnowflakeConnectionError(f"Unexpected error establishing Snowflake connection: {err}") from err

