export type TravelMode = 'DRIVE' | 'TWO_WHEELER' | 'BICYCLE' | 'WALK';
export type PriorityLevel = 'Low' | 'Standard' | 'High' | 'Express';
export type ShipmentStatus =
  | 'Draft'
  | 'Pending Analysis'
  | 'Monitored'
  | 'In Transit'
  | 'Delayed'
  | 'Completed'
  | 'Cancelled';
export type RiskLevel = 'Low' | 'Medium' | 'High';

export interface PublicConfig {
  google_browser_api_key?: string;
  google_browser_key_configured: boolean;
  google_server_key_configured: boolean;
  api_timeout_seconds: number;
  route_cache_ttl_seconds: number;
}

export interface SystemStatus {
  google_routes_server_key_configured: boolean;
  google_maps_browser_key_configured: boolean;
  env_file_exists: boolean;
  database_path: string;
  shipment_count: number;
  demo_shipment_count: number;
  analysis_count: number;
  cache_entries: number;
  open_meteo: {
    reachable: boolean;
    status_code: number | null;
    endpoint: string;
    error?: string;
  };
  api_timeout_seconds: number;
  route_cache_ttl_seconds: number;
}

export interface WeatherPoint {
  available: boolean;
  label: string;
  lat: number;
  lng: number;
  temperature_c?: number | null;
  precipitation_mm?: number | null;
  rain_mm?: number | null;
  showers_mm?: number | null;
  weather_code?: number | null;
  condition: string;
  description: string;
  wind_speed_kmh?: number | null;
  wind_direction_deg?: number | null;
  observed_at?: string | null;
  source?: string;
  error?: string;
}

export interface RiskFactor {
  name: string;
  points: number;
  detail: string;
}

export interface RouteAnalysis {
  id: number;
  shipment_id: number | null;
  shipment_code?: string | null;
  origin_input: string;
  destination_input: string;
  origin_resolved: string | null;
  destination_resolved: string | null;
  origin_lat: number;
  origin_lng: number;
  dest_lat: number;
  dest_lng: number;
  travel_mode: TravelMode;
  routing_preference: string | null;
  distance_meters: number;
  distance_km: number;
  duration_seconds: number;
  static_duration_seconds: number | null;
  encoded_polyline: string;
  route_description: string;
  route_warnings: string[];
  google_maps_url: string;
  departure_at: string | null;
  estimated_arrival_at: string | null;
  planned_delivery_at: string | null;
  buffer_minutes: number | null;
  weather: {
    origin: WeatherPoint | null;
    midpoint: WeatherPoint | null;
    destination: WeatherPoint | null;
    status: 'available' | 'partial' | 'unavailable';
  };
  risk_score: number;
  risk_level: RiskLevel;
  risk_factors: RiskFactor[];
  recommendations: string[];
  api_source: string;
  weather_source: string;
  is_demo: boolean;
  analyzed_at: string;
  served_from_cache?: boolean;
}

export interface Shipment {
  id: number;
  shipment_code: string;
  customer_ref: string;
  origin: string;
  origin_place_id: string | null;
  origin_lat: number | null;
  origin_lng: number | null;
  destination: string;
  destination_place_id: string | null;
  destination_lat: number | null;
  destination_lng: number | null;
  travel_mode: TravelMode;
  priority: PriorityLevel;
  status: ShipmentStatus;
  planned_departure_at: string | null;
  planned_delivery_at: string | null;
  actual_delivery_at: string | null;
  notes: string;
  is_demo: boolean;
  latest_analysis_id: number | null;
  created_at: string;
  updated_at: string;
  distance_km: number | null;
  duration_seconds: number | null;
  static_duration_seconds: number | null;
  estimated_arrival_at: string | null;
  buffer_minutes: number | null;
  risk_score: number | null;
  risk_level: RiskLevel | null;
  weather_status: string | null;
  destination_weather_condition: string | null;
  google_maps_url: string | null;
  last_analyzed_at: string | null;
}

export interface ShipmentPayload {
  customer_ref?: string;
  origin: string;
  origin_place_id?: string | null;
  origin_lat?: number | null;
  origin_lng?: number | null;
  destination: string;
  destination_place_id?: string | null;
  destination_lat?: number | null;
  destination_lng?: number | null;
  travel_mode: TravelMode;
  priority: PriorityLevel;
  status?: ShipmentStatus;
  planned_departure_at?: string | null;
  planned_delivery_at?: string | null;
  actual_delivery_at?: string | null;
  notes?: string;
}

