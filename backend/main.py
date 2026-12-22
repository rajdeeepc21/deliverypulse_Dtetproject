from __future__ import annotations

import csv
import io
import json
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from backend.config import get_settings
from backend.database import (
    db_session,
    generate_shipment_code,
    init_db,
    log_activity,
    safe_json_loads,
    utc_now_iso,
)
from backend.demo_data import get_demo_shipments
from backend.models import (
    BusinessModelSettings,
    PromoteAnalysisRequest,
    RouteAnalyzeRequest,
    ShipmentCreate,
    ShipmentUpdate,
)
from backend.risk_engine import RISK_RULES_DOCUMENTATION, evaluate_delivery_risk
from backend.services.google_maps import (
    GoogleMapsError,
    compute_route,
    pick_midpoint,
    route_cache_key,
)
from backend.services.weather import fetch_corridor_weather, probe_open_meteo


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="DeliveryPulse API",
    description="Logistics route analysis, weather correlation, shipment operations, and commercial modeling backend.",
    version="2.0.0",
    lifespan=lifespan,
)

settings_boot = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings_boot.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Serialization helpers
# ---------------------------------------------------------------------------

def _parse_iso_dt(value: Optional[str]) -> Optional[datetime]:
    if not value:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    try:
        dt = datetime.fromisoformat(cleaned.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None


def _serialize_analysis(row: Any) -> Optional[dict[str, Any]]:
    if row is None:
        return None
    d = dict(row)
    return {
        "id": d["id"],
        "shipment_id": d["shipment_id"],
        "origin_input": d["origin_input"],
        "destination_input": d["destination_input"],
        "origin_resolved": d["origin_resolved"],
        "destination_resolved": d["destination_resolved"],
        "origin_lat": d["origin_lat"],
        "origin_lng": d["origin_lng"],
        "dest_lat": d["dest_lat"],
        "dest_lng": d["dest_lng"],
        "travel_mode": d["travel_mode"],
        "routing_preference": d["routing_preference"],
        "distance_meters": d["distance_meters"],
        "distance_km": round(d["distance_meters"] / 1000.0, 2),
        "duration_seconds": d["duration_seconds"],
        "static_duration_seconds": d["static_duration_seconds"],
        "encoded_polyline": d["encoded_polyline"] or "",
        "route_description": d["route_description"] or "",
        "route_warnings": safe_json_loads(d["route_warnings_json"], []),
        "google_maps_url": d["google_maps_url"] or "",
        "departure_at": d["departure_at"],
        "estimated_arrival_at": d["estimated_arrival_at"],
        "planned_delivery_at": d["planned_delivery_at"],
        "buffer_minutes": d["buffer_minutes"],
        "weather": {
            "origin": safe_json_loads(d["weather_origin_json"], None),
            "midpoint": safe_json_loads(d["weather_midpoint_json"], None),
            "destination": safe_json_loads(d["weather_destination_json"], None),
            "status": d["weather_status"],
        },
        "risk_score": d["risk_score"],
        "risk_level": d["risk_level"],
        "risk_factors": safe_json_loads(d["risk_factors_json"], []),
        "recommendations": safe_json_loads(d["recommendations_json"], []),
        "api_source": d["api_source"],
        "weather_source": d["weather_source"],
        "is_demo": bool(d["is_demo"]),
        "analyzed_at": d["analyzed_at"],
    }


def _fetch_shipments_joined(
    conn,
    *,
    status: Optional[str] = None,
    priority: Optional[str] = None,
    risk_level: Optional[str] = None,
    search: Optional[str] = None,
    destination: Optional[str] = None,
    include_demo: bool = True,
    sort_by: str = "created_at",
    sort_dir: str = "desc",
) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []

    if status and status != "All":
        clauses.append("s.status = ?")
        params.append(status)
    if priority and priority != "All":
        clauses.append("s.priority = ?")
        params.append(priority)
    if risk_level and risk_level != "All":
        if risk_level == "Unanalyzed":
            clauses.append("a.risk_level IS NULL")
        else:
            clauses.append("a.risk_level = ?")
            params.append(risk_level)
    if destination:
        clauses.append("LOWER(s.destination) LIKE ?")
        params.append(f"%{destination.strip().lower()}%")
    if search:
        term = f"%{search.strip().lower()}%"
        clauses.append(
            "(LOWER(s.shipment_code) LIKE ? OR LOWER(s.origin) LIKE ? OR LOWER(s.destination) LIKE ? OR LOWER(s.customer_ref) LIKE ?)"
        )
        params.extend([term, term, term, term])
    if not include_demo:
        clauses.append("s.is_demo = 0")

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""

    sort_map = {
        "created_at": "s.created_at",
        "updated_at": "s.updated_at",
        "shipment_code": "s.shipment_code",
        "planned_delivery_at": "COALESCE(s.planned_delivery_at, '9999-12-31')",
        "estimated_arrival_at": "COALESCE(a.estimated_arrival_at, '9999-12-31')",
        "risk_score": "COALESCE(a.risk_score, -1)",
        "distance_meters": "COALESCE(a.distance_meters, -1)",
    }
    order_col = sort_map.get(sort_by, "s.created_at")
    order_dir = "ASC" if sort_dir.lower() == "asc" else "DESC"

    rows = conn.execute(
        f"""
        SELECT
            s.*,
            a.distance_meters AS la_distance_meters,
            a.duration_seconds AS la_duration_seconds,
            a.static_duration_seconds AS la_static_duration_seconds,
            a.estimated_arrival_at AS la_estimated_arrival_at,
            a.buffer_minutes AS la_buffer_minutes,
            a.risk_score AS la_risk_score,
            a.risk_level AS la_risk_level,
            a.weather_status AS la_weather_status,
            a.weather_destination_json AS la_weather_destination_json,
            a.google_maps_url AS la_google_maps_url,
            a.analyzed_at AS la_analyzed_at
        FROM shipments s
        LEFT JOIN route_analyses a ON s.latest_analysis_id = a.id
        {where_sql}
        ORDER BY {order_col} {order_dir}, s.id DESC
        """,
        params,
    ).fetchall()

    results = []
    for row in rows:
        d = dict(row)
        dest_wx = safe_json_loads(d["la_weather_destination_json"], None)
        results.append(
            {
                "id": d["id"],
                "shipment_code": d["shipment_code"],
                "customer_ref": d["customer_ref"] or "",
                "origin": d["origin"],
                "origin_place_id": d["origin_place_id"],
                "origin_lat": d["origin_lat"],
                "origin_lng": d["origin_lng"],
                "destination": d["destination"],
                "destination_place_id": d["destination_place_id"],
                "destination_lat": d["destination_lat"],
                "destination_lng": d["destination_lng"],
                "travel_mode": d["travel_mode"],
                "priority": d["priority"],
                "status": d["status"],
                "planned_departure_at": d["planned_departure_at"],
                "planned_delivery_at": d["planned_delivery_at"],
                "actual_delivery_at": d["actual_delivery_at"],
                "notes": d["notes"] or "",
                "is_demo": bool(d["is_demo"]),
                "latest_analysis_id": d["latest_analysis_id"],
                "created_at": d["created_at"],
                "updated_at": d["updated_at"],
                "distance_km": round(d["la_distance_meters"] / 1000.0, 2)
                if d["la_distance_meters"] is not None
                else None,
                "duration_seconds": d["la_duration_seconds"],
                "static_duration_seconds": d["la_static_duration_seconds"],
                "estimated_arrival_at": d["la_estimated_arrival_at"],
                "buffer_minutes": d["la_buffer_minutes"],
                "risk_score": d["la_risk_score"],
                "risk_level": d["la_risk_level"],
                "weather_status": d["la_weather_status"],
                "destination_weather_condition": dest_wx.get("condition") if dest_wx else None,
                "google_maps_url": d["la_google_maps_url"],
                "last_analyzed_at": d["la_analyzed_at"],
            }
        )
    return results


# ---------------------------------------------------------------------------
# Health & Configuration
# ---------------------------------------------------------------------------

@app.get("/api/health")
def health():
    return {"status": "ok", "service": "DeliveryPulse API", "version": "2.0.0"}


@app.get("/api/config/public")
def public_config():
    """Returns ONLY non-sensitive boolean status flags. NEVER returns any API key."""
    cfg = get_settings()
    return {
        "google_browser_key_configured": cfg.google_browser_key_configured,
        "google_server_key_configured": cfg.google_server_key_configured,
        "api_timeout_seconds": cfg.api_timeout_seconds,
        "route_cache_ttl_seconds": cfg.route_cache_ttl_seconds,
    }


@app.get("/api/config/status")
def system_status():
    cfg = get_settings()
    open_meteo = probe_open_meteo()
    with db_session() as conn:
        shipment_count = conn.execute("SELECT COUNT(*) FROM shipments").fetchone()[0]
        demo_count = conn.execute("SELECT COUNT(*) FROM shipments WHERE is_demo = 1").fetchone()[0]
        analysis_count = conn.execute("SELECT COUNT(*) FROM route_analyses").fetchone()[0]
        cache_count = conn.execute("SELECT COUNT(*) FROM api_cache").fetchone()[0]

    return {
        "google_routes_server_key_configured": cfg.google_server_key_configured,
        "google_maps_browser_key_configured": cfg.google_browser_key_configured,
        "env_file_exists": cfg.env_file.exists(),
        "database_path": str(cfg.database_path.name),
        "shipment_count": shipment_count,
        "demo_shipment_count": demo_count,
        "analysis_count": analysis_count,
        "cache_entries": cache_count,
        "open_meteo": open_meteo,
        "api_timeout_seconds": cfg.api_timeout_seconds,
        "route_cache_ttl_seconds": cfg.route_cache_ttl_seconds,
    }


# ---------------------------------------------------------------------------
# Overview
# ---------------------------------------------------------------------------

@app.get("/api/overview")
def get_overview():
    with db_session() as conn:
        total = conn.execute("SELECT COUNT(*) FROM shipments").fetchone()[0]
        demo_count = conn.execute("SELECT COUNT(*) FROM shipments WHERE is_demo = 1").fetchone()[0]
        monitored = conn.execute(
            """
            SELECT COUNT(*) FROM shipments
            WHERE status IN ('Monitored', 'In Transit', 'Delayed')
               OR (latest_analysis_id IS NOT NULL AND status NOT IN ('Completed', 'Cancelled'))
            """
        ).fetchone()[0]
        attention = conn.execute(
            """
            SELECT COUNT(*) FROM shipments s
            LEFT JOIN route_analyses a ON s.latest_analysis_id = a.id
            WHERE s.status NOT IN ('Completed', 'Cancelled')
              AND (s.status = 'Delayed' OR a.risk_level IN ('High', 'Medium'))
            """
        ).fetchone()[0]
        high_risk = conn.execute(
            """
            SELECT COUNT(*) FROM shipments s
            JOIN route_analyses a ON s.latest_analysis_id = a.id
            WHERE s.status NOT IN ('Completed', 'Cancelled') AND a.risk_level = 'High'
            """
        ).fetchone()[0]
        completed = conn.execute(
            "SELECT COUNT(*) FROM shipments WHERE status = 'Completed'"
        ).fetchone()[0]
        pending_analysis = conn.execute(
            "SELECT COUNT(*) FROM shipments WHERE latest_analysis_id IS NULL AND status NOT IN ('Completed', 'Cancelled')"
        ).fetchone()[0]
        recent_shipments = _fetch_shipments_joined(conn, sort_by="updated_at", sort_dir="desc")[:8]
        activity_rows = conn.execute(
            "SELECT * FROM activity_log ORDER BY id DESC LIMIT 12"
        ).fetchall()

    return {
        "counts": {
            "total": total,
            "monitored": monitored,
            "attention": attention,
            "high_risk": high_risk,
            "completed": completed,
            "pending_analysis": pending_analysis,
            "demo_records": demo_count,
        },
        "recent_shipments": recent_shipments,
        "recent_activity": [
            {
                "id": r["id"],
                "entity_type": r["entity_type"],
                "entity_id": r["entity_id"],
                "action": r["action"],
                "summary": r["summary"],
                "is_demo": bool(r["is_demo"]),
                "created_at": r["created_at"],
            }
            for r in activity_rows
        ],
    }


# ---------------------------------------------------------------------------
# Shipments CRUD & CSV
# ---------------------------------------------------------------------------

@app.get("/api/shipments")
def list_shipments(
    status: Optional[str] = Query(default=None),
    priority: Optional[str] = Query(default=None),
    risk_level: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    destination: Optional[str] = Query(default=None),
    include_demo: bool = Query(default=True),
    sort_by: str = Query(default="updated_at"),
    sort_dir: str = Query(default="desc"),
):
    with db_session() as conn:
        items = _fetch_shipments_joined(
            conn,
            status=status,
            priority=priority,
            risk_level=risk_level,
            search=search,
            destination=destination,
            include_demo=include_demo,
            sort_by=sort_by,
            sort_dir=sort_dir,
        )
    return {"items": items, "total": len(items)}


@app.get("/api/shipments/csv-template")
def download_csv_template():
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "origin",
            "destination",
            "priority",
            "travel_mode",
            "planned_departure_at",
            "planned_delivery_at",
            "customer_ref",
            "notes",
        ]
    )
    writer.writerow(
        [
            "Mumbai, Maharashtra, India",
            "Pune, Maharashtra, India",
            "Express",
            "DRIVE",
            "2026-12-22T08:00:00Z",
            "2026-12-22T13:30:00Z",
            "REF-1001",
            "Optional shipment notes",
        ]
    )
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=deliverypulse_shipments_template.csv"},
    )


