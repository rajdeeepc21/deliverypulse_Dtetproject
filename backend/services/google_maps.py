from __future__ import annotations

import hashlib
import json
import time
from typing import Any, Optional
from urllib.parse import quote_plus

import requests

from backend.config import get_settings

ROUTES_API_URL = "https://routes.googleapis.com/directions/v2:computeRoutes"
FIELD_MASK = ",".join(
    [
        "routes.distanceMeters",
        "routes.duration",
        "routes.staticDuration",
        "routes.description",
        "routes.warnings",
        "routes.polyline.encodedPolyline",
        "routes.legs.startLocation",
        "routes.legs.endLocation",
    ]
)


class GoogleMapsError(Exception):
    """Structured error raised when Google Routes API cannot fulfill a request."""

    def __init__(self, code: str, message: str, status_code: int = 502, details: str = ""):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details


def parse_duration_seconds(value: Optional[str]) -> Optional[int]:
    if not value:
        return None
    cleaned = str(value).strip()
    if cleaned.endswith("s"):
        cleaned = cleaned[:-1]
    try:
        return int(round(float(cleaned)))
    except ValueError:
        return None


def decode_polyline(encoded: str) -> list[tuple[float, float]]:
    """Decode Google Encoded Polyline string into list of (lat, lng) tuples."""
    if not encoded:
        return []
    coords: list[tuple[float, float]] = []
    index = 0
    lat = 0
    lng = 0
    length = len(encoded)

    while index < length:
        result = 0
        shift = 0
        while True:
            b = ord(encoded[index]) - 63
            index += 1
            result |= (b & 0x1F) << shift
            shift += 5
            if b < 0x20 or index >= length:
                break
        dlat = ~(result >> 1) if (result & 1) else (result >> 1)
        lat += dlat

        result = 0
        shift = 0
        while index < length:
            b = ord(encoded[index]) - 63
            index += 1
            result |= (b & 0x1F) << shift
            shift += 5
            if b < 0x20:
                break
        dlng = ~(result >> 1) if (result & 1) else (result >> 1)
        lng += dlng

        coords.append((lat / 1e5, lng / 1e5))

    return coords