export interface ActivityItem {
  id: number;
  entity_type: string;
  entity_id: string | null;
  action: string;
  summary: string;
  is_demo: boolean;
  created_at: string;
}

export interface OverviewResponse {
  counts: {
    total: number;
    monitored: number;
    attention: number;
    high_risk: number;
    completed: number;
    pending_analysis: number;
    demo_records: number;
  };
  recent_shipments: Shipment[];
  recent_activity: ActivityItem[];
}

export type AnalyticsScope = 'all' | 'active' | 'completed';

export interface AnalyticsSummaryKpis {
  active_shipments: number;
  analyzed_coverage_pct: number | null;
  at_risk_active_count: number;
  at_risk_pct: number | null;
  avg_risk_score: number | null;
  avg_traffic_delay_minutes: number | null;
  avg_traffic_delay_pct: number | null;
  avg_buffer_minutes: number | null;
  negative_buffer_count: number;
  missing_deadline_count: number;
}

export interface RiskDriverMetric {
  factor: string;
  avg_points: number;
  total_points: number;
  max_points: number;
  shipments_impacted: number;
  is_baseline: boolean;
}

export interface PriorityRiskRow {
  priority: PriorityLevel;
  low: number;
  medium: number;
  high: number;
  unanalyzed: number;
  total: number;
  avg_risk_score: number | null;
}

export interface BufferBin {
  label: string;
  count: number;
  analyzed_only_count: number;
  unanalyzed_count: number;
}

export interface WeatherImpactRow {
  condition: string;
  count: number;
  avg_risk_score: number | null;
  avg_traffic_delay_min: number | null;
  avg_distance_km: number | null;
}

export interface CorridorScatterPoint {
  shipment_code: string;
  origin: string;
  destination: string;
  travel_mode: TravelMode;
  priority: PriorityLevel;
  distance_km: number;
  duration_min: number;
  static_duration_min: number | null;
  traffic_delay_min: number;
  traffic_delay_pct: number | null;
  buffer_minutes: number | null;
  risk_score: number | null;
  risk_level: RiskLevel | null;
  worst_weather: string;
}

export interface CorridorLeaderboardRow {
  origin: string;
  destination: string;
  shipment_count: number;
  avg_distance_km: number;
  avg_duration_min: number;
  avg_static_duration_min: number | null;
  avg_traffic_delay_min: number;
  avg_traffic_delay_pct: number | null;
  avg_risk_score: number;
  worst_risk_level: RiskLevel;
  worst_buffer_min: number | null;
  dominant_weather: string;
}

export interface AnalyticsInsight {
  tone: 'info' | 'warning' | 'positive';
  text: string;
}

export interface AnalyticsResponse {
  total_shipments: number;
  analyzed_shipments: number;
  avg_distance_km: number | null;
  avg_duration_minutes: number | null;
  contains_demo_data: boolean;
  by_status: { name: string; count: number }[];
  by_priority: { name: string; count: number }[];
  by_risk: { name: string; count: number }[];
  distance_distribution: { range: string; count: number }[];
  duration_by_mode: { mode: string; avg_minutes: number; count: number }[];
  volume_by_month: { month: string; count: number }[];
  delivery_performance: {
    available: boolean;
    completed_with_timestamps: number;
    on_time_count: number | null;
    delayed_count: number | null;
    on_time_rate_pct: number | null;
    avg_variance_minutes: number | null;
  };
  // Additive BI fields returned by GET /api/analytics
  summary_kpis: AnalyticsSummaryKpis;
  risk_driver_breakdown: RiskDriverMetric[];
  priority_risk_matrix: PriorityRiskRow[];
  buffer_bins: BufferBin[];
  weather_impact: WeatherImpactRow[];
  corridor_scatter_points: CorridorScatterPoint[];
  corridor_leaderboard: CorridorLeaderboardRow[];
  insights: AnalyticsInsight[];
}

export interface CsvImportResult {
  imported_count: number;
  created_codes: string[];
  error_count: number;
  errors: { row: number; message: string }[];
}