MAX_CSV_UPLOAD_BYTES = 2 * 1024 * 1024  # 2 MB
MAX_CSV_DATA_ROWS = 2000


def _csv_safe_text(val: Any) -> Any:
    if isinstance(val, str) and val and val[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + val
    return val


@app.get("/api/shipments/export")
def export_shipments_csv(
    status: Optional[str] = Query(default=None),
    priority: Optional[str] = Query(default=None),
    risk_level: Optional[str] = Query(default=None),
    destination: Optional[str] = Query(default=None),
    include_demo: bool = Query(default=True),
):
    with db_session() as conn:
        items = _fetch_shipments_joined(
            conn,
            status=status,
            priority=priority,
            risk_level=risk_level,
            destination=destination,
            include_demo=include_demo,
            sort_by="shipment_code",
            sort_dir="asc",
        )

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "shipment_code",
            "record_type",
            "customer_ref",
            "origin",
            "destination",
            "travel_mode",
            "priority",
            "status",
            "distance_km",
            "duration_minutes",
            "planned_departure_at",
            "planned_delivery_at",
            "estimated_arrival_at",
            "actual_delivery_at",
            "buffer_minutes",
            "risk_score",
            "risk_level",
            "destination_weather",
            "last_analyzed_at",
            "notes",
        ]
    )
    for s in items:
        writer.writerow(
            [
                _csv_safe_text(s["shipment_code"]),
                "DEMO" if s["is_demo"] else "USER",
                _csv_safe_text(s["customer_ref"]),
                _csv_safe_text(s["origin"]),
                _csv_safe_text(s["destination"]),
                _csv_safe_text(s["travel_mode"]),
                _csv_safe_text(s["priority"]),
                _csv_safe_text(s["status"]),
                s["distance_km"] if s["distance_km"] is not None else "",
                round(s["duration_seconds"] / 60.0, 1) if s["duration_seconds"] is not None else "",
                _csv_safe_text(s["planned_departure_at"] or ""),
                _csv_safe_text(s["planned_delivery_at"] or ""),
                _csv_safe_text(s["estimated_arrival_at"] or ""),
                _csv_safe_text(s["actual_delivery_at"] or ""),
                s["buffer_minutes"] if s["buffer_minutes"] is not None else "",
                s["risk_score"] if s["risk_score"] is not None else "",
                _csv_safe_text(s["risk_level"] or ""),
                _csv_safe_text(s["destination_weather_condition"] or ""),
                _csv_safe_text(s["last_analyzed_at"] or ""),
                _csv_safe_text(s["notes"]),
            ]
        )
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=deliverypulse_operations_export.csv"},
    )