def pick_midpoint(
    encoded_polyline: str,
    origin: tuple[float, float],
    destination: tuple[float, float],
) -> tuple[float, float]:
    points = decode_polyline(encoded_polyline) if encoded_polyline else []
    if len(points) >= 3:
        return points[len(points) // 2]
    return ((origin[0] + destination[0]) / 2.0, (origin[1] + destination[1]) / 2.0)


def build_waypoint(
    address: str,
    place_id: Optional[str] = None,
    lat: Optional[float] = None,
    lng: Optional[float] = None,
) -> dict[str, Any]:
    if place_id:
        return {"placeId": place_id}
    if lat is not None and lng is not None:
        return {"location": {"latLng": {"latitude": lat, "longitude": lng}}}
    return {"address": address.strip()}


def build_google_maps_url(
    origin: str,
    destination: str,
    travel_mode: str = "DRIVE",
    origin_lat: Optional[float] = None,
    origin_lng: Optional[float] = None,
    dest_lat: Optional[float] = None,
    dest_lng: Optional[float] = None,
) -> str:
    mode_map = {
        "DRIVE": "driving",
        "TWO_WHEELER": "driving",
        "BICYCLE": "bicycling",
        "WALK": "walking",
    }
    o_param = (
        f"{origin_lat:.6f},{origin_lng:.6f}"
        if origin_lat is not None and origin_lng is not None
        else quote_plus(origin)
    )
    d_param = (
        f"{dest_lat:.6f},{dest_lng:.6f}"
        if dest_lat is not None and dest_lng is not None
        else quote_plus(destination)
    )
    return (
        f"https://www.google.com/maps/dir/?api=1"
        f"&origin={o_param}&destination={d_param}&travelmode={mode_map.get(travel_mode, 'driving')}"
    )


def route_cache_key(
    origin: str,
    origin_place_id: Optional[str],
    origin_lat: Optional[float],
    origin_lng: Optional[float],
    destination: str,
    destination_place_id: Optional[str],
    dest_lat: Optional[float],
    dest_lng: Optional[float],
    travel_mode: str,
    departure_iso: Optional[str],
) -> str:
    raw = json.dumps(
        {
            "o": origin.strip().lower(),
            "op": origin_place_id or "",
            "ol": round(origin_lat, 4) if origin_lat is not None else None,
            "on": round(origin_lng, 4) if origin_lng is not None else None,
            "d": destination.strip().lower(),
            "dp": destination_place_id or "",
            "dl": round(dest_lat, 4) if dest_lat is not None else None,
            "dn": round(dest_lng, 4) if dest_lng is not None else None,
            "m": travel_mode,
            "t": (departure_iso or "")[:13],  # bucket to hour for sensible cache reuse
        },
        sort_keys=True,
    )
    return "groutes:" + hashlib.sha256(raw.encode("utf-8")).hexdigest()


def compute_route(
    *,
    origin: str,
    destination: str,
    origin_place_id: Optional[str] = None,
    origin_lat: Optional[float] = None,
    origin_lng: Optional[float] = None,
    destination_place_id: Optional[str] = None,
    dest_lat: Optional[float] = None,
    dest_lng: Optional[float] = None,
    travel_mode: str = "DRIVE",
    departure_time_iso: Optional[str] = None,
) -> dict[str, Any]:
    """
    Calls Google Maps Platform Routes API v2 computeRoutes endpoint.
    NEVER falls back to OpenStreetMap, OSRM, or fabricated route data.
    """
    settings = get_settings()
    if not settings.google_server_key_configured:
        raise GoogleMapsError(
            code="API_KEY_MISSING",
            message=(
                "Google Maps Server API key is not configured. Add GOOGLE_MAPS_SERVER_API_KEY "
                "to DeliveryPulse/.env and retry. DeliveryPulse does not substitute mock routes "
                "or alternate routing providers."
            ),
            status_code=503,
        )

    body: dict[str, Any] = {
        "origin": build_waypoint(origin, origin_place_id, origin_lat, origin_lng),
        "destination": build_waypoint(destination, destination_place_id, dest_lat, dest_lng),
        "travelMode": travel_mode,
        "computeAlternativeRoutes": False,
        "languageCode": "en-US",
        "units": "METRIC",
    }

    routing_preference = None
    if travel_mode in ("DRIVE", "TWO_WHEELER"):
        routing_preference = "TRAFFIC_AWARE"
        body["routingPreference"] = routing_preference
        # Only pass future departureTime (Google rejects timestamps in the past)
        if departure_time_iso:
            from datetime import datetime, timezone

            try:
                dt = datetime.fromisoformat(departure_time_iso.replace("Z", "+00:00"))
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                if dt > datetime.now(timezone.utc):
                    body["departureTime"] = dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            except ValueError:
                pass

    headers = {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": settings.google_server_api_key,
        "X-Goog-FieldMask": FIELD_MASK,
    }

    resp: Optional[requests.Response] = None
    last_exc: Optional[Exception] = None
    for attempt in range(2):
        try:
            resp = requests.post(
                ROUTES_API_URL,
                headers=headers,
                json=body,
                timeout=settings.api_timeout_seconds,
            )
            break
        except requests.Timeout as exc:
            raise GoogleMapsError(
                code="TIMEOUT",
                message=f"Google Routes API request timed out after {settings.api_timeout_seconds} seconds.",
                status_code=504,
                details=str(exc),
            ) from exc
        except (requests.exceptions.SSLError, requests.exceptions.ConnectionError) as exc:
            last_exc = exc
            if attempt == 0:
                time.sleep(0.6)
                continue
            raise GoogleMapsError(
                code="NETWORK_ERROR",
                message="Could not reach Google Routes API. Check your internet connection or firewall settings.",
                status_code=502,
                details=str(exc),
            ) from exc
        except requests.RequestException as exc:
            raise GoogleMapsError(
                code="NETWORK_ERROR",
                message="Could not reach Google Routes API. Check your internet connection or firewall settings.",
                status_code=502,
                details=str(exc),
            ) from exc

    if resp is None:
        raise GoogleMapsError(
            code="NETWORK_ERROR",
            message="Could not reach Google Routes API. Check your internet connection or firewall settings.",
            status_code=502,
            details=str(last_exc or "No response received"),
        )

    if resp.status_code != 200:
        err_msg = ""
        err_status = ""
        try:
            payload = resp.json()
            err_obj = payload.get("error", {})
            err_msg = err_obj.get("message", "")
            err_status = err_obj.get("status", "")
        except ValueError:
            err_msg = resp.text[:300]

        if resp.status_code in (401, 403):
            code = "AUTH_ERROR"
            friendly = (
                "Google Routes API rejected authentication or authorization. "
                "Verify that GOOGLE_MAPS_SERVER_API_KEY is valid, Routes API is enabled, "
                "billing is active on the Google Cloud project, and key restrictions permit server requests."
            )
        elif resp.status_code == 429:
            code = "QUOTA_EXCEEDED"
            friendly = "Google Routes API quota or rate limit exceeded. Wait and retry or review quotas in Google Cloud Console."
        else:
            code = "API_ERROR"
            friendly = f"Google Routes API returned HTTP {resp.status_code}."

        raise GoogleMapsError(
            code=code,
            message=friendly,
            status_code=resp.status_code if resp.status_code in (400, 401, 403, 404, 429) else 502,
            details=f"{err_status}: {err_msg}".strip(": "),
        )

    try:
        data = resp.json()
    except ValueError as exc:
        raise GoogleMapsError(
            code="INVALID_RESPONSE",
            message="Google Routes API returned an invalid JSON response.",
            status_code=502,
            details=resp.text[:200],
        ) from exc
    routes = data.get("routes") or []
    if not routes:
        raise GoogleMapsError(
            code="NO_ROUTE_FOUND",
            message=f"Google Routes API found no {travel_mode.lower()} route between '{origin}' and '{destination}'.",
            status_code=404,
        )

    route = routes[0]
    legs = route.get("legs") or []
    first_leg = legs[0] if legs else {}
    last_leg = legs[-1] if legs else {}

    start_ll = (first_leg.get("startLocation") or {}).get("latLng") or {}
    end_ll = (last_leg.get("endLocation") or {}).get("latLng") or {}

    s_lat = start_ll.get("latitude", origin_lat)
    s_lng = start_ll.get("longitude", origin_lng)
    e_lat = end_ll.get("latitude", dest_lat)
    e_lng = end_ll.get("longitude", dest_lng)

    if s_lat is None or s_lng is None or e_lat is None or e_lng is None:
        raise GoogleMapsError(
            code="INCOMPLETE_RESPONSE",
            message="Google Routes API returned a route without leg coordinates.",
            status_code=502,
        )

    distance_meters = int(route.get("distanceMeters") or 0)
    duration_seconds = parse_duration_seconds(route.get("duration")) or 0
    static_duration_seconds = parse_duration_seconds(route.get("staticDuration"))
    encoded_polyline = (route.get("polyline") or {}).get("encodedPolyline") or ""
    route_description = route.get("description") or ""
    warnings = route.get("warnings") or []

    return {
        "origin_resolved": origin.strip(),
        "destination_resolved": destination.strip(),
        "origin_lat": float(s_lat),
        "origin_lng": float(s_lng),
        "dest_lat": float(e_lat),
        "dest_lng": float(e_lng),
        "travel_mode": travel_mode,
        "routing_preference": routing_preference,
        "distance_meters": distance_meters,
        "duration_seconds": duration_seconds,
        "static_duration_seconds": static_duration_seconds,
        "encoded_polyline": encoded_polyline,
        "route_description": route_description,
        "warnings": warnings,
        "google_maps_url": build_google_maps_url(
            origin=origin,
            destination=destination,
            travel_mode=travel_mode,
            origin_lat=float(s_lat),
            origin_lng=float(s_lng),
            dest_lat=float(e_lat),
            dest_lng=float(e_lng),
        ),
        "api_source": "google_routes_api",
    }
