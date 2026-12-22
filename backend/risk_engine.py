from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Optional

DEFAULT_SAFETY_MARGIN_MINUTES = 30

MODE_LABELS: dict[str, str] = {
    "DRIVE": "Drive",
    "TWO_WHEELER": "Two-Wheeler",
    "BICYCLE": "Bicycle",
    "WALK": "Walk",
}

EXPOSED_MODE_WEATHER_SURCHARGE: dict[str, float] = {
    "TWO_WHEELER": 4.0,
    "BICYCLE": 6.0,
    "WALK": 5.0,
}

MODE_MAX_RECOMMENDED_KM: dict[str, float] = {
    "WALK": 10.0,
    "BICYCLE": 30.0,
    "TWO_WHEELER": 250.0,
}

ADVERSE_WEATHER_CONDITIONS: set[str] = {
    "Fog",
    "Rain",
    "Heavy Rain",
    "Snow",
    "Thunderstorm",
}


def compute_leave_by_utc(
    planned_delivery_iso: Optional[str],
    duration_seconds: float,
    safety_margin_minutes: int = DEFAULT_SAFETY_MARGIN_MINUTES,
) -> Optional[str]:
    """Compute recommended UTC departure time (deadline - duration - safety margin)."""
    if not planned_delivery_iso:
        return None
    try:
        dt = datetime.fromisoformat(planned_delivery_iso.strip().replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        leave_dt = dt.astimezone(timezone.utc) - timedelta(
            seconds=max(0.0, float(duration_seconds)),
            minutes=max(0, int(safety_margin_minutes)),
        )
        return leave_dt.replace(microsecond=0).strftime("%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        return None


def _has_adverse_weather(weather: dict[str, Any]) -> bool:
    if not weather.get("available"):
        return False
    if str(weather.get("condition", "")) in ADVERSE_WEATHER_CONDITIONS:
        return True
    if float(weather.get("max_precipitation_mm") or 0.0) >= 1.0:
        return True
    if float(weather.get("max_wind_kmh") or 0.0) >= 25.0:
        return True
    return False


RISK_RULES_DOCUMENTATION = [
    {
        "factor": "Base Baseline",
        "input": "All analyzed shipments",
        "rule": "Fixed baseline operational risk floor",
        "points": "+5",
    },
    {
        "factor": "Delivery Buffer",
        "input": "Planned deadline − Estimated arrival",
        "rule": "Overdue (<0 min): +35 · Tight (0–30 min): +25 · Narrow (31–60 min): +15 · Moderate (61–120 min): +7 · Comfortable (>120 min): 0 · Unspecified deadline: +6",
        "points": "0 to +35",
    },
    {
        "factor": "Travel Duration",
        "input": "Estimated travel duration (hours)",
        "rule": ">12 h: +14 · 8–12 h: +10 · 4–8 h: +6 · <4 h: +2",
        "points": "+2 to +14",
    },
    {
        "factor": "Route Distance",
        "input": "Road distance (km)",
        "rule": "min(round(distance_km / 50, 1), 12)",
        "points": "0 to +12",
    },
    {
        "factor": "Corridor Weather",
        "input": "Worst condition across origin, midpoint & destination",
        "rule": "Thunderstorm / Severe: +22 · Heavy Rain / Snow: +16 · Light/Moderate Rain / Fog: +10 · Cloudy: +3 · Clear: 0 · Unavailable: +4 (uncertainty)",
        "points": "0 to +22",
    },
    {
        "factor": "Wind & Precipitation",
        "input": "Peak wind speed (km/h) & precipitation (mm)",
        "rule": "Wind ≥45 km/h: +6 (≥30 km/h: +3) · Precipitation ≥5 mm: +6 (≥1 mm: +3)",
        "points": "0 to +12",
    },
    {
        "factor": "Delivery Priority",
        "input": "Shipment priority SLA sensitivity",
        "rule": "Express: +8 (tight SLA tolerance) · High: +4 · Standard: 0 · Low: -3",
        "points": "-3 to +8",
    },
    {
        "factor": "Traffic Delay Signal",
        "input": "Traffic-aware duration − static duration",
        "rule": "Delay ≥30 min or (≥10 min and ≥25%): +8 · Delay ≥15 min or (≥5 min and ≥10%): +4",
        "points": "0 to +8",
    },
    {
        "factor": "Mode Weather Exposure",
        "input": "Exposed travel mode under adverse weather (Fog/Rain/Snow/Thunderstorm, precip ≥1 mm, or wind ≥25 km/h)",
        "rule": "Two-Wheeler +4 / Bicycle +6 / Walk +5 (0 under dry Clear/Cloudy or Drive)",
        "points": "0 to +6",
    },
]

WEATHER_SEVERITY_RANK = {
    "Clear": 0,
    "Cloudy": 1,
    "Fog": 2,
    "Rain": 3,
    "Heavy Rain": 4,
    "Snow": 4,
    "Thunderstorm": 5,
    "Unavailable": 1,
}


def classify_risk(score: int) -> str:
    if score >= 65:
        return "High"
    if score >= 35:
        return "Medium"
    return "Low"


def _worst_weather_summary(weather_points: list[Optional[dict[str, Any]]]) -> dict[str, Any]:
    available = [wp for wp in weather_points if wp and wp.get("available")]
    if not available:
        return {
            "available": False,
            "condition": "Unavailable",
            "location_label": "Route corridor",
            "max_wind_kmh": None,
            "max_precipitation_mm": None,
        }

    worst = max(
        available,
        key=lambda wp: (
            WEATHER_SEVERITY_RANK.get(str(wp.get("condition", "Cloudy")), 1),
            float(wp.get("precipitation_mm") or 0.0),
            float(wp.get("wind_speed_kmh") or 0.0),
        ),
    )
    max_wind = max(float(wp.get("wind_speed_kmh") or 0.0) for wp in available)
    max_precip = max(float(wp.get("precipitation_mm") or 0.0) for wp in available)
    return {
        "available": True,
        "condition": str(worst.get("condition", "Cloudy")),
        "location_label": str(worst.get("label", "Route point")),
        "max_wind_kmh": max_wind,
        "max_precipitation_mm": max_precip,
    }


def evaluate_delivery_risk(
    *,
    distance_km: float,
    duration_minutes: float,
    buffer_minutes: Optional[float],
    priority: str,
    weather_points: list[Optional[dict[str, Any]]],
    static_duration_minutes: Optional[float] = None,
    travel_mode: str = "DRIVE",
) -> dict[str, Any]:
    """
    Transparent, rule-based delivery risk engine (0–100).
    Reused consistently across Route Analysis, Shipments, Operations, and Analytics.
    """
    factors: list[dict[str, Any]] = []
    total = 0.0

    def add_factor(name: str, points: float, detail: str) -> None:
        nonlocal total
        pts = round(points, 1)
        total += pts
        factors.append({"name": name, "points": pts, "detail": detail})

    # 1. Baseline
    add_factor("Base baseline", 5.0, "Standard operational risk floor applied to all shipments.")

    # 2. Delivery buffer against planned deadline
    if buffer_minutes is None:
        add_factor(
            "Delivery buffer",
            6.0,
            "No planned delivery deadline supplied; buffer cannot be verified.",
        )
    elif buffer_minutes < 0:
        overdue = abs(round(buffer_minutes))
        add_factor(
            "Delivery buffer",
            35.0,
            f"Estimated arrival is {overdue} min past the planned delivery deadline.",
        )
    elif buffer_minutes <= 30:
        add_factor(
            "Delivery buffer",
            25.0,
            f"Only {round(buffer_minutes)} min buffer remaining before deadline.",
        )
    elif buffer_minutes <= 60:
        add_factor(
            "Delivery buffer",
            15.0,
            f"Narrow buffer of {round(buffer_minutes)} min before deadline.",
        )
    elif buffer_minutes <= 120:
        add_factor(
            "Delivery buffer",
            7.0,
            f"Moderate buffer of {round(buffer_minutes)} min before deadline.",
        )
    else:
        add_factor(
            "Delivery buffer",
            0.0,
            f"Comfortable buffer of {round(buffer_minutes)} min before deadline.",
        )

    # 3. Travel duration exposure
    duration_hr = duration_minutes / 60.0
    if duration_hr > 12:
        add_factor("Travel duration", 14.0, f"Extended transit duration ({duration_hr:.1f} h).")
    elif duration_hr > 8:
        add_factor("Travel duration", 10.0, f"Long transit duration ({duration_hr:.1f} h).")
    elif duration_hr > 4:
        add_factor("Travel duration", 6.0, f"Medium transit duration ({duration_hr:.1f} h).")
    else:
        add_factor("Travel duration", 2.0, f"Short transit duration ({duration_hr:.1f} h).")

    # 4. Road distance exposure
    dist_pts = min(round(max(0.0, distance_km) / 50.0, 1), 12.0)
    add_factor("Route distance", dist_pts, f"Computed road distance is {distance_km:.1f} km.")

    # 5. Weather severity along corridor
    weather = _worst_weather_summary(weather_points)
    cond = weather["condition"]
    if not weather["available"]:
        add_factor(
            "Corridor weather",
            4.0,
            "Weather data unavailable from Open-Meteo; uncertainty allowance applied.",
        )
    elif cond == "Thunderstorm":
        add_factor(
            "Corridor weather",
            22.0,
            f"Thunderstorm conditions reported near {weather['location_label']}.",
        )
    elif cond in ("Heavy Rain", "Snow"):
        add_factor(
            "Corridor weather",
            16.0,
            f"{cond} reported near {weather['location_label']}.",
        )
    elif cond in ("Rain", "Fog"):
        add_factor(
            "Corridor weather",
            10.0,
            f"{cond} reported near {weather['location_label']}.",
        )
    elif cond == "Cloudy":
        add_factor(
            "Corridor weather",
            3.0,
            f"Overcast or partly cloudy conditions near {weather['location_label']}.",
        )
    else:
        add_factor(
            "Corridor weather",
            0.0,
            "Clear conditions reported across sampled route points.",
        )

    # 6. Wind & precipitation intensity
    if weather["available"]:
        wind = weather["max_wind_kmh"] or 0.0
        precip = weather["max_precipitation_mm"] or 0.0
        wx_extra = 0.0
        parts = []
        if wind >= 45:
            wx_extra += 6.0
            parts.append(f"strong wind ({wind:.1f} km/h)")
        elif wind >= 30:
            wx_extra += 3.0
            parts.append(f"elevated wind ({wind:.1f} km/h)")
        if precip >= 5:
            wx_extra += 6.0
            parts.append(f"heavy precipitation ({precip:.1f} mm)")
        elif precip >= 1:
            wx_extra += 3.0
            parts.append(f"active precipitation ({precip:.1f} mm)")
        if wx_extra > 0:
            add_factor(
                "Wind & precipitation",
                wx_extra,
                "Peak corridor reading includes " + " and ".join(parts) + ".",
            )

    # 7. Priority SLA sensitivity
    priority_map = {
        "Express": (8.0, "Express SLA has minimal tolerance for late arrival."),
        "High": (4.0, "High-priority shipment warrants closer exception monitoring."),
        "Standard": (0.0, "Standard SLA sensitivity."),
        "Low": (-3.0, "Low-priority shipment has greater scheduling flexibility."),
    }
    p_pts, p_detail = priority_map.get(priority, (0.0, "Standard SLA sensitivity."))
    add_factor("Delivery priority", p_pts, p_detail)

    # 8. Traffic congestion signal (only when static duration is returned)
    if static_duration_minutes and static_duration_minutes > 0:
        delta = duration_minutes - static_duration_minutes
        pct = (delta / static_duration_minutes) * 100.0
        if delta >= 30 or (delta >= 10 and pct >= 25):
            add_factor(
                "Traffic delay",
                8.0,
                f"Live traffic adds ~{round(delta)} min (+{pct:.0f}%) vs free-flow duration.",
            )
        elif delta >= 15 or (delta >= 5 and pct >= 10):
            add_factor(
                "Traffic delay",
                4.0,
                f"Moderate traffic adds ~{round(delta)} min (+{pct:.0f}%) vs free-flow duration.",
            )

    # 9. Exposed-mode weather surcharge (never penalizes dry Clear/Cloudy or DRIVE)
    norm_mode = (travel_mode or "DRIVE").upper()
    surcharge = EXPOSED_MODE_WEATHER_SURCHARGE.get(norm_mode, 0.0)
    if surcharge > 0 and _has_adverse_weather(weather):
        mode_label = MODE_LABELS.get(norm_mode, norm_mode.replace("_", " ").title())
        add_factor(
            "Mode weather exposure",
            surcharge,
            f"{mode_label} has higher exposure to adverse corridor weather ({weather['condition']}).",
        )

    score = int(max(0, min(100, round(total))))
    level = classify_risk(score)

    recommendations = _build_recommendations(
        level=level,
        buffer_minutes=buffer_minutes,
        priority=priority,
        weather=weather,
        travel_mode=norm_mode,
        distance_km=distance_km,
    )

    return {
        "risk_score": score,
        "risk_level": level,
        "factors": factors,
        "recommendations": recommendations,
        "rules_version": "1.0",
    }


def _build_recommendations(
    *,
    level: str,
    buffer_minutes: Optional[float],
    priority: str,
    weather: dict[str, Any],
    travel_mode: str = "DRIVE",
    distance_km: float = 0.0,
) -> list[str]:
    recs: list[str] = []

    if buffer_minutes is None:
        recs.append("Add a planned delivery deadline to verify the SLA buffer accurately.")
    elif buffer_minutes < 0:
        recs.append("Notify the customer of a potential delay and propose a revised delivery window.")
        recs.append("Review the delivery deadline or move dispatch earlier to recover the deficit.")
    elif buffer_minutes <= 30:
        recs.append("Consider an alternative departure time to widen the delivery buffer.")

    if buffer_minutes is not None and buffer_minutes < DEFAULT_SAFETY_MARGIN_MINUTES:
        shift_min = int(round(DEFAULT_SAFETY_MARGIN_MINUTES - buffer_minutes))
        recs.append(
            f"Shift dispatch {shift_min} min earlier to restore a {DEFAULT_SAFETY_MARGIN_MINUTES}-min safety buffer."
        )

    norm_mode = (travel_mode or "DRIVE").upper()
    max_recommended_km = MODE_MAX_RECOMMENDED_KM.get(norm_mode)
    if max_recommended_km is not None and distance_km > max_recommended_km:
        mode_label = MODE_LABELS.get(norm_mode, norm_mode.replace("_", " ").title())
        recs.append(
            f"{mode_label} is typically suited for routes up to ~{int(max_recommended_km)} km; "
            f"review whether a higher-capacity mode is appropriate for {distance_km:.1f} km."
        )

    if priority in ("Express", "High") and level == "High":
        recs.append(f"Escalate this {priority.lower()}-priority shipment to the operations lead immediately.")

    if weather["available"] and weather["condition"] in ("Thunderstorm", "Heavy Rain", "Snow"):
        recs.append(
            f"Confirm carrier readiness for {weather['condition'].lower()} conditions near {weather['location_label']}."
        )
    elif weather["available"] and weather["condition"] in ("Rain", "Fog"):
        recs.append("Allow extra handling and braking margin due to reduced road visibility or wet surfaces.")

    if level == "High":
        recs.append("Actively monitor dispatch milestones until arrival is confirmed.")
    elif level == "Medium":
        recs.append("Monitor the shipment ahead of key transit checkpoints and keep a backup slot ready.")
    else:
        recs.append("Proceed as scheduled with standard milestone monitoring.")

    # Deduplicate while preserving order
    seen = set()
    unique = []
    for r in recs:
        if r not in seen:
            seen.add(r)
            unique.append(r)
    return unique