@app.post("/api/shipments/csv-import")
async def import_shipments_csv(file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Please upload a valid .csv file.")

    raw_bytes = await file.read(MAX_CSV_UPLOAD_BYTES + 1)
    if len(raw_bytes) > MAX_CSV_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"CSV file exceeds the maximum allowed size of {MAX_CSV_UPLOAD_BYTES // (1024 * 1024)} MB.",
        )
    try:
        content = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise HTTPException(status_code=400, detail="CSV file must be UTF-8 encoded.")

    reader = csv.DictReader(io.StringIO(content))
    if not reader.fieldnames:
        raise HTTPException(status_code=400, detail="CSV file appears to be empty or missing a header row.")

    normalized_headers = {h.strip().lower() for h in reader.fieldnames if h}
    required = {"origin", "destination"}
    missing = required - normalized_headers
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"Missing required CSV column(s): {', '.join(sorted(missing))}. Download the template for the expected format.",
        )

    valid_priorities = {"low": "Low", "standard": "Standard", "high": "High", "express": "Express"}
    valid_modes = {"drive": "DRIVE", "two_wheeler": "TWO_WHEELER", "bicycle": "BICYCLE", "walk": "WALK"}

    errors: list[dict[str, Any]] = []
    to_insert: list[dict[str, Any]] = []
    data_row_count = 0

    for idx, raw_row in enumerate(reader, start=2):
        row = {(k or "").strip().lower(): (v or "").strip() for k, v in raw_row.items()}
        if not any(row.values()):
            continue
        data_row_count += 1
        if data_row_count > MAX_CSV_DATA_ROWS:
            raise HTTPException(
                status_code=400,
                detail=f"CSV file exceeds the maximum allowed limit of {MAX_CSV_DATA_ROWS} non-empty data rows.",
            )

        origin = row.get("origin", "")
        destination = row.get("destination", "")
        if len(origin) < 2:
            errors.append({"row": idx, "message": "Origin is required and must be at least 2 characters."})
            continue
        if len(destination) < 2:
            errors.append({"row": idx, "message": "Destination is required and must be at least 2 characters."})
            continue
        if origin.lower() == destination.lower():
            errors.append({"row": idx, "message": "Origin and destination cannot be identical."})
            continue

        raw_priority = row.get("priority", "Standard").lower() or "standard"
        if raw_priority not in valid_priorities:
            errors.append(
                {"row": idx, "message": f"Invalid priority '{row.get('priority')}'. Use Low, Standard, High, or Express."}
            )
            continue

        raw_mode = row.get("travel_mode", "DRIVE").lower() or "drive"
        if raw_mode not in valid_modes:
            errors.append(
                {"row": idx, "message": f"Invalid travel_mode '{row.get('travel_mode')}'. Use DRIVE, TWO_WHEELER, BICYCLE, or WALK."}
            )
            continue

        planned_dep = row.get("planned_departure_at") or None
        planned_del = row.get("planned_delivery_at") or None
        if planned_dep and not _parse_iso_dt(planned_dep):
            errors.append(
                {"row": idx, "message": f"Invalid planned_departure_at '{planned_dep}'. Use ISO format (e.g. 2026-12-22T08:00:00Z)."}
            )
            continue
        if planned_del and not _parse_iso_dt(planned_del):
            errors.append(
                {"row": idx, "message": f"Invalid planned_delivery_at '{planned_del}'. Use ISO format (e.g. 2026-12-22T13:30:00Z)."}
            )
            continue
        if planned_dep and planned_del and _parse_iso_dt(planned_del) <= _parse_iso_dt(planned_dep):
            errors.append({"row": idx, "message": "planned_delivery_at must be later than planned_departure_at."})
            continue

        to_insert.append(
            {
                "origin": origin,
                "destination": destination,
                "priority": valid_priorities[raw_priority],
                "travel_mode": valid_modes[raw_mode],
                "planned_departure_at": planned_dep,
                "planned_delivery_at": planned_del,
                "customer_ref": row.get("customer_ref", "")[:80],
                "notes": row.get("notes", "")[:1000],
            }
        )

    created_codes: list[str] = []
    if to_insert:
        now = utc_now_iso()
        with db_session() as conn:
            for item in to_insert:
                code = generate_shipment_code(conn, prefix="DP")
                conn.execute(
                    """
                    INSERT INTO shipments (
                        shipment_code, customer_ref, origin, destination,
                        travel_mode, priority, status, planned_departure_at,
                        planned_delivery_at, notes, is_demo, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, 'Pending Analysis', ?, ?, ?, 0, ?, ?)
                    """,
                    (
                        code,
                        item["customer_ref"],
                        item["origin"],
                        item["destination"],
                        item["travel_mode"],
                        item["priority"],
                        item["planned_departure_at"],
                        item["planned_delivery_at"],
                        item["notes"],
                        now,
                        now,
                    ),
                )
                created_codes.append(code)
            log_activity(
                conn,
                entity_type="shipment",
                action="csv_imported",
                summary=f"Imported {len(created_codes)} shipment(s) from CSV '{file.filename}'",
            )

    return {
        "imported_count": len(created_codes),
        "created_codes": created_codes,
        "error_count": len(errors),
        "errors": errors,
    }


@app.post("/api/shipments/demo/load")
def load_demo_shipments():
    """Explicitly loads clearly labelled demonstration shipment records (no fabricated route data)."""
    now = utc_now_iso()
    loaded = 0
    with db_session() as conn:
        for item in get_demo_shipments():
            exists = conn.execute(
                "SELECT 1 FROM shipments WHERE shipment_code = ?",
                (item["shipment_code"],),
            ).fetchone()
            if exists:
                continue
            conn.execute(
                """
                INSERT INTO shipments (
                    shipment_code, customer_ref, origin, destination,
                    travel_mode, priority, status, planned_departure_at,
                    planned_delivery_at, actual_delivery_at, notes,
                    is_demo, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                """,
                (
                    item["shipment_code"],
                    item["customer_ref"],
                    item["origin"],
                    item["destination"],
                    item["travel_mode"],
                    item["priority"],
                    item["status"],
                    item["planned_departure_at"],
                    item["planned_delivery_at"],
                    item["actual_delivery_at"],
                    item["notes"],
                    now,
                    now,
                ),
            )
            loaded += 1
        if loaded:
            log_activity(
                conn,
                entity_type="shipment",
                action="demo_loaded",
                summary=f"Loaded {loaded} clearly labelled demonstration shipment(s)",
                is_demo=True,
            )
    return {"loaded_count": loaded}


@app.delete("/api/shipments/demo/clear")
def clear_demo_shipments():
    with db_session() as conn:
        cur = conn.execute("DELETE FROM shipments WHERE is_demo = 1")
        deleted = cur.rowcount
        conn.execute("DELETE FROM route_analyses WHERE is_demo = 1")
        if deleted:
            log_activity(
                conn,
                entity_type="shipment",
                action="demo_cleared",
                summary=f"Removed {deleted} demonstration shipment(s)",
                is_demo=False,
            )
    return {"deleted_count": deleted}


@app.get("/api/shipments/{shipment_id}")
def get_shipment_detail(shipment_id: int):
    with db_session() as conn:
        items = _fetch_shipments_joined(conn)
        match = next((s for s in items if s["id"] == shipment_id), None)
        if not match:
            raise HTTPException(status_code=404, detail="Shipment not found.")
        analyses = conn.execute(
            "SELECT * FROM route_analyses WHERE shipment_id = ? ORDER BY analyzed_at DESC, id DESC",
            (shipment_id,),
        ).fetchall()
    return {
        "shipment": match,
        "analyses": [_serialize_analysis(a) for a in analyses],
    }


@app.post("/api/shipments", status_code=201)
def create_shipment(payload: ShipmentCreate):
    if payload.origin.strip().lower() == payload.destination.strip().lower():
        raise HTTPException(status_code=400, detail="Origin and destination must be different locations.")

    if payload.planned_departure_at and payload.planned_delivery_at:
        dep = _parse_iso_dt(payload.planned_departure_at)
        dlv = _parse_iso_dt(payload.planned_delivery_at)
        if dep and dlv and dlv <= dep:
            raise HTTPException(
                status_code=400,
                detail="Planned delivery time must be later than planned departure time.",
            )

    now = utc_now_iso()
    with db_session() as conn:
        code = generate_shipment_code(conn, prefix="DP")
        cur = conn.execute(
            """
            INSERT INTO shipments (
                shipment_code, customer_ref, origin, origin_place_id, origin_lat, origin_lng,
                destination, destination_place_id, destination_lat, destination_lng,
                travel_mode, priority, status, planned_departure_at, planned_delivery_at,
                actual_delivery_at, notes, is_demo, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
            """,
            (
                code,
                payload.customer_ref.strip(),
                payload.origin.strip(),
                payload.origin_place_id,
                payload.origin_lat,
                payload.origin_lng,
                payload.destination.strip(),
                payload.destination_place_id,
                payload.destination_lat,
                payload.destination_lng,
                payload.travel_mode,
                payload.priority,
                payload.status,
                payload.planned_departure_at,
                payload.planned_delivery_at,
                payload.actual_delivery_at,
                payload.notes.strip(),
                now,
                now,
            ),
        )
        new_id = cur.lastrowid
        log_activity(
            conn,
            entity_type="shipment",
            entity_id=code,
            action="created",
            summary=f"Created shipment {code} ({payload.origin.strip()} → {payload.destination.strip()})",
        )
        created = next(s for s in _fetch_shipments_joined(conn) if s["id"] == new_id)
    return created


