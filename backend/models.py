from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

TravelMode = Literal["DRIVE", "TWO_WHEELER", "BICYCLE", "WALK"]
PriorityLevel = Literal["Low", "Standard", "High", "Express"]
ShipmentStatus = Literal[
    "Draft",
    "Pending Analysis",
    "Monitored",
    "In Transit",
    "Delayed",
    "Completed",
    "Cancelled",
]


class ShipmentCreate(BaseModel):
    customer_ref: str = Field(default="", max_length=80)
    origin: str = Field(..., min_length=2, max_length=240)
    origin_place_id: Optional[str] = Field(default=None, max_length=256)
    origin_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    origin_lng: Optional[float] = Field(default=None, ge=-180, le=180)
    destination: str = Field(..., min_length=2, max_length=240)
    destination_place_id: Optional[str] = Field(default=None, max_length=256)
    destination_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    destination_lng: Optional[float] = Field(default=None, ge=-180, le=180)
    travel_mode: TravelMode = "DRIVE"
    priority: PriorityLevel = "Standard"
    status: ShipmentStatus = "Pending Analysis"
    planned_departure_at: Optional[str] = None
    planned_delivery_at: Optional[str] = None
    actual_delivery_at: Optional[str] = None
    notes: str = Field(default="", max_length=1000)


class ShipmentUpdate(BaseModel):
    customer_ref: Optional[str] = Field(default=None, max_length=80)
    origin: Optional[str] = Field(default=None, min_length=2, max_length=240)
    origin_place_id: Optional[str] = Field(default=None, max_length=256)
    origin_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    origin_lng: Optional[float] = Field(default=None, ge=-180, le=180)
    destination: Optional[str] = Field(default=None, min_length=2, max_length=240)
    destination_place_id: Optional[str] = Field(default=None, max_length=256)
    destination_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    destination_lng: Optional[float] = Field(default=None, ge=-180, le=180)
    travel_mode: Optional[TravelMode] = None
    priority: Optional[PriorityLevel] = None
    status: Optional[ShipmentStatus] = None
    planned_departure_at: Optional[str] = None
    planned_delivery_at: Optional[str] = None
    actual_delivery_at: Optional[str] = None
    notes: Optional[str] = Field(default=None, max_length=1000)


class RouteAnalyzeRequest(BaseModel):
    shipment_id: Optional[int] = None
    origin: str = Field(..., min_length=2, max_length=240)
    origin_place_id: Optional[str] = None
    origin_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    origin_lng: Optional[float] = Field(default=None, ge=-180, le=180)
    destination: str = Field(..., min_length=2, max_length=240)
    destination_place_id: Optional[str] = None
    destination_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    destination_lng: Optional[float] = Field(default=None, ge=-180, le=180)
    travel_mode: TravelMode = "DRIVE"
    priority: PriorityLevel = "Standard"
    planned_departure_at: Optional[str] = None
    planned_delivery_at: Optional[str] = None
    force_refresh: bool = False
    save_to_shipment: bool = True


class PromoteAnalysisRequest(BaseModel):
    customer_ref: str = Field(default="", max_length=80)
    priority: PriorityLevel = "Standard"
    notes: str = Field(default="", max_length=1000)


class BusinessModelSettings(BaseModel):
    monthly_shipments_per_customer: int = Field(default=1000, ge=0, le=10_000_000)
    active_customers: int = Field(default=10, ge=1, le=100_000)
    routes_essentials_calls_per_shipment: float = Field(default=0.0, ge=0, le=100)
    routes_pro_calls_per_shipment: float = Field(default=1.2, ge=0, le=100)
    dynamic_map_loads_per_shipment: float = Field(default=1.0, ge=0, le=100)
    places_autocomplete_sessions_per_shipment: float = Field(default=0.5, ge=0, le=100)
    weather_calls_per_shipment: float = Field(default=3.0, ge=0, le=100)

    # Pricing per 1,000 billable requests (user-editable; defaults clearly labelled as editable inputs)
    routes_essentials_price_per_1k: float = Field(default=5.0, ge=0, le=500)
    routes_pro_price_per_1k: float = Field(default=10.0, ge=0, le=500)
    dynamic_maps_price_per_1k: float = Field(default=7.0, ge=0, le=500)
    places_autocomplete_price_per_1k: float = Field(default=2.83, ge=0, le=500)
    weather_price_per_1k: float = Field(default=0.0, ge=0, le=500)

    # Monthly free usage caps per SKU (account-wide; editable for India/Global tier comparison)
    routes_essentials_free_cap: int = Field(default=10_000, ge=0, le=10_000_000)
    routes_pro_free_cap: int = Field(default=5_000, ge=0, le=10_000_000)
    dynamic_maps_free_cap: int = Field(default=10_000, ge=0, le=10_000_000)
    places_autocomplete_free_cap: int = Field(default=10_000, ge=0, le=10_000_000)
    weather_free_cap: int = Field(default=300_000, ge=0, le=100_000_000)

    # SaaS commercial assumptions
    subscription_price_per_customer: float = Field(default=149.0, ge=0, le=100_000)
    monthly_operating_expenses: float = Field(default=1200.0, ge=0, le=10_000_000)
    other_variable_cost_per_customer: float = Field(default=8.0, ge=0, le=100_000)
    currency_symbol: str = Field(default="$", max_length=4)
