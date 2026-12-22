import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudLightning,
  CloudRain,
  ExternalLink,
  History,
  KeyRound,
  Loader2,
  Navigation,
  PackagePlus,
  RefreshCw,
  Sun,
  Wind,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import {
  TRAVEL_MODE_OPTIONS,
  formatDateTime,
  formatDistance,
  formatDuration,
  formatFullDateTime,
  formatMinutes,
  formatTravelModeShort,
  fromLocalDateTimeInput,
  toLocalDateTimeInput,
} from '../lib/format';
import { DemoBadge, RiskBadge } from '../components/Badges';
import { DispatchActionsCard } from '../components/DispatchActionsCard';
import { GoogleRouteMap } from '../components/GoogleRouteMap';
import { PlacesInput } from '../components/PlacesInput';
import type {
  PriorityLevel,
  PublicConfig,
  RouteAnalysis,
  Shipment,
  TravelMode,
  WeatherPoint,
} from '../types';

function WeatherCard({ point }: { point: WeatherPoint | null }) {
  if (!point || !point.available) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          {point?.label || 'Point'}
        </div>
        <div className="mt-2 text-xs font-medium text-slate-500">Weather data unavailable</div>
        <div className="mt-0.5 text-[11px] text-slate-400">
          {point?.description || 'Open-Meteo returned no reading'}
        </div>
      </div>
    );
  }

  const WeatherIcon =
    point.condition === 'Thunderstorm'
      ? CloudLightning
      : point.condition === 'Rain' || point.condition === 'Heavy Rain'
      ? CloudRain
      : point.condition === 'Clear'
      ? Sun
      : Cloud;

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          {point.label}
        </span>
        <WeatherIcon className="h-4 w-4 text-slate-500" />
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <span className="text-lg font-semibold text-slate-900 tabular-nums">
          {point.temperature_c !== null && point.temperature_c !== undefined
            ? `${point.temperature_c.toFixed(1)} °C`
            : '—'}
        </span>
        <span className="text-xs font-medium text-slate-600">{point.condition}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 tabular-nums">
        <span>Precip: {point.precipitation_mm ?? 0} mm</span>
        <span className="inline-flex items-center gap-1">
          <Wind className="h-3 w-3" />
          {point.wind_speed_kmh ?? 0} km/h
        </span>
      </div>
    </div>
  );
}

