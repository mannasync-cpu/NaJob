from __future__ import annotations

import math
from typing import Any, Dict


EARTH_RADIUS_METERS = 6_371_000.0


def haversine_distance_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = (
        math.sin(dphi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    )
    return 2.0 * EARTH_RADIUS_METERS * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def is_within_geofence(
    checkin_lat: float,
    checkin_lon: float,
    branch_lat: float,
    branch_lon: float,
    radius_meters: float = 200.0,
) -> Dict[str, Any]:
    distance = round(haversine_distance_meters(checkin_lat, checkin_lon, branch_lat, branch_lon), 2)
    return {
        "within_geofence": distance <= radius_meters,
        "distance_meters": distance,
        "allowed_radius_meters": radius_meters,
    }


def ingest_biometric_punch(
    employee_id: str,
    timestamp_iso: str,
    log_type: str = "IN",
    device_id: str = "ZKTECO-01",
    latitude: float | None = None,
    longitude: float | None = None,
) -> Dict[str, Any]:
    """
    Normalizes biometric ZKTeco / GPS mobile punch payloads into Frappe `Employee Checkin` records.
    """
    normalized_type = log_type.upper()
    if normalized_type not in ("IN", "OUT"):
        raise ValueError("log_type must be IN or OUT")

    payload: Dict[str, Any] = {
        "doctype": "Employee Checkin",
        "employee": employee_id,
        "time": timestamp_iso,
        "log_type": normalized_type,
        "device_id": device_id,
    }
    if latitude is not None and longitude is not None:
        payload["latitude"] = latitude
        payload["longitude"] = longitude

    try:
        import frappe  # type: ignore

        doc = frappe.get_doc(payload)
        doc.insert(ignore_permissions=True)
        return {"status": "recorded", "checkin_id": doc.name, "log_type": normalized_type}
    except ImportError:
        return {"status": "dry_run", "payload": payload}
