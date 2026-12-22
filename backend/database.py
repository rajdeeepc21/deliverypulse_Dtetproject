from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Iterator

from backend.config import get_settings


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def get_connection() -> sqlite3.Connection:
    settings = get_settings()
    settings.database_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(settings.database_path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


@contextmanager
def db_session() -> Iterator[sqlite3.Connection]:
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS shipments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    shipment_code TEXT NOT NULL UNIQUE,
    customer_ref TEXT DEFAULT '',
    origin TEXT NOT NULL,
    origin_place_id TEXT,
    origin_lat REAL,
    origin_lng REAL,
    destination TEXT NOT NULL,
    destination_place_id TEXT,
    destination_lat REAL,
    destination_lng REAL,
    travel_mode TEXT NOT NULL DEFAULT 'DRIVE',
    priority TEXT NOT NULL DEFAULT 'Standard',
    status TEXT NOT NULL DEFAULT 'Pending Analysis',
    planned_departure_at TEXT,
    planned_delivery_at TEXT,
    actual_delivery_at TEXT,
    notes TEXT DEFAULT '',
    is_demo INTEGER NOT NULL DEFAULT 0,
    latest_analysis_id INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS route_analyses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    shipment_id INTEGER REFERENCES shipments(id) ON DELETE SET NULL,
    origin_input TEXT NOT NULL,
    destination_input TEXT NOT NULL,
    origin_resolved TEXT,
    destination_resolved TEXT,
    origin_lat REAL NOT NULL,
    origin_lng REAL NOT NULL,
    dest_lat REAL NOT NULL,
    dest_lng REAL NOT NULL,
    travel_mode TEXT NOT NULL,
    routing_preference TEXT,
    distance_meters INTEGER NOT NULL,
    duration_seconds INTEGER NOT NULL,
    static_duration_seconds INTEGER,
    encoded_polyline TEXT,
    route_description TEXT,
    route_warnings_json TEXT DEFAULT '[]',
    google_maps_url TEXT,
    departure_at TEXT,
    estimated_arrival_at TEXT,
    planned_delivery_at TEXT,
    buffer_minutes REAL,
    weather_origin_json TEXT,
    weather_midpoint_json TEXT,
    weather_destination_json TEXT,
    weather_status TEXT NOT NULL,
    risk_score INTEGER NOT NULL,
    risk_level TEXT NOT NULL,
    risk_factors_json TEXT NOT NULL DEFAULT '[]',
    recommendations_json TEXT NOT NULL DEFAULT '[]',
    api_source TEXT NOT NULL DEFAULT 'google_routes_api',
    weather_source TEXT NOT NULL DEFAULT 'open-meteo',
    is_demo INTEGER NOT NULL DEFAULT 0,
    analyzed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS api_cache (
    cache_key TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    action TEXT NOT NULL,
    summary TEXT NOT NULL,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS business_model_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    settings_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shipment_counters (
    prefix TEXT NOT NULL,
    year INTEGER NOT NULL,
    last_seq INTEGER NOT NULL,
    PRIMARY KEY (prefix, year)
);

CREATE INDEX IF NOT EXISTS idx_shipments_status ON shipments(status);
CREATE INDEX IF NOT EXISTS idx_shipments_priority ON shipments(priority);
CREATE INDEX IF NOT EXISTS idx_shipments_demo ON shipments(is_demo);
CREATE INDEX IF NOT EXISTS idx_analyses_shipment ON route_analyses(shipment_id);
CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_log(created_at DESC);
"""


def init_db() -> None:
    with db_session() as conn:
        conn.executescript(SCHEMA_SQL)


def log_activity(
    conn: sqlite3.Connection,
    entity_type: str,
    action: str,
    summary: str,
    entity_id: str | int | None = None,
    is_demo: bool = False,
) -> None:
    conn.execute(
        """
        INSERT INTO activity_log (entity_type, entity_id, action, summary, is_demo, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            entity_type,
            str(entity_id) if entity_id is not None else None,
            action,
            summary,
            1 if is_demo else 0,
            utc_now_iso(),
        ),
    )


def generate_shipment_code(conn: sqlite3.Connection, prefix: str = "DP") -> str:
    year = datetime.now(timezone.utc).year
    row = conn.execute(
        "SELECT last_seq FROM shipment_counters WHERE prefix = ? AND year = ?",
        (prefix, year),
    ).fetchone()

    if row is None:
        pattern = f"{prefix}-{year}-%"
        existing_rows = conn.execute(
            "SELECT shipment_code FROM shipments WHERE shipment_code LIKE ?",
            (pattern,),
        ).fetchall()
        max_existing = 0
        for r in existing_rows:
            code_val = str(r["shipment_code"] or "")
            parts = code_val.split("-")
            if len(parts) >= 3 and parts[-1].isdigit():
                num = int(parts[-1])
                if num > max_existing:
                    max_existing = num
        conn.execute(
            """
            INSERT OR IGNORE INTO shipment_counters (prefix, year, last_seq)
            VALUES (?, ?, ?)
            """,
            (prefix, year, max_existing),
        )

    conn.execute(
        """
        UPDATE shipment_counters
        SET last_seq = last_seq + 1
        WHERE prefix = ? AND year = ?
        """,
        (prefix, year),
    )
    updated = conn.execute(
        "SELECT last_seq FROM shipment_counters WHERE prefix = ? AND year = ?",
        (prefix, year),
    ).fetchone()
    next_num = int(updated["last_seq"])
    return f"{prefix}-{year}-{next_num:04d}"


def safe_json_loads(raw: str | None, fallback):
    if not raw:
        return fallback
    try:
        return json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return fallback
