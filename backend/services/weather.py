from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from typing import Any, Optional

import requests

from backend.config import get_settings

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"

WMO_CODE_LABELS: dict[int, tuple[str, str]] = {
    0: ("Clear", "Clear sky"),
    1: ("Cloudy", "Mainly clear"),
    2: ("Cloudy", "Partly cloudy"),
    3: ("Cloudy", "Overcast"),
    45: ("Fog", "Fog"),
    48: ("Fog", "Depositing rime fog"),
    51: ("Rain", "Light drizzle"),
    53: ("Rain", "Moderate drizzle"),
    55: ("Rain", "Dense drizzle"),
    56: ("Rain", "Light freezing drizzle"),
    57: ("Heavy Rain", "Dense freezing drizzle"),
    61: ("Rain", "Slight rain"),
    63: ("Rain", "Moderate rain"),
    65: ("Heavy Rain", "Heavy rain"),
    66: ("Rain", "Light freezing rain"),
    67: ("Heavy Rain", "Heavy freezing rain"),
    71: ("Snow", "Slight snowfall"),
    73: ("Snow", "Moderate snowfall"),
    75: ("Snow", "Heavy snowfall"),
    77: ("Snow", "Snow grains"),
    80: ("Rain", "Slight rain showers"),
    81: ("Rain", "Moderate rain showers"),
    82: ("Heavy Rain", "Violent rain showers"),
    85: ("Snow", "Slight snow showers"),
    86: ("Snow", "Heavy snow showers"),
    95: ("Thunderstorm", "Thunderstorm"),
    96: ("Thunderstorm", "Thunderstorm with slight hail"),
    99: ("Thunderstorm", "Thunderstorm with heavy hail"),
}


def map_wmo_code(code: Optional[int]) -> tuple[str, str]:
    if code is None:
        return ("Unavailable", "Unknown")
    return WMO_CODE_LABELS.get(int(code), ("Cloudy", f"WMO code {code}"))


def fetch_point_weather(lat: float, lng: float, label: str) -> dict[str, Any]:
    """Fetch current weather for a coordinate pair from Open-Meteo. Never fabricates values."""
    settings = get_settings()
    try:
        resp = requests.get(
            OPEN_METEO_URL,
            params={
                "latitude": round(lat, 5),
                "longitude": round(lng, 5),
                "current": "temperature_2m,precipitation,rain,showers,weather_code,wind_speed_10m,wind_direction_10m",
                "timezone": "auto",
            },
            timeout=settings.api_timeout_seconds,
        )
        resp.raise_for_status()
        payload = resp.json()
        current = payload.get("current")
        if not current:
            return {
                "available": False,
                "label": label,
                "lat": round(lat, 5),
                "lng": round(lng, 5),
                "condition": "Unavailable",
                "description": "No current weather payload returned by Open-Meteo",
                "error": "Empty weather response",
            }
        wmo = current.get("weather_code")
        condition, description = map_wmo_code(wmo)
        return {
            "available": True,
            "label": label,
            "lat": round(lat, 5),
            "lng": round(lng, 5),
            "temperature_c": current.get("temperature_2m"),
            "precipitation_mm": current.get("precipitation"),
            "rain_mm": current.get("rain"),
            "showers_mm": current.get("showers"),
            "weather_code": wmo,
            "condition": condition,
            "description": description,
            "wind_speed_kmh": current.get("wind_speed_10m"),
            "wind_direction_deg": current.get("wind_direction_10m"),
            "observed_at": current.get("time"),
            "source": "open-meteo",
        }
    except requests.RequestException as exc:
        return {
            "available": False,
            "label": label,
            "lat": round(lat, 5),
            "lng": round(lng, 5),
            "condition": "Unavailable",
            "description": "Open-Meteo weather service could not be reached",
            "error": str(exc),
        }


def fetch_corridor_weather(
    origin: tuple[float, float],
    midpoint: tuple[float, float],
    destination: tuple[float, float],
) -> dict[str, Any]:
    with ThreadPoolExecutor(max_workers=3) as executor:
        origin_future = executor.submit(fetch_point_weather, origin[0], origin[1], "Origin")
        midpoint_future = executor.submit(fetch_point_weather, midpoint[0], midpoint[1], "Midpoint")
        dest_future = executor.submit(fetch_point_weather, destination[0], destination[1], "Destination")
        origin_wx = origin_future.result()
        midpoint_wx = midpoint_future.result()
        dest_wx = dest_future.result()

    available_count = sum(1 for item in (origin_wx, midpoint_wx, dest_wx) if item.get("available"))
    if available_count == 3:
        status = "available"
    elif available_count > 0:
        status = "partial"
    else:
        status = "unavailable"

    return {
        "origin": origin_wx,
        "midpoint": midpoint_wx,
        "destination": dest_wx,
        "status": status,
    }


def probe_open_meteo() -> dict[str, Any]:
    """Quick connectivity check used by Setup & System Status page."""
    try:
        resp = requests.get(
            OPEN_METEO_URL,
            params={"latitude": 28.6139, "longitude": 77.209, "current": "temperature_2m"},
            timeout=6,
        )
        ok = resp.status_code == 200
        return {
            "reachable": ok,
            "status_code": resp.status_code,
            "endpoint": OPEN_METEO_URL,
        }
    except requests.RequestException as exc:
        return {
            "reachable": False,
            "status_code": None,
            "endpoint": OPEN_METEO_URL,
            "error": str(exc),
        }