@app.patch("/api/shipments/{shipment_id}")
def update_shipment(shipment_id: int, payload: ShipmentUpdate):
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields supplied for update.")

    with db_session() as conn:
        existing = conn.execute("SELECT * FROM shipments WHERE id = ?", (shipment_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Shipment not found.")

        new_origin = updates.get("origin", existing["origin"])
        new_dest = updates.get("destination", existing["destination"])
        if str(new_origin).strip().lower() == str(new_dest).strip().lower():
            raise HTTPException(status_code=400, detail="Origin and destination must be different locations.")

        dep_str = updates.get("planned_departure_at", existing["planned_departure_at"])
        dlv_str = updates.get("planned_delivery_at", existing["planned_delivery_at"])
        if dep_str and dlv_str:
            dep = _parse_iso_dt(dep_str)
            dlv = _parse_iso_dt(dlv_str)
            if dep and dlv and dlv <= dep:
                raise HTTPException(
                    status_code=400,
                    detail="Planned delivery time must be later than planned departure time.",
                )

        allowed_cols = {
            "customer_ref",
            "origin",
            "origin_place_id",
            "origin_lat",
            "origin_lng",
            "destination",
            "destination_place_id",
            "destination_lat",
            "destination_lng",
            "travel_mode",
            "priority",
            "status",
            "planned_departure_at",
            "planned_delivery_at",
            "actual_delivery_at",
            "notes",
        }
        set_clauses = []
        values = []
        for col, val in updates.items():
            if col not in allowed_cols:
                continue
            set_clauses.append(f"{col} = ?")
            values.append(val.strip() if isinstance(val, str) else val)

        set_clauses.append("updated_at = ?")
        values.append(utc_now_iso())
        values.append(shipment_id)

        conn.execute(
            f"UPDATE shipments SET {', '.join(set_clauses)} WHERE id = ?",
            values,
        )
        code = existing["shipment_code"]
        changed_summary = ", ".join(k.replace("_", " ") for k in updates.keys())
        log_activity(
            conn,
            entity_type="shipment",
            entity_id=code,
            action="updated",
            summary=f"Updated {code} ({changed_summary})",
            is_demo=bool(existing["is_demo"]),
        )
        updated = next(s for s in _fetch_shipments_joined(conn) if s["id"] == shipment_id)
    return updated


@app.delete("/api/shipments/{shipment_id}")
def delete_shipment(shipment_id: int):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM shipments WHERE id = ?", (shipment_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Shipment not found.")
        code = existing["shipment_code"]
        conn.execute("DELETE FROM route_analyses WHERE shipment_id = ?", (shipment_id,))
        conn.execute("DELETE FROM shipments WHERE id = ?", (shipment_id,))
        log_activity(
            conn,
            entity_type="shipment",
            entity_id=code,
            action="deleted",
            summary=f"Deleted shipment {code}",
            is_demo=bool(existing["is_demo"]),
        )
    return {"deleted": True, "shipment_code": code}


# ---------------------------------------------------------------------------
# Route Analysis (Google Maps Routes API v2 + Open-Meteo + Risk Engine)
# ---------------------------------------------------------------------------

def _get_cached_payload(conn, key: str) -> Optional[dict[str, Any]]:
    row = conn.execute("SELECT payload_json, expires_at FROM api_cache WHERE cache_key = ?", (key,)).fetchone()
    if not row:
        return None
    expires = _parse_iso_dt(row["expires_at"])
    if not expires or expires <= datetime.now(timezone.utc):
        conn.execute("DELETE FROM api_cache WHERE cache_key = ?", (key,))
        return None
    return safe_json_loads(row["payload_json"], None)


def _set_cached_payload(conn, key: str, provider: str, payload: dict[str, Any], ttl_seconds: int) -> None:
    if ttl_seconds <= 0:
        return
    now_dt = datetime.now(timezone.utc).replace(microsecond=0)
    exp_dt = now_dt + timedelta(seconds=ttl_seconds)
    conn.execute(
        """
        INSERT INTO api_cache (cache_key, provider, payload_json, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(cache_key) DO UPDATE SET
            payload_json = excluded.payload_json,
            created_at = excluded.created_at,
            expires_at = excluded.expires_at
        """,
        (key, provider, json.dumps(payload), now_dt.isoformat(), exp_dt.isoformat()),
    )


@app.post("/api/routes/analyze")
def analyze_route(req: RouteAnalyzeRequest):
    if req.origin.strip().lower() == req.destination.strip().lower():
        raise HTTPException(status_code=400, detail="Origin and destination must be different locations.")

    cfg = get_settings()
    shipment_row = None
    if req.shipment_id is not None:
        with db_session() as conn:
            shipment_row = conn.execute("SELECT * FROM shipments WHERE id = ?", (req.shipment_id,)).fetchone()
            if not shipment_row:
                raise HTTPException(status_code=404, detail="Selected shipment not found.")

    cache_key = route_cache_key(
        req.origin,
        req.origin_place_id,
        req.origin_lat,
        req.origin_lng,
        req.destination,
        req.destination_place_id,
        req.destination_lat,
        req.destination_lng,
        req.travel_mode,
        req.planned_departure_at,
    )

    route_data = None
    served_from_cache = False
    if not req.force_refresh:
        with db_session() as conn:
            route_data = _get_cached_payload(conn, cache_key)
            if route_data:
                served_from_cache = True

    if route_data is None:
        try:
            route_data = compute_route(
                origin=req.origin,
                destination=req.destination,
                origin_place_id=req.origin_place_id,
                origin_lat=req.origin_lat,
                origin_lng=req.origin_lng,
                destination_place_id=req.destination_place_id,
                dest_lat=req.destination_lat,
                dest_lng=req.destination_lng,
                travel_mode=req.travel_mode,
                departure_time_iso=req.planned_departure_at,
            )
        except GoogleMapsError as exc:
            raise HTTPException(
                status_code=exc.status_code,
                detail={
                    "code": exc.code,
                    "message": exc.message,
                    "details": exc.details,
                    "provider": "google_routes_api",
                },
            )
        with db_session() as conn:
            _set_cached_payload(conn, cache_key, "google_routes_api", route_data, cfg.route_cache_ttl_seconds)

    # Fetch multi-point weather from Open-Meteo (origin, midpoint from decoded polyline, destination)
    origin_pt = (route_data["origin_lat"], route_data["origin_lng"])
    dest_pt = (route_data["dest_lat"], route_data["dest_lng"])
    mid_pt = pick_midpoint(route_data.get("encoded_polyline", ""), origin_pt, dest_pt)

    wx_cache_key = f"openmeteo:{round(origin_pt[0],2)},{round(origin_pt[1],2)}:{round(mid_pt[0],2)},{round(mid_pt[1],2)}:{round(dest_pt[0],2)},{round(dest_pt[1],2)}"
    weather_bundle = None
    if not req.force_refresh:
        with db_session() as conn:
            weather_bundle = _get_cached_payload(conn, wx_cache_key)
    if weather_bundle is None:
        weather_bundle = fetch_corridor_weather(origin_pt, mid_pt, dest_pt)
        if weather_bundle.get("status") == "available":
            with db_session() as conn:
                _set_cached_payload(conn, wx_cache_key, "open-meteo", weather_bundle, cfg.weather_cache_ttl_seconds)

    # Departure, ETA, and buffer calculations
    departure_dt = _parse_iso_dt(req.planned_departure_at) or datetime.now(timezone.utc).replace(microsecond=0)
    duration_sec = int(route_data["duration_seconds"])
    eta_dt = departure_dt + timedelta(seconds=duration_sec)
    planned_dt = _parse_iso_dt(req.planned_delivery_at)
    buffer_minutes: Optional[float] = None
    if planned_dt is not None:
        buffer_minutes = round((planned_dt - eta_dt).total_seconds() / 60.0, 1)

    static_sec = route_data.get("static_duration_seconds")
    risk = evaluate_delivery_risk(
        distance_km=route_data["distance_meters"] / 1000.0,
        duration_minutes=duration_sec / 60.0,
        buffer_minutes=buffer_minutes,
        priority=req.priority,
        weather_points=[
            weather_bundle.get("origin"),
            weather_bundle.get("midpoint"),
            weather_bundle.get("destination"),
        ],
        static_duration_minutes=(static_sec / 60.0) if static_sec else None,
        travel_mode=req.travel_mode,
    )

    is_demo = bool(shipment_row["is_demo"]) if shipment_row else False
    analyzed_at = utc_now_iso()

    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO route_analyses (
                shipment_id, origin_input, destination_input,
                origin_resolved, destination_resolved,
                origin_lat, origin_lng, dest_lat, dest_lng,
                travel_mode, routing_preference,
                distance_meters, duration_seconds, static_duration_seconds,
                encoded_polyline, route_description, route_warnings_json,
                google_maps_url, departure_at, estimated_arrival_at,
                planned_delivery_at, buffer_minutes,
                weather_origin_json, weather_midpoint_json, weather_destination_json,
                weather_status, risk_score, risk_level,
                risk_factors_json, recommendations_json,
                api_source, weather_source, is_demo, analyzed_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                req.shipment_id if req.save_to_shipment else None,
                req.origin.strip(),
                req.destination.strip(),
                route_data["origin_resolved"],
                route_data["destination_resolved"],
                route_data["origin_lat"],
                route_data["origin_lng"],
                route_data["dest_lat"],
                route_data["dest_lng"],
                route_data["travel_mode"],
                route_data.get("routing_preference"),
                route_data["distance_meters"],
                duration_sec,
                static_sec,
                route_data.get("encoded_polyline", ""),
                route_data.get("route_description", ""),
                json.dumps(route_data.get("warnings", [])),
                route_data.get("google_maps_url", ""),
                departure_dt.isoformat(),
                eta_dt.isoformat(),
                planned_dt.isoformat() if planned_dt else None,
                buffer_minutes,
                json.dumps(weather_bundle.get("origin")),
                json.dumps(weather_bundle.get("midpoint")),
                json.dumps(weather_bundle.get("destination")),
                weather_bundle.get("status", "unavailable"),
                risk["risk_score"],
                risk["risk_level"],
                json.dumps(risk["factors"]),
                json.dumps(risk["recommendations"]),
                "google_routes_api",
                "open-meteo",
                1 if is_demo else 0,
                analyzed_at,
            ),
        )
        analysis_id = cur.lastrowid

        if req.shipment_id is not None and req.save_to_shipment and shipment_row is not None:
            next_status = shipment_row["status"]
            if next_status in ("Draft", "Pending Analysis"):
                next_status = "Monitored"
            conn.execute(
                """
                UPDATE shipments
                SET latest_analysis_id = ?,
                    origin_lat = ?,
                    origin_lng = ?,
                    destination_lat = ?,
                    destination_lng = ?,
                    status = ?,
                    updated_at = ?
                WHERE id = ?
                """,
                (
                    analysis_id,
                    route_data["origin_lat"],
                    route_data["origin_lng"],
                    route_data["dest_lat"],
                    route_data["dest_lng"],
                    next_status,
                    analyzed_at,
                    req.shipment_id,
                ),
            )
            log_activity(
                conn,
                entity_type="analysis",
                entity_id=shipment_row["shipment_code"],
                action="route_analyzed",
                summary=f"Analyzed {shipment_row['shipment_code']}: {route_data['distance_meters']/1000:.1f} km, {risk['risk_level']} risk ({risk['risk_score']}/100)",
                is_demo=is_demo,
            )
        else:
            log_activity(
                conn,
                entity_type="analysis",
                entity_id=analysis_id,
                action="route_analyzed",
                summary=f"Analyzed route {req.origin.strip()} → {req.destination.strip()} ({risk['risk_level']} risk, {risk['risk_score']}/100)",
            )

        saved_row = conn.execute("SELECT * FROM route_analyses WHERE id = ?", (analysis_id,)).fetchone()

    result = _serialize_analysis(saved_row)
    result["served_from_cache"] = served_from_cache
    return result


