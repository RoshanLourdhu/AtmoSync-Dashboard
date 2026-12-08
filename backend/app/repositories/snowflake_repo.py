"""Read-only Snowflake repository querying existing dbt staging and mart models."""
from __future__ import annotations

from datetime import datetime
from decimal import Decimal
import threading
from typing import Any

from backend.app.core.config import settings
from backend.app.core.exceptions import DataSourceUnavailableError


def _load_snowflake_helpers():
    try:
        from snowflake.connection import SnowflakeConnectionError, get_snowflake_connection
        return SnowflakeConnectionError, get_snowflake_connection
    except Exception as exc:
        raise DataSourceUnavailableError(
            f"Snowflake connector unavailable in this runtime environment: {exc}"
        ) from exc


def _normalize_value(val: Any) -> Any:
    if isinstance(val, datetime):
        return val.isoformat()
    if isinstance(val, Decimal):
        return float(val)
    return val


def _rows_to_dicts(cursor: Any) -> list[dict[str, Any]]:
    columns = [col[0].lower() for col in cursor.description]
    return [
        {col: _normalize_value(val) for col, val in zip(columns, row)}
        for row in cursor.fetchall()
    ]


_thread_local = threading.local()


class SnowflakeRepository:
    """Thin parameterized read-only repository over ATMOSYNC_DB analytics tables."""

    def __init__(self, db: str | None = None, staging: str | None = None, marts: str | None = None):
        self.db = db or settings.snowflake_database
        self.staging = staging or settings.staging_schema
        self.marts = marts or settings.marts_schema

    @staticmethod
    def _discard_thread_connection() -> None:
        conn = getattr(_thread_local, "conn", None)
        _thread_local.conn = None
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass

    @staticmethod
    def _get_thread_connection() -> tuple[Any, bool]:
        """Return a thread-local Snowflake connection and whether it was reused."""
        _, get_snowflake_connection = _load_snowflake_helpers()
        conn = getattr(_thread_local, "conn", None)
        if conn is not None:
            try:
                is_closed = getattr(conn, "is_closed", None)
                if callable(is_closed) and is_closed():
                    conn = None
            except Exception:
                conn = None
        if conn is not None:
            return conn, True
        conn = get_snowflake_connection()
        _thread_local.conn = conn
        return conn, False

    def _query(self, sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
        SnowflakeConnectionError, _ = _load_snowflake_helpers()
        for attempt in range(2):
            cursor = None
            reused = False
            try:
                conn, reused = self._get_thread_connection()
                cursor = conn.cursor()
                cursor.execute(sql, params) if params else cursor.execute(sql)
                return _rows_to_dicts(cursor)
            except SnowflakeConnectionError as exc:
                self._discard_thread_connection()
                raise DataSourceUnavailableError(f"Snowflake configuration/connection error: {exc}") from exc
            except Exception as exc:
                self._discard_thread_connection()
                if reused and attempt == 0:
                    continue
                raise DataSourceUnavailableError(f"Snowflake query failed: {exc}") from exc
            finally:
                if cursor is not None:
                    try:
                        cursor.close()
                    except Exception:
                        pass
        raise DataSourceUnavailableError("Snowflake query failed after session reconnect.")

    def check_health(self) -> tuple[bool, str]:
        try:
            rows = self._query("SELECT CURRENT_DATABASE() AS db, CURRENT_WAREHOUSE() AS wh")
            if rows:
                return True, f"Connected to {rows[0].get('db')} ({rows[0].get('wh')})"
            return True, "Connected"
        except DataSourceUnavailableError as exc:
            return False, str(exc)

    def get_arbitrage_containers(self) -> list[dict[str, Any]]:
        sql = f"""
            SELECT
                CONTAINER_ID, SHIPMENT_ID, COMMODITY, TEMPERATURE, HUMIDITY, VIBRATION,
                RECORDED_AT, RISK_LEVEL, SPOILAGE_SCORE, ESTIMATED_TIME_TO_SPOILAGE_HOURS,
                ESTIMATED_REMAINING_SHELF_LIFE, ORIGIN_CITY, RECOMMENDED_DESTINATION,
                DISTANCE_KM, TRANSIT_HOURS, IS_ROUTE_FEASIBLE, EXPECTED_GROSS_REVENUE,
                ESTIMATED_TRANSPORT_COST, ESTIMATED_NET_REVENUE, ESTIMATED_NET_BENEFIT,
                FINANCIAL_OPPORTUNITY_STATUS, LOGISTICS_ACTION_RECOMMENDATION,
                IS_REROUTE_CANDIDATE, DATA_SOURCE_LABEL
            FROM {self.db}.{self.marts}.FCT_ARBITRAGE_OPPORTUNITIES
            ORDER BY SPOILAGE_SCORE DESC, CONTAINER_ID ASC
        """
        return self._query(sql)

    def get_container_by_id(self, container_id: str) -> dict[str, Any] | None:
        sql = f"""
            SELECT
                CONTAINER_ID, SHIPMENT_ID, COMMODITY, TEMPERATURE, HUMIDITY, VIBRATION,
                RECORDED_AT, RISK_LEVEL, SPOILAGE_SCORE, ESTIMATED_TIME_TO_SPOILAGE_HOURS,
                ESTIMATED_REMAINING_SHELF_LIFE, ORIGIN_CITY, RECOMMENDED_DESTINATION,
                DISTANCE_KM, TRANSIT_HOURS, IS_ROUTE_FEASIBLE, EXPECTED_GROSS_REVENUE,
                ESTIMATED_TRANSPORT_COST, ESTIMATED_NET_REVENUE, ESTIMATED_NET_BENEFIT,
                FINANCIAL_OPPORTUNITY_STATUS, LOGISTICS_ACTION_RECOMMENDATION,
                IS_REROUTE_CANDIDATE, DATA_SOURCE_LABEL
            FROM {self.db}.{self.marts}.FCT_ARBITRAGE_OPPORTUNITIES
            WHERE CONTAINER_ID = %s
            LIMIT 1
        """
        rows = self._query(sql, (container_id,))
        return rows[0] if rows else None

    def get_container_sensors(self, container_id: str, limit: int = 100) -> list[dict[str, Any]]:
        sql = f"""
            SELECT
                CONTAINER_ID, SHIPMENT_ID, COMMODITY, TEMPERATURE, HUMIDITY,
                VIBRATION, RECORDED_AT, INGESTED_AT
            FROM {self.db}.{self.staging}.STG_SENSOR_READINGS
            WHERE CONTAINER_ID = %s
            ORDER BY RECORDED_AT DESC
            LIMIT %s
        """
        return self._query(sql, (container_id, limit))[::-1]

    def get_total_sensor_readings_count(self) -> int:
        sql = f"SELECT COUNT(*) AS cnt FROM {self.db}.{self.staging}.STG_SENSOR_READINGS"
        rows = self._query(sql)
        return int(rows[0]["cnt"]) if rows else 0

    def get_container_risk_history(self, container_id: str, limit: int = 100) -> list[dict[str, Any]]:
        sql = f"""
            SELECT
                CONTAINER_ID, SHIPMENT_ID, COMMODITY, TEMPERATURE, HUMIDITY, VIBRATION,
                RECORDED_AT, ROLLING_AVG_TEMP, ROLLING_AVG_HUMIDITY, ROLLING_AVG_VIBRATION,
                TEMP_THRESHOLD_C, BASELINE_SHELF_LIFE_HOURS,
                TEMPERATURE_EXPOSURE_FACTOR, HUMIDITY_EXPOSURE_FACTOR, VIBRATION_EXPOSURE_FACTOR,
                SPOILAGE_SCORE, RISK_LEVEL, ESTIMATED_TIME_TO_SPOILAGE_HOURS,
                ESTIMATED_REMAINING_SHELF_LIFE
            FROM {self.db}.{self.marts}.FCT_SPOILAGE_RISK
            WHERE CONTAINER_ID = %s
            ORDER BY RECORDED_AT DESC
            LIMIT %s
        """
        return self._query(sql, (container_id, limit))[::-1]

    def get_route_options(self, container_id: str | None = None) -> list[dict[str, Any]]:
        where_clause = "WHERE CONTAINER_ID = %s" if container_id else ""
        params = (container_id,) if container_id else ()
        sql = f"""
            SELECT
                CONTAINER_ID, SHIPMENT_ID, COMMODITY, RISK_LEVEL, SPOILAGE_SCORE,
                ESTIMATED_TIME_TO_SPOILAGE_HOURS, ORIGIN_CITY, DESTINATION_CITY,
                IS_BASELINE_DESTINATION, MARKET_PRICE_PER_KG, SHIPMENT_QUANTITY_KG,
                DISTANCE_KM, TRANSIT_HOURS, TRANSPORTATION_COST_PER_KG, SAFETY_MARGIN_HOURS,
                IS_ROUTE_FEASIBLE, EXPECTED_GROSS_REVENUE, ESTIMATED_TRANSPORT_COST,
                ESTIMATED_NET_REVENUE, ESTIMATED_NET_BENEFIT,
                FINANCIAL_OPPORTUNITY_STATUS, DATA_SOURCE_LABEL
            FROM {self.db}.{self.marts}.FCT_ROUTE_MARKET_OPTIONS
            {where_clause}
            ORDER BY CONTAINER_ID ASC, TRANSIT_HOURS ASC
        """
        return self._query(sql, params)

    def get_data_quality_summary(self, limit: int = 50, include_details: bool = True) -> dict[str, Any]:
        agg_sql = f"""
            SELECT
                COUNT(*) AS total_events,
                SUM(CASE WHEN QUALITY_STATUS = 'PASS' THEN 1 ELSE 0 END) AS pass_count,
                SUM(CASE WHEN QUALITY_STATUS = 'WARNING' THEN 1 ELSE 0 END) AS warning_count,
                SUM(CASE WHEN QUALITY_STATUS = 'FAIL' THEN 1 ELSE 0 END) AS fail_count,
                SUM(COALESCE(IS_DUPLICATE_EVENT, 0)) AS duplicate_events,
                SUM(COALESCE(IS_TEMPERATURE_OPERATIONAL_ANOMALY, 0)) AS temp_anomalies,
                SUM(COALESCE(IS_VIBRATION_SHOCK_ALERT, 0)) AS vibration_alerts
            FROM {self.db}.{self.marts}.FCT_SENSOR_DATA_QUALITY
        """
        agg = self._query(agg_sql)[0]
        total = int(agg.get("total_events") or 0)
        passed = int(agg.get("pass_count") or 0)
        pass_rate = round((passed / total) * 100.0, 2) if total > 0 else 100.0

        recent: list[dict[str, Any]] = []
        quality_trend: list[dict[str, Any]] = []
        if include_details:
            recent_sql = f"""
                SELECT
                    CONTAINER_ID, SHIPMENT_ID, COMMODITY, TEMPERATURE, HUMIDITY, VIBRATION,
                    RECORDED_AT, QUALITY_STATUS, QUALITY_ISSUE_REASONS
                FROM {self.db}.{self.marts}.FCT_SENSOR_DATA_QUALITY
                ORDER BY RECORDED_AT DESC, CONTAINER_ID ASC
                LIMIT %s
            """
            recent = self._query(recent_sql, (limit,))

            trend_sql = f"""
                SELECT
                    TO_CHAR(DATE_TRUNC('HOUR', RECORDED_AT), 'YYYY-MM-DD HH24:00') AS bucket,
                    COUNT(*) AS total_count,
                    SUM(CASE WHEN QUALITY_STATUS = 'PASS' THEN 1 ELSE 0 END) AS pass_count,
                    SUM(CASE WHEN QUALITY_STATUS IN ('WARNING', 'FAIL') THEN 1 ELSE 0 END) AS issue_count
                FROM {self.db}.{self.marts}.FCT_SENSOR_DATA_QUALITY
                GROUP BY DATE_TRUNC('HOUR', RECORDED_AT)
                ORDER BY DATE_TRUNC('HOUR', RECORDED_AT) DESC
                LIMIT 24
            """
            try:
                quality_trend = self._query(trend_sql)[::-1]
            except Exception:
                quality_trend = []

        return {
            "total_events": total,
            "pass_count": passed,
            "warning_count": int(agg.get("warning_count") or 0),
            "fail_count": int(agg.get("fail_count") or 0),
            "pass_rate_pct": pass_rate,
            "duplicate_events": int(agg.get("duplicate_events") or 0),
            "temp_anomalies": int(agg.get("temp_anomalies") or 0),
            "vibration_alerts": int(agg.get("vibration_alerts") or 0),
            "recent_records": recent,
            "quality_trend": quality_trend,
        }

    def get_latest_ingestion_timestamps(self) -> dict[str, Any]:
        """Return latest event & ingestion timestamps from ANALYTICS_STAGING.STG_SENSOR_READINGS."""
        sql = f"""
            SELECT
                MAX(RECORDED_AT) AS latest_event_at,
                MAX(INGESTED_AT) AS latest_ingested_at,
                COUNT(*) AS raw_row_count
            FROM {self.db}.{self.staging}.STG_SENSOR_READINGS
        """
        rows = self._query(sql)
        return rows[0] if rows else {
            "latest_event_at": None,
            "latest_ingested_at": None,
            "raw_row_count": 0,
        }