export function RouteAnalysisPage({ config }: { config: PublicConfig | null }) {
  const [searchParams] = useSearchParams();
  const initialShipmentId = searchParams.get('shipmentId');

  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [selectedShipmentId, setSelectedShipmentId] = useState<string>(initialShipmentId || '');
  const [origin, setOrigin] = useState('');
  const [originPlaceId, setOriginPlaceId] = useState<string | null>(null);
  const [originLat, setOriginLat] = useState<number | null>(null);
  const [originLng, setOriginLng] = useState<number | null>(null);

  const [destination, setDestination] = useState('');
  const [destPlaceId, setDestPlaceId] = useState<string | null>(null);
  const [destLat, setDestLat] = useState<number | null>(null);
  const [destLng, setDestLng] = useState<number | null>(null);

  const [travelMode, setTravelMode] = useState<TravelMode>('DRIVE');
  const [priority, setPriority] = useState<PriorityLevel>('Standard');
  const [plannedDeparture, setPlannedDeparture] = useState('');
  const [plannedDelivery, setPlannedDelivery] = useState('');
  const [forceRefresh, setForceRefresh] = useState(false);

  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<{ code?: string; message: string; details?: string } | null>(
    null
  );
  const [analysis, setAnalysis] = useState<RouteAnalysis | null>(null);
  const [history, setHistory] = useState<RouteAnalysis[]>([]);
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [promoteCustomerRef, setPromoteCustomerRef] = useState('');
  const [promotePriority, setPromotePriority] = useState<PriorityLevel>('Standard');
  const [promoteNotes, setPromoteNotes] = useState('');
  const [promoting, setPromoting] = useState(false);
  const [promoteError, setPromoteError] = useState<string | null>(null);
  const [promotedCode, setPromotedCode] = useState<string | null>(null);

  const loadContext = () => {
    api.listShipments({ sort_by: 'updated_at', sort_dir: 'desc' }).then((res) => {
      setShipments(res.items);
    }).catch(() => {});
    api.getRouteHistory(12).then((res) => {
      setHistory(res.items);
    }).catch(() => {});
  };

  useEffect(() => {
    loadContext();
  }, []);

  useEffect(() => {
    if (!selectedShipmentId) return;
    const match = shipments.find((s) => String(s.id) === selectedShipmentId);
    if (!match) return;
    setOrigin(match.origin);
    setOriginPlaceId(match.origin_place_id);
    setOriginLat(match.origin_lat);
    setOriginLng(match.origin_lng);
    setDestination(match.destination);
    setDestPlaceId(match.destination_place_id);
    setDestLat(match.destination_lat);
    setDestLng(match.destination_lng);
    setTravelMode(match.travel_mode);
    setPriority(match.priority);
    setPlannedDeparture(toLocalDateTimeInput(match.planned_departure_at));
    setPlannedDelivery(toLocalDateTimeInput(match.planned_delivery_at));

    // If this shipment already has an analysis, load it from SQLite WITHOUT calling Google API
    if (match.latest_analysis_id) {
      api
        .getShipmentDetail(match.id)
        .then((res) => {
          if (res.analyses.length > 0) {
            setAnalysis(res.analyses[0]);
          }
        })
        .catch(() => {});
    }
  }, [selectedShipmentId, shipments]);

  async function handleAnalyze(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPromoteOpen(false);
    setPromoteError(null);
    setPromotedCode(null);

    if (origin.trim().length < 2 || destination.trim().length < 2) {
      setError({ message: 'Please enter both an origin and a destination.' });
      return;
    }
    if (origin.trim().toLowerCase() === destination.trim().toLowerCase()) {
      setError({ message: 'Origin and destination must be different locations.' });
      return;
    }

    setAnalyzing(true);
    try {
      const result = await api.analyzeRoute({
        shipment_id: selectedShipmentId ? Number(selectedShipmentId) : null,
        origin: origin.trim(),
        origin_place_id: originPlaceId,
        origin_lat: originLat,
        origin_lng: originLng,
        destination: destination.trim(),
        destination_place_id: destPlaceId,
        destination_lat: destLat,
        destination_lng: destLng,
        travel_mode: travelMode,
        priority,
        planned_departure_at: fromLocalDateTimeInput(plannedDeparture),
        planned_delivery_at: fromLocalDateTimeInput(plannedDelivery),
        force_refresh: forceRefresh,
        save_to_shipment: Boolean(selectedShipmentId),
      });
      setAnalysis(result);
      loadContext();
    } catch (err) {
      if (err instanceof ApiError) {
        setError({ code: err.code, message: err.message, details: err.details });
      } else {
        setError({ message: err instanceof Error ? err.message : 'Route analysis failed.' });
      }
    } finally {
      setAnalyzing(false);
    }
  }

  function openPromoteForm() {
    setPromotePriority(priority);
    setPromoteCustomerRef('');
    setPromoteNotes('');
    setPromoteError(null);
    setPromoteOpen(true);
  }

  async function handlePromoteSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!analysis) return;
    setPromoting(true);
    setPromoteError(null);
    try {
      const res = await api.promoteAnalysisToShipment(analysis.id, {
        customer_ref: promoteCustomerRef.trim(),
        priority: promotePriority,
        notes: promoteNotes.trim(),
      });
      setAnalysis(res.analysis);
      setHistory((prev) =>
        prev.map((item) => (item.id === res.analysis.id ? res.analysis : item))
      );
      setShipments((prev) => [res.shipment, ...prev.filter((s) => s.id !== res.shipment.id)]);
      setPromotedCode(res.shipment.shipment_code);
      setPromoteOpen(false);
    } catch (err) {
      setPromoteError(
        err instanceof ApiError ? err.message : 'Could not promote analysis to a shipment.'
      );
    } finally {
      setPromoting(false);
    }
  }

  const trafficDeltaMin =
    analysis &&
    analysis.static_duration_seconds &&
    analysis.duration_seconds !== analysis.static_duration_seconds
      ? Math.round((analysis.duration_seconds - analysis.static_duration_seconds) / 60)
      : null;

  return (
    <div className="space-y-6">
      {/* Missing server API key notice */}
      {config && !config.google_server_key_configured ? (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <div className="flex items-start gap-2.5">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <div className="font-medium">Google Routes API server key is not configured</div>
              <p className="mt-0.5 text-xs text-amber-800">
                Configure <code className="rounded bg-amber-100 px-1 py-0.5">GOOGLE_MAPS_SERVER_API_KEY</code> in{' '}
                <code className="rounded bg-amber-100 px-1 py-0.5">DeliveryPulse/.env</code> and restart the backend. Requests will not fall back to OpenStreetMap or OSRM.
              </p>
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Input Form */}
        <form
          onSubmit={handleAnalyze}
          className="h-fit space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow-xs lg:col-span-4"
        >
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Route parameters</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Select an existing shipment or enter any origin and destination. API calls only execute when you submit.
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              Link to existing shipment (optional)
            </label>
            <select
              value={selectedShipmentId}
              onChange={(e) => setSelectedShipmentId(e.target.value)}
              className="h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900"
            >
              <option value="">Ad-hoc route analysis</option>
              {shipments.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.shipment_code} — {s.origin} → {s.destination}
                  {s.is_demo ? ' (Demo)' : ''}
                </option>
              ))}
            </select>
          </div>

          <PlacesInput
            id="ra-origin"
            label="Origin"
            value={origin}
            placeholder="City, warehouse, or address"
            browserApiKey={config?.google_browser_api_key || ''}
            required
            onChange={setOrigin}
            onSelectPlace={(sel) => {
              setOriginPlaceId(sel.place_id);
              setOriginLat(sel.lat);
              setOriginLng(sel.lng);
            }}
          />

          <PlacesInput
            id="ra-destination"
            label="Destination"
            value={destination}
            placeholder="City, hub, or delivery address"
            browserApiKey={config?.google_browser_api_key || ''}
            required
            onChange={setDestination}
            onSelectPlace={(sel) => {
              setDestPlaceId(sel.place_id);
              setDestLat(sel.lat);
              setDestLng(sel.lng);
            }}
          />

          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">Travel mode</label>
              <select
                value={travelMode}
                onChange={(e) => setTravelMode(e.target.value as TravelMode)}
                className="h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900"
              >
                {TRAVEL_MODE_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                className="h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900"
              >
                <option value="Low">Low</option>
                <option value="Standard">Standard</option>
                <option value="High">High</option>
                <option value="Express">Express</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              Planned departure (optional; defaults to now)
            </label>
            <input
              type="datetime-local"
              value={plannedDeparture}
              onChange={(e) => setPlannedDeparture(e.target.value)}
              className="h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              Planned delivery deadline
            </label>
            <input
              type="datetime-local"
              value={plannedDelivery}
              onChange={(e) => setPlannedDelivery(e.target.value)}
              className="h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={forceRefresh}
              onChange={(e) => setForceRefresh(e.target.checked)}
              className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            Force live API call (bypass cache)
          </label>

          <button
            type="submit"
            disabled={analyzing}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60"
          >
            {analyzing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Calculating route...
              </>
            ) : (
              <>
                <Navigation className="h-4 w-4" />
                Calculate route & risk
              </>
            )}
          </button>

          {error ? (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <div>
                  <div className="font-semibold">
                    {error.code ? `Error: ${error.code}` : 'Route calculation failed'}
                  </div>
                  <p className="mt-1 leading-relaxed">{error.message}</p>
                  {error.details ? (
                    <p className="mt-1.5 rounded bg-red-100/70 px-2 py-1 font-mono text-[11px] text-red-900">
                      {error.details}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

        </form>

        {/* Right: Map + Results */}
        <div className="space-y-5 lg:col-span-8">
          <GoogleRouteMap
            browserApiKey={config?.google_browser_api_key || ''}
            analysis={analysis}
            height={390}
          />

          {analysis ? (
            <>
              {/* Route summary bar */}
              <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">
                        {analysis.origin_resolved || analysis.origin_input} →{' '}
                        {analysis.destination_resolved || analysis.destination_input}
                      </h3>
                      {analysis.served_from_cache ? (
                        <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                          Cached
                        </span>
                      ) : null}
                      {analysis.is_demo ? <DemoBadge /> : null}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Source: Google Routes API v2 ({formatTravelModeShort(analysis.travel_mode)})
                      {analysis.route_description ? ` · via ${analysis.route_description}` : ''} ·
                      Analyzed {formatFullDateTime(analysis.analyzed_at)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {analysis.shipment_id === null ? (
                      <button
                        type="button"
                        onClick={openPromoteForm}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-700 px-3 text-xs font-medium text-white hover:bg-blue-800"
                      >
                        <PackagePlus className="h-3.5 w-3.5" />
                        Track as shipment
                      </button>
                    ) : (
                      <Link
                        to="/operations"
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 tabular-nums"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {analysis.shipment_code || `Shipment #${analysis.shipment_id}`}
                      </Link>
                    )}
                    {analysis.google_maps_url ? (
                      <a
                        href={analysis.google_maps_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open in Google Maps
                      </a>
                    ) : null}
                  </div>
                </div>

                {promotedCode && analysis.shipment_code === promotedCode ? (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                    <span className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      Promoted to tracked shipment{' '}
                      <strong className="tabular-nums">{promotedCode}</strong> (risk score aligned to priority; no API calls used).
                    </span>
                    <Link to="/operations" className="font-medium underline hover:text-emerald-950">
                      Open Operations Monitor
                    </Link>
                  </div>
                ) : null}

                {promoteOpen && analysis.shipment_id === null ? (
                  <form
                    onSubmit={handlePromoteSubmit}
                    className="mt-4 rounded-lg border border-slate-200 bg-slate-50/80 p-4"
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <div>
                        <h4 className="text-xs font-semibold text-slate-900">Track as shipment</h4>
                        <p className="text-[11px] text-slate-500">
                          Promotes this saved analysis to a monitored shipment without re-calling Google Maps or Open-Meteo.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPromoteOpen(false)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-600"
                        aria-label="Cancel tracking form"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {promoteError ? (
                      <div className="mb-3 rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-700">
                        {promoteError}
                      </div>
                    ) : null}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-700">
                          Customer ref (optional)
                        </label>
                        <input
                          type="text"
                          maxLength={80}
                          value={promoteCustomerRef}
                          onChange={(e) => setPromoteCustomerRef(e.target.value)}
                          placeholder="e.g., PO-2041"
                          className="h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-700">
                          Priority
                        </label>
                        <select
                          value={promotePriority}
                          onChange={(e) => setPromotePriority(e.target.value as PriorityLevel)}
                          className="h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900"
                        >
                          <option value="Low">Low</option>
                          <option value="Standard">Standard</option>
                          <option value="High">High</option>
                          <option value="Express">Express</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-700">
                          Notes (optional)
                        </label>
                        <input
                          type="text"
                          maxLength={1000}
                          value={promoteNotes}
                          onChange={(e) => setPromoteNotes(e.target.value)}
                          placeholder="Handling notes..."
                          className="h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400"
                        />
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setPromoteOpen(false)}
                        className="h-8 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={promoting}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-700 px-3 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
                      >
                        {promoting ? 'Creating...' : 'Create tracked shipment'}
                      </button>
                    </div>
                  </form>
                ) : null}

                <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <div>
                    <div className="text-xs text-slate-500">Distance</div>
                    <div className="mt-1 text-lg font-semibold text-slate-900 tabular-nums">
                      {formatDistance(analysis.distance_km)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Estimated duration</div>
                    <div className="mt-1 text-lg font-semibold text-slate-900 tabular-nums">
                      {formatDuration(analysis.duration_seconds)}
                    </div>
                    {trafficDeltaMin !== null ? (
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {trafficDeltaMin > 0
                          ? `+${trafficDeltaMin} min vs static`
                          : `${trafficDeltaMin} min vs static`}
                      </div>
                    ) : analysis.routing_preference === 'TRAFFIC_AWARE' ? (
                      <div className="text-[11px] text-slate-500">Traffic-aware estimate</div>
                    ) : null}
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Estimated arrival</div>
                    <div className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                      {formatDateTime(analysis.estimated_arrival_at)}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      Deadline: {formatDateTime(analysis.planned_delivery_at)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Delivery buffer</div>
                    <div
                      className={`mt-1 text-lg font-semibold tabular-nums ${
                        analysis.buffer_minutes === null
                          ? 'text-slate-400'
                          : analysis.buffer_minutes < 0
                          ? 'text-red-600'
                          : analysis.buffer_minutes <= 30
                          ? 'text-amber-600'
                          : 'text-emerald-700'
                      }`}
                    >
                      {analysis.buffer_minutes !== null
                        ? formatMinutes(analysis.buffer_minutes)
                        : '—'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {analysis.buffer_minutes === null
                        ? 'No deadline provided'
                        : analysis.buffer_minutes < 0
                        ? 'Behind deadline'
                        : 'Ahead of deadline'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Weather Corridor */}
              <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Corridor weather</h3>
                    <p className="text-xs text-slate-500">
                      Live readings retrieved from Open-Meteo at origin, route midpoint, and destination.
                    </p>
                  </div>
                  <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-600">
                    {analysis.weather.status}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <WeatherCard point={analysis.weather.origin} />
                  <WeatherCard point={analysis.weather.midpoint} />
                  <WeatherCard point={analysis.weather.destination} />
                </div>
              </div>

              {/* Risk Assessment */}
              <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Delivery risk assessment</h3>
                    <p className="text-xs text-slate-500">
                      Rule-based transparent scoring model (0–100).
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-2xl font-semibold text-slate-900 tabular-nums">
                      {analysis.risk_score}
                      <span className="text-sm font-normal text-slate-400"> / 100</span>
                    </span>
                    <RiskBadge level={analysis.risk_level} />
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2">
                  <div>
                    <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Contributing factors
                    </h4>
                    <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
                      {analysis.risk_factors.map((f, idx) => (
                        <div key={idx} className="flex items-start justify-between gap-3 px-3 py-2 text-xs">
                          <div>
                            <div className="font-medium text-slate-800">{f.name}</div>
                            <div className="text-slate-500">{f.detail}</div>
                          </div>
                          <span
                            className={`shrink-0 font-semibold tabular-nums ${
                              f.points > 10
                                ? 'text-red-600'
                                : f.points > 0
                                ? 'text-slate-700'
                                : 'text-emerald-700'
                            }`}
                          >
                            {f.points >= 0 ? `+${f.points}` : f.points}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Recommended operational actions
                    </h4>
                    <ul className="space-y-2">
                      {analysis.recommendations.map((rec, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs leading-relaxed text-slate-700"
                        >
                          <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-700" />
                          <span>{rec}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>

              <DispatchActionsCard
                analysis={analysis}
                shipmentCode={
                  analysis.shipment_code ??
                  shipments.find((s) => s.id === analysis.shipment_id)?.shipment_code ??
                  null
                }
              />
            </>
          ) : null}

          {/* Stored analysis history (avoids redundant Google API calls) */}
          {history.length > 0 ? (
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
              <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
                <History className="h-4 w-4 text-slate-400" />
                <h3 className="text-sm font-semibold text-slate-900">Recent stored analyses</h3>
                <span className="ml-auto text-[11px] text-slate-500">
                  Clicking loads saved results (no API call)
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {history.slice(0, 6).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setAnalysis(item);
                      setPromoteOpen(false);
                      setPromoteError(null);
                      setPromotedCode(null);
                    }}
                    className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-left text-xs transition-colors hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-slate-900">
                        {item.origin_input} → {item.destination_input}
                      </span>
                      {item.shipment_code ? (
                        <span className="ml-2 text-slate-400 tabular-nums">{item.shipment_code}</span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="text-slate-600">{formatDistance(item.distance_km)}</span>
                      <span className="text-slate-500">{formatDuration(item.duration_seconds)}</span>
                      <RiskBadge level={item.risk_level} score={item.risk_score} />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