@app.get("/api/routes/history")
def route_history(limit: int = Query(default=20, ge=1, le=100)):
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT a.*, s.shipment_code
            FROM route_analyses a
            LEFT JOIN shipments s ON a.shipment_id = s.id
            ORDER BY a.analyzed_at DESC, a.id DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
    items = []
    for r in rows:
        serialized = _serialize_analysis(r)
        serialized["shipment_code"] = r["shipment_code"]
        items.append(serialized)
    return {"items": items}


@app.get("/api/routes/analyses/{analysis_id}")
def get_route_analysis(analysis_id: int):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM route_analyses WHERE id = ?", (analysis_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Route analysis not found.")
    return _serialize_analysis(row)


@app.post("/api/routes/analyses/{analysis_id}/promote", status_code=201)
def promote_analysis_to_shipment(analysis_id: int, payload: PromoteAnalysisRequest):
    """Promote an unlinked saved route analysis into a tracked shipment with 0 external API calls."""
    with db_session() as conn:
        row = conn.execute("SELECT * FROM route_analyses WHERE id = ?", (analysis_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Route analysis not found.")
        if row["shipment_id"] is not None:
            raise HTTPException(
                status_code=409,
                detail="This analysis is already linked to a shipment.",
            )

        origin_wx = safe_json_loads(row["weather_origin_json"], None)
        midpoint_wx = safe_json_loads(row["weather_midpoint_json"], None)
        dest_wx = safe_json_loads(row["weather_destination_json"], None)
        static_sec = row["static_duration_seconds"]

        risk = evaluate_delivery_risk(
            distance_km=row["distance_meters"] / 1000.0,
            duration_minutes=row["duration_seconds"] / 60.0,
            buffer_minutes=row["buffer_minutes"],
            priority=payload.priority,
            weather_points=[origin_wx, midpoint_wx, dest_wx],
            static_duration_minutes=(static_sec / 60.0) if static_sec else None,
            travel_mode=row["travel_mode"],
        )

        now = utc_now_iso()
        code = generate_shipment_code(conn, prefix="DP")
        origin_text = (row["origin_resolved"] or row["origin_input"] or "").strip()
        dest_text = (row["destination_resolved"] or row["destination_input"] or "").strip()

        cur = conn.execute(
            """
            INSERT INTO shipments (
                shipment_code, customer_ref, origin, origin_lat, origin_lng,
                destination, destination_lat, destination_lng,
                travel_mode, priority, status,
                planned_departure_at, planned_delivery_at,
                notes, is_demo, latest_analysis_id,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Monitored', ?, ?, ?, 0, ?, ?, ?)
            """,
            (
                code,
                payload.customer_ref.strip(),
                origin_text,
                row["origin_lat"],
                row["origin_lng"],
                dest_text,
                row["dest_lat"],
                row["dest_lng"],
                row["travel_mode"],
                payload.priority,
                row["departure_at"],
                row["planned_delivery_at"],
                payload.notes.strip(),
                analysis_id,
                now,
                now,
            ),
        )
        new_shipment_id = cur.lastrowid

        conn.execute(
            """
            UPDATE route_analyses
            SET shipment_id = ?,
                risk_score = ?,
                risk_level = ?,
                risk_factors_json = ?,
                recommendations_json = ?
            WHERE id = ?
            """,
            (
                new_shipment_id,
                risk["risk_score"],
                risk["risk_level"],
                json.dumps(risk["factors"]),
                json.dumps(risk["recommendations"]),
                analysis_id,
            ),
        )

        log_activity(
            conn,
            entity_type="shipment",
            entity_id=code,
            action="created_from_analysis",
            summary=f"Promoted analysis #{analysis_id} ({origin_text} → {dest_text}) to shipment {code}",
        )

        shipment = next(s for s in _fetch_shipments_joined(conn) if s["id"] == new_shipment_id)
        updated_row = conn.execute("SELECT * FROM route_analyses WHERE id = ?", (analysis_id,)).fetchone()

    serialized = _serialize_analysis(updated_row)
    serialized["shipment_code"] = code
    return {"shipment": shipment, "analysis": serialized}


# ---------------------------------------------------------------------------
# Business Analytics (strictly stored SQLite records)
# ---------------------------------------------------------------------------

_WEATHER_SEVERITY_ORDER = [
    "Thunderstorm",
    "Heavy Rain",
    "Snow",
    "Rain",
    "Fog",
    "Cloudy",
    "Clear",
    "Unavailable",
]
_WEATHER_RANK = {name: len(_WEATHER_SEVERITY_ORDER) - i for i, name in enumerate(_WEATHER_SEVERITY_ORDER)}


def _worst_corridor_condition(wx_dicts: list[Optional[dict[str, Any]]]) -> str:
    conditions = []
    for wx in wx_dicts:
        if isinstance(wx, dict) and wx.get("available"):
            cond = str(wx.get("condition") or "Unavailable")
            conditions.append(cond)
    if not conditions:
        return "Unavailable"
    return max(conditions, key=lambda c: _WEATHER_RANK.get(c, 1))


@app.get("/api/analytics")
def get_analytics(
    include_demo: bool = Query(default=True),
    priority: Optional[str] = Query(default=None),
    scope: str = Query(default="all"),
):
    allowed_priorities = {"Express", "High", "Standard", "Low"}
    norm_priority: Optional[str] = None
    if priority is not None and priority.strip() != "" and priority.strip() != "All":
        if priority.strip() not in allowed_priorities:
            raise HTTPException(
                status_code=400,
                detail="Invalid priority filter. Use Express, High, Standard, or Low.",
            )
        norm_priority = priority.strip()

    norm_scope = (scope or "all").strip().lower()
    if norm_scope not in {"all", "active", "completed"}:
        raise HTTPException(
            status_code=400,
            detail="Invalid scope filter. Use all, active, or completed.",
        )

    with db_session() as conn:
        shipments = _fetch_shipments_joined(
            conn,
            include_demo=include_demo,
            priority=norm_priority,
        )
        if norm_scope == "active":
            shipments = [s for s in shipments if s["status"] not in ("Completed", "Cancelled")]
        elif norm_scope == "completed":
            shipments = [s for s in shipments if s["status"] == "Completed"]

        analysis_ids = [s["latest_analysis_id"] for s in shipments if s.get("latest_analysis_id") is not None]
        analysis_extra: dict[int, dict[str, Any]] = {}
        if analysis_ids:
            placeholders = ",".join("?" for _ in analysis_ids)
            extra_rows = conn.execute(
                f"""
                SELECT id, risk_factors_json, weather_origin_json, weather_midpoint_json, weather_destination_json
                FROM route_analyses
                WHERE id IN ({placeholders})
                """,
                analysis_ids,
            ).fetchall()
            for r in extra_rows:
                analysis_extra[r["id"]] = dict(r)

    total = len(shipments)
    analyzed = [s for s in shipments if s["distance_km"] is not None]
    active_shipments = [s for s in shipments if s["status"] not in ("Completed", "Cancelled")]

    # Status distribution
    status_counts: dict[str, int] = {}
    priority_counts: dict[str, int] = {}
    risk_counts: dict[str, int] = {"Low": 0, "Medium": 0, "High": 0, "Unanalyzed": 0}
    distance_bins = [
        {"label": "< 50 km", "min": 0, "max": 50, "count": 0},
        {"label": "50–150 km", "min": 50, "max": 150, "count": 0},
        {"label": "150–300 km", "min": 150, "max": 300, "count": 0},
        {"label": "300–600 km", "min": 300, "max": 600, "count": 0},
        {"label": "600+ km", "min": 600, "max": float("inf"), "count": 0},
    ]
    mode_durations: dict[str, list[float]] = {}
    monthly_volume: dict[str, int] = {}

    for s in shipments:
        status_counts[s["status"]] = status_counts.get(s["status"], 0) + 1
        priority_counts[s["priority"]] = priority_counts.get(s["priority"], 0) + 1
        rl = s["risk_level"] or "Unanalyzed"
        risk_counts[rl] = risk_counts.get(rl, 0) + 1
        month_key = (s["created_at"] or "")[:7]
        if month_key:
            monthly_volume[month_key] = monthly_volume.get(month_key, 0) + 1

    for s in analyzed:
        dist = float(s["distance_km"])
        for b in distance_bins:
            if b["min"] <= dist < b["max"]:
                b["count"] += 1
                break
        if s["duration_seconds"] is not None:
            mode_durations.setdefault(s["travel_mode"], []).append(s["duration_seconds"] / 60.0)

    avg_duration_min = (
        round(
            sum(s["duration_seconds"] for s in analyzed if s["duration_seconds"] is not None)
            / max(1, len([s for s in analyzed if s["duration_seconds"] is not None]))
            / 60.0,
            1,
        )
        if analyzed
        else None
    )
    avg_distance_km = (
        round(sum(float(s["distance_km"]) for s in analyzed) / len(analyzed), 1)
        if analyzed
        else None
    )

    # Delivery performance — ONLY computed when actual_delivery_at AND planned_delivery_at exist
    with_actuals = [
        s for s in shipments if s.get("actual_delivery_at") and s.get("planned_delivery_at")
    ]
    delivery_performance: dict[str, Any]
    if with_actuals:
        on_time = 0
        delayed = 0
        variances: list[float] = []
        for s in with_actuals:
            actual_dt = _parse_iso_dt(s["actual_delivery_at"])
            planned_dt = _parse_iso_dt(s["planned_delivery_at"])
            if not actual_dt or not planned_dt:
                continue
            var_min = (actual_dt - planned_dt).total_seconds() / 60.0
            variances.append(var_min)
            if var_min <= 0:
                on_time += 1
            else:
                delayed += 1
        valid_count = on_time + delayed
        delivery_performance = {
            "available": valid_count > 0,
            "completed_with_timestamps": valid_count,
            "on_time_count": on_time,
            "delayed_count": delayed,
            "on_time_rate_pct": round((on_time / valid_count) * 100.0, 1) if valid_count else None,
            "avg_variance_minutes": round(sum(variances) / len(variances), 1) if variances else None,
        }
    else:
        delivery_performance = {
            "available": False,
            "completed_with_timestamps": 0,
            "on_time_count": None,
            "delayed_count": None,
            "on_time_rate_pct": None,
            "avg_variance_minutes": None,
        }

    # --- Additive Executive BI Metrics ---
    risk_scores = [float(s["risk_score"]) for s in analyzed if s["risk_score"] is not None]
    buffers = [float(s["buffer_minutes"]) for s in analyzed if s["buffer_minutes"] is not None]
    at_risk_active_count = sum(1 for s in active_shipments if s.get("risk_level") in ("Medium", "High"))
    missing_deadline_count = sum(1 for s in active_shipments if not (s.get("planned_delivery_at") or "").strip())
    negative_buffer_count = sum(1 for b in buffers if b < 0)

    traffic_delays_min: list[float] = []
    traffic_delays_pct: list[float] = []
    factor_totals: dict[str, dict[str, Any]] = {}
    weather_groups: dict[str, dict[str, Any]] = {}
    corridor_groups: dict[tuple[str, str], dict[str, Any]] = {}
    scatter_points: list[dict[str, Any]] = []

    for s in analyzed:
        dur_min = (s["duration_seconds"] / 60.0) if s["duration_seconds"] is not None else 0.0
        static_sec = s.get("static_duration_seconds")
        has_static = static_sec is not None and static_sec > 0
        static_min = (static_sec / 60.0) if has_static else None
        delay_min = max(0.0, dur_min - static_min) if static_min is not None else 0.0
        delay_pct = ((dur_min - static_min) / static_min) * 100.0 if (static_min is not None and static_min > 0) else None
        if delay_pct is not None:
            delay_pct = max(0.0, delay_pct)
        if has_static:
            traffic_delays_min.append(delay_min)
            if delay_pct is not None:
                traffic_delays_pct.append(delay_pct)

        extra = analysis_extra.get(s["latest_analysis_id"]) if s.get("latest_analysis_id") is not None else None
        factors_raw = safe_json_loads(extra.get("risk_factors_json") if extra else None, [])
        if isinstance(factors_raw, list):
            seen_for_shipment: set[str] = set()
            for f in factors_raw:
                if not isinstance(f, dict) or "name" not in f:
                    continue
                fname = str(f["name"])
                try:
                    pts = float(f.get("points") or 0.0)
                except (TypeError, ValueError):
                    pts = 0.0
                entry = factor_totals.setdefault(
                    fname,
                    {"total": 0.0, "max": pts, "impacted": 0},
                )
                entry["total"] += pts
                if pts > entry["max"]:
                    entry["max"] = pts
                if pts > 0 and fname not in seen_for_shipment:
                    entry["impacted"] += 1
                    seen_for_shipment.add(fname)

        wx_o = safe_json_loads(extra.get("weather_origin_json") if extra else None, None)
        wx_m = safe_json_loads(extra.get("weather_midpoint_json") if extra else None, None)
        wx_d = safe_json_loads(extra.get("weather_destination_json") if extra else None, None)
        worst_wx = _worst_corridor_condition([wx_o, wx_m, wx_d])

        wg = weather_groups.setdefault(
            worst_wx,
            {"count": 0, "risks": [], "delays": [], "distances": []},
        )
        wg["count"] += 1
        if s["risk_score"] is not None:
            wg["risks"].append(float(s["risk_score"]))
        if has_static:
            wg["delays"].append(delay_min)
        wg["distances"].append(float(s["distance_km"]))

        lane_key = (s["origin"], s["destination"])
        cg = corridor_groups.setdefault(
            lane_key,
            {
                "count": 0,
                "distances": [],
                "durations": [],
                "statics": [],
                "delays": [],
                "delay_pcts": [],
                "risks": [],
                "buffers": [],
                "weathers": [],
            },
        )
        cg["count"] += 1
        cg["distances"].append(float(s["distance_km"]))
        cg["durations"].append(dur_min)
        if static_min is not None:
            cg["statics"].append(static_min)
            cg["delays"].append(delay_min)
            if delay_pct is not None:
                cg["delay_pcts"].append(delay_pct)
        if s["risk_score"] is not None:
            cg["risks"].append(float(s["risk_score"]))
        if s["buffer_minutes"] is not None:
            cg["buffers"].append(float(s["buffer_minutes"]))
        cg["weathers"].append(worst_wx)

        if len(scatter_points) < 100:
            scatter_points.append(
                {
                    "shipment_code": s["shipment_code"],
                    "origin": s["origin"],
                    "destination": s["destination"],
                    "travel_mode": s["travel_mode"],
                    "priority": s["priority"],
                    "distance_km": round(float(s["distance_km"]), 1),
                    "duration_min": round(dur_min, 1),
                    "static_duration_min": round(static_min, 1) if static_min is not None else None,
                    "traffic_delay_min": round(delay_min, 1),
                    "traffic_delay_pct": round(delay_pct, 1) if delay_pct is not None else None,
                    "buffer_minutes": round(float(s["buffer_minutes"]), 1) if s["buffer_minutes"] is not None else None,
                    "risk_score": s["risk_score"],
                    "risk_level": s["risk_level"],
                    "worst_weather": worst_wx,
                }
            )

    summary_kpis = {
        "active_shipments": len(active_shipments),
        "analyzed_coverage_pct": round((len(analyzed) / total) * 100.0, 1) if total > 0 else None,
        "at_risk_active_count": at_risk_active_count,
        "at_risk_pct": round((at_risk_active_count / len(active_shipments)) * 100.0, 1) if active_shipments else None,
        "avg_risk_score": round(sum(risk_scores) / len(risk_scores), 1) if risk_scores else None,
        "avg_traffic_delay_minutes": round(sum(traffic_delays_min) / len(traffic_delays_min), 1) if traffic_delays_min else None,
        "avg_traffic_delay_pct": round(sum(traffic_delays_pct) / len(traffic_delays_pct), 1) if traffic_delays_pct else None,
        "avg_buffer_minutes": round(sum(buffers) / len(buffers), 1) if buffers else None,
        "negative_buffer_count": negative_buffer_count,
        "missing_deadline_count": missing_deadline_count,
    }

    analyzed_count = len(analyzed)
    risk_driver_breakdown = [
        {
            "factor": fname,
            "avg_points": round(info["total"] / analyzed_count, 2) if analyzed_count else 0.0,
            "total_points": round(info["total"], 1),
            "max_points": round(info["max"], 1),
            "shipments_impacted": info["impacted"],
            "is_baseline": fname == "Base baseline",
        }
        for fname, info in factor_totals.items()
    ]
    risk_driver_breakdown.sort(key=lambda x: (x["is_baseline"], -x["avg_points"], x["factor"]))

    priority_risk_matrix = []
    for p in ["Express", "High", "Standard", "Low"]:
        p_rows = [s for s in shipments if s["priority"] == p]
        p_scores = [float(s["risk_score"]) for s in p_rows if s["risk_score"] is not None]
        priority_risk_matrix.append(
            {
                "priority": p,
                "low": sum(1 for s in p_rows if s["risk_level"] == "Low"),
                "medium": sum(1 for s in p_rows if s["risk_level"] == "Medium"),
                "high": sum(1 for s in p_rows if s["risk_level"] == "High"),
                "unanalyzed": sum(1 for s in p_rows if s["risk_level"] is None),
                "total": len(p_rows),
                "avg_risk_score": round(sum(p_scores) / len(p_scores), 1) if p_scores else None,
            }
        )

    unanalyzed_count = sum(1 for s in shipments if s["distance_km"] is None)
    buffer_buckets = [
        {"label": "< 0 min (Late)", "count": 0, "analyzed_only_count": 0},
        {"label": "0–30 min (Critical)", "count": 0, "analyzed_only_count": 0},
        {"label": "31–60 min (Tight)", "count": 0, "analyzed_only_count": 0},
        {"label": "61–120 min (Moderate)", "count": 0, "analyzed_only_count": 0},
        {"label": "> 120 min (Safe)", "count": 0, "analyzed_only_count": 0},
        {"label": "No deadline", "count": 0, "analyzed_only_count": 0},
    ]
    for s in analyzed:
        b = s["buffer_minutes"]
        if b is None:
            buffer_buckets[5]["count"] += 1
            buffer_buckets[5]["analyzed_only_count"] += 1
        elif b < 0:
            buffer_buckets[0]["count"] += 1
            buffer_buckets[0]["analyzed_only_count"] += 1
        elif b <= 30:
            buffer_buckets[1]["count"] += 1
            buffer_buckets[1]["analyzed_only_count"] += 1
        elif b <= 60:
            buffer_buckets[2]["count"] += 1
            buffer_buckets[2]["analyzed_only_count"] += 1
        elif b <= 120:
            buffer_buckets[3]["count"] += 1
            buffer_buckets[3]["analyzed_only_count"] += 1
        else:
            buffer_buckets[4]["count"] += 1
            buffer_buckets[4]["analyzed_only_count"] += 1
    buffer_bins = [{**bucket, "unanalyzed_count": unanalyzed_count} for bucket in buffer_buckets]

    weather_impact = [
        {
            "condition": cond,
            "count": info["count"],
            "avg_risk_score": round(sum(info["risks"]) / len(info["risks"]), 1) if info["risks"] else None,
            "avg_traffic_delay_min": round(sum(info["delays"]) / len(info["delays"]), 1) if info["delays"] else None,
            "avg_distance_km": round(sum(info["distances"]) / len(info["distances"]), 1) if info["distances"] else None,
        }
        for cond, info in weather_groups.items()
    ]
    weather_impact.sort(key=lambda w: (-_WEATHER_RANK.get(w["condition"], 0), -w["count"]))

    corridor_leaderboard = []
    for (orig, dest), info in corridor_groups.items():
        avg_risk = round(sum(info["risks"]) / len(info["risks"]), 1) if info["risks"] else 0.0
        worst_level = "High" if avg_risk >= 65 else "Medium" if avg_risk >= 35 else "Low"
        # Use true worst individual shipment level on lane if higher
        if any(s["risk_level"] == "High" for s in analyzed if (s["origin"], s["destination"]) == (orig, dest)):
            worst_level = "High"
        elif any(s["risk_level"] == "Medium" for s in analyzed if (s["origin"], s["destination"]) == (orig, dest)):
            worst_level = "Medium"
        dominant_wx = max(set(info["weathers"]), key=lambda c: (info["weathers"].count(c), _WEATHER_RANK.get(c, 0))) if info["weathers"] else "Unavailable"
        corridor_leaderboard.append(
            {
                "origin": orig,
                "destination": dest,
                "shipment_count": info["count"],
                "avg_distance_km": round(sum(info["distances"]) / len(info["distances"]), 1),
                "avg_duration_min": round(sum(info["durations"]) / len(info["durations"]), 1),
                "avg_static_duration_min": round(sum(info["statics"]) / len(info["statics"]), 1) if info["statics"] else None,
                "avg_traffic_delay_min": round(sum(info["delays"]) / len(info["delays"]), 1) if info["delays"] else 0.0,
                "avg_traffic_delay_pct": round(sum(info["delay_pcts"]) / len(info["delay_pcts"]), 1) if info["delay_pcts"] else None,
                "avg_risk_score": avg_risk,
                "worst_risk_level": worst_level,
                "worst_buffer_min": round(min(info["buffers"]), 1) if info["buffers"] else None,
                "dominant_weather": dominant_wx,
            }
        )
    corridor_leaderboard.sort(key=lambda c: (-c["avg_risk_score"], -c["avg_traffic_delay_min"], c["origin"]))
    corridor_leaderboard = corridor_leaderboard[:10]

    insights: list[dict[str, str]] = []
    if total > 0:
        non_baseline = [d for d in risk_driver_breakdown if not d["is_baseline"] and d["avg_points"] > 0]
        if non_baseline:
            top = non_baseline[0]
            insights.append(
                {
                    "tone": "info",
                    "text": f"Largest risk driver is {top['factor']} (+{top['avg_points']:.1f} avg pts across {top['shipments_impacted']} shipment(s)).",
                }
            )
        if negative_buffer_count > 0:
            insights.append(
                {
                    "tone": "warning",
                    "text": f"{negative_buffer_count} analyzed shipment(s) have a negative SLA buffer (estimated arrival past deadline).",
                }
            )
        exp_row = next((r for r in priority_risk_matrix if r["priority"] == "Express"), None)
        std_row = next((r for r in priority_risk_matrix if r["priority"] == "Standard"), None)
        if exp_row and std_row and exp_row["avg_risk_score"] is not None and std_row["avg_risk_score"] is not None:
            gap = round(exp_row["avg_risk_score"] - std_row["avg_risk_score"], 1)
            if abs(gap) >= 1.0:
                insights.append(
                    {
                        "tone": "warning" if gap >= 8 else "info",
                        "text": f"Express shipments average {abs(gap):.1f} risk pts {'higher' if gap > 0 else 'lower'} than Standard ({exp_row['avg_risk_score']} vs {std_row['avg_risk_score']}).",
                    }
                )
        if missing_deadline_count > 0:
            insights.append(
                {
                    "tone": "warning",
                    "text": f"{missing_deadline_count} active shipment(s) lack a planned delivery deadline; SLA buffers cannot be verified.",
                }
            )
        elif analyzed_count > 0 and at_risk_active_count == 0 and negative_buffer_count == 0:
            insights.append(
                {
                    "tone": "positive",
                    "text": "All analyzed active shipments are currently Low risk with non-negative SLA buffers.",
                }
            )
        insights = insights[:4]

    return {
        "total_shipments": total,
        "analyzed_shipments": len(analyzed),
        "avg_distance_km": avg_distance_km,
        "avg_duration_minutes": avg_duration_min,
        "contains_demo_data": any(s["is_demo"] for s in shipments),
        "by_status": [{"name": k, "count": v} for k, v in status_counts.items()],
        "by_priority": [
            {"name": p, "count": priority_counts.get(p, 0)}
            for p in ["Low", "Standard", "High", "Express"]
            if priority_counts.get(p, 0) > 0
        ],
        "by_risk": [
            {"name": k, "count": v}
            for k, v in risk_counts.items()
            if v > 0
        ],
        "distance_distribution": [
            {"range": b["label"], "count": b["count"]} for b in distance_bins
        ],
        "duration_by_mode": [
            {"mode": mode, "avg_minutes": round(sum(vals) / len(vals), 1), "count": len(vals)}
            for mode, vals in mode_durations.items()
        ],
        "volume_by_month": [
            {"month": k, "count": v} for k, v in sorted(monthly_volume.items())
        ],
        "delivery_performance": delivery_performance,
        "summary_kpis": summary_kpis,
        "risk_driver_breakdown": risk_driver_breakdown,
        "priority_risk_matrix": priority_risk_matrix,
        "buffer_bins": buffer_bins,
        "weather_impact": weather_impact,
        "corridor_scatter_points": scatter_points,
        "corridor_leaderboard": corridor_leaderboard,
        "insights": insights,
    }


# ---------------------------------------------------------------------------
# Business Model & Unit Economics
# ---------------------------------------------------------------------------

def _compute_unit_economics(cfg: BusinessModelSettings) -> dict[str, Any]:
    total_shipments = cfg.monthly_shipments_per_customer * cfg.active_customers

    skus = [
        {
            "sku": "Routes API — Essentials",
            "category": "Google Maps Platform",
            "requests": round(total_shipments * cfg.routes_essentials_calls_per_shipment),
            "free_cap": cfg.routes_essentials_free_cap,
            "price_per_1k": cfg.routes_essentials_price_per_1k,
        },
        {
            "sku": "Routes API — Pro (Traffic-Aware)",
            "category": "Google Maps Platform",
            "requests": round(total_shipments * cfg.routes_pro_calls_per_shipment),
            "free_cap": cfg.routes_pro_free_cap,
            "price_per_1k": cfg.routes_pro_price_per_1k,
        },
        {
            "sku": "Maps JavaScript API — Dynamic Maps",
            "category": "Google Maps Platform",
            "requests": round(total_shipments * cfg.dynamic_map_loads_per_shipment),
            "free_cap": cfg.dynamic_maps_free_cap,
            "price_per_1k": cfg.dynamic_maps_price_per_1k,
        },
        {
            "sku": "Places Autocomplete Sessions",
            "category": "Google Maps Platform",
            "requests": round(total_shipments * cfg.places_autocomplete_sessions_per_shipment),
            "free_cap": cfg.places_autocomplete_free_cap,
            "price_per_1k": cfg.places_autocomplete_price_per_1k,
        },
        {
            "sku": "Open-Meteo Forecast Requests",
            "category": "Weather API",
            "requests": round(total_shipments * cfg.weather_calls_per_shipment),
            "free_cap": cfg.weather_free_cap,
            "price_per_1k": cfg.weather_price_per_1k,
        },
    ]

    total_requests = 0
    total_api_cost = 0.0
    sku_breakdown = []
    for item in skus:
        billable = max(0, item["requests"] - item["free_cap"])
        cost = round((billable / 1000.0) * item["price_per_1k"], 2)
        total_requests += item["requests"]
        total_api_cost += cost
        sku_breakdown.append({**item, "billable_requests": billable, "estimated_cost": cost})

    total_api_cost = round(total_api_cost, 2)
    monthly_revenue = round(cfg.active_customers * cfg.subscription_price_per_customer, 2)
    other_var_total = round(cfg.active_customers * cfg.other_variable_cost_per_customer, 2)
    total_variable_cost = round(total_api_cost + other_var_total, 2)
    monthly_total_cost = round(cfg.monthly_operating_expenses + total_variable_cost, 2)
    net_profit = round(monthly_revenue - monthly_total_cost, 2)

    api_cost_per_customer = round(total_api_cost / cfg.active_customers, 2) if cfg.active_customers else 0.0
    variable_cost_per_customer = round(api_cost_per_customer + cfg.other_variable_cost_per_customer, 2)
    contribution_per_customer = round(cfg.subscription_price_per_customer - variable_cost_per_customer, 2)
    contribution_margin_pct = (
        round((contribution_per_customer / cfg.subscription_price_per_customer) * 100.0, 1)
        if cfg.subscription_price_per_customer > 0
        else 0.0
    )

    # Marginal (no-free-cap) variable cost per customer for sustainable break-even estimate
    marginal_api_per_cust = (
        cfg.monthly_shipments_per_customer
        * (
            cfg.routes_essentials_calls_per_shipment * cfg.routes_essentials_price_per_1k
            + cfg.routes_pro_calls_per_shipment * cfg.routes_pro_price_per_1k
            + cfg.dynamic_map_loads_per_shipment * cfg.dynamic_maps_price_per_1k
            + cfg.places_autocomplete_sessions_per_shipment * cfg.places_autocomplete_price_per_1k
            + cfg.weather_calls_per_shipment * cfg.weather_price_per_1k
        )
        / 1000.0
    )
    marginal_contrib = cfg.subscription_price_per_customer - (marginal_api_per_cust + cfg.other_variable_cost_per_customer)
    if marginal_contrib > 0:
        import math

        breakeven_customers = math.ceil(cfg.monthly_operating_expenses / marginal_contrib)
    else:
        breakeven_customers = None

    # Build break-even projection series (0 to max(30, breakeven * 1.5, active * 1.5))
    max_cust = max(25, int(cfg.active_customers * 1.6), int((breakeven_customers or 20) * 1.5))
    max_cust = min(max_cust, 500)
    step = max(1, max_cust // 10)
    curve = []
    for c in range(0, max_cust + 1, step):
        ship = c * cfg.monthly_shipments_per_customer
        c_api = 0.0
        for item in skus:
            reqs = ship * (item["requests"] / total_shipments if total_shipments else 0)
            c_api += (max(0.0, reqs - item["free_cap"]) / 1000.0) * item["price_per_1k"]
        c_rev = c * cfg.subscription_price_per_customer
        c_cost = cfg.monthly_operating_expenses + c_api + c * cfg.other_variable_cost_per_customer
        curve.append(
            {
                "customers": c,
                "revenue": round(c_rev, 0),
                "total_cost": round(c_cost, 0),
                "api_cost": round(c_api, 0),
            }
        )

    return {
        "total_monthly_shipments": total_shipments,
        "total_api_requests": total_requests,
        "estimated_api_cost": total_api_cost,
        "api_cost_per_customer": api_cost_per_customer,
        "monthly_revenue": monthly_revenue,
        "monthly_operating_expenses": cfg.monthly_operating_expenses,
        "total_variable_cost": total_variable_cost,
        "monthly_total_cost": monthly_total_cost,
        "net_operating_result": net_profit,
        "contribution_per_customer": contribution_per_customer,
        "contribution_margin_pct": contribution_margin_pct,
        "breakeven_customers": breakeven_customers,
        "sku_breakdown": sku_breakdown,
        "projection_curve": curve,
    }


@app.get("/api/economics/settings")
def get_economics_settings():
    with db_session() as conn:
        row = conn.execute("SELECT settings_json FROM business_model_settings WHERE id = 1").fetchone()
    if row:
        cfg = BusinessModelSettings(**safe_json_loads(row["settings_json"], {}))
    else:
        cfg = BusinessModelSettings()
    return {"settings": cfg.model_dump(), "calculation": _compute_unit_economics(cfg)}


@app.put("/api/economics/settings")
def save_economics_settings(payload: BusinessModelSettings):
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO business_model_settings (id, settings_json, updated_at)
            VALUES (1, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                settings_json = excluded.settings_json,
                updated_at = excluded.updated_at
            """,
            (json.dumps(payload.model_dump()), utc_now_iso()),
        )
    return {"settings": payload.model_dump(), "calculation": _compute_unit_economics(payload)}


@app.post("/api/economics/calculate")
def calculate_economics(payload: BusinessModelSettings):
    return {"settings": payload.model_dump(), "calculation": _compute_unit_economics(payload)}


# ---------------------------------------------------------------------------
# Methodology & Integration Risks Documentation
# ---------------------------------------------------------------------------

INTEGRATION_RISKS = [
    {
        "risk": "API Downtime",
        "severity": "High",
        "impact": "New route calculations or weather lookups fail during provider outages.",
        "mitigation": "Apply request timeouts, persist last-known analyses in SQLite, display explicit unavailable states without fabricating data, and avoid silent provider swaps.",
    },
    {
        "risk": "Quotas & Rate Limits",
        "severity": "Medium",
        "impact": "HTTP 429 errors or throttled autocomplete under bulk CSV imports or high user traffic.",
        "mitigation": "Never trigger route calls on page refresh. Cache identical requests with configurable TTL and calculate routes only on explicit user action.",
    },
    {
        "risk": "Pricing Changes",
        "severity": "High",
        "impact": "Tier adjustments or SKU changes can erode SaaS gross margins rapidly at scale.",
        "mitigation": "Use minimal field masks, select Essentials vs Pro SKUs intentionally, review pricing inputs quarterly, and enforce budget alerts in Google Cloud Console.",
    },
    {
        "risk": "Vendor Dependency",
        "severity": "Medium",
        "impact": "Tight coupling to Google Routes response structures and terms of service.",
        "mitigation": "Isolate external integrations inside backend service modules (`google_maps.py`, `weather.py`) with normalized internal schemas.",
    },
    {
        "risk": "Location Accuracy",
        "severity": "Medium",
        "impact": "Ambiguous city/street names can resolve to unintended road points.",
        "mitigation": "Use Google Places Autocomplete to capture exact `place_id` values and display resolved origin/destination coordinates on the interactive map.",
    },
    {
        "risk": "Weather Data Limitations",
        "severity": "Low",
        "impact": "Current point weather at origin, midpoint, and destination may not reflect micro-weather across an entire highway corridor.",
        "mitigation": "Sample multiple corridor points from the route polyline and present weather as a planning indicator rather than a hazard guarantee.",
    },
    {
        "risk": "Data Privacy",
        "severity": "Medium",
        "impact": "Sending unnecessary personal customer details to third-party APIs creates compliance exposure.",
        "mitigation": "Store only internal shipment references and location strings; exclude personal names, phone numbers, and payment data from API payloads.",
    },
    {
        "risk": "API Key Security",
        "severity": "High",
        "impact": "Exposed or unrestricted keys can lead to unauthorized billing charges.",
        "mitigation": "Separate server and browser keys. Restrict browser keys by HTTP referrer and API; keep server keys backend-only in `.env` (excluded via `.gitignore`).",
    },
]


@app.get("/api/methodology")
def get_methodology():
    return {
        "risk_rules": RISK_RULES_DOCUMENTATION,
        "risk_bands": [
            {"level": "Low", "range": "0 – 34", "action": "Standard milestone monitoring."},
            {"level": "Medium", "range": "35 – 64", "action": "Monitor checkpoints and review departure buffer."},
            {"level": "High", "range": "65 – 100", "action": "Escalate, notify customer if delayed, consider alternate dispatch."},
        ],
        "integration_risks": INTEGRATION_RISKS,
        "official_docs": {
            "google_maps_pricing": "https://mapsplatform.google.com/pricing/",
            "google_routes_api": "https://developers.google.com/maps/documentation/routes/compute_route_directions",
            "google_api_security": "https://developers.google.com/maps/api-security-best-practices",
            "open_meteo_docs": "https://open-meteo.com/en/docs",
        },
    }

from pathlib import Path
from fastapi import HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

DIST_DIR = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if DIST_DIR.is_dir():
    assets_dir = DIST_DIR / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        candidate = (DIST_DIR / full_path).resolve()
        if candidate.is_file() and candidate.is_relative_to(DIST_DIR.resolve()):
            return FileResponse(candidate)
        return FileResponse(DIST_DIR / "index.html")
