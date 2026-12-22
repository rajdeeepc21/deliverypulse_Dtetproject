import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ExternalLink,
  Navigation,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  formatDistance,
  formatDuration,
  formatFullDateTime,
  formatMinutes,
  formatTravelModeShort,
  fromLocalDateTimeInput,
  toLocalDateTimeInput,
} from '../lib/format';
import { DemoBadge, PriorityBadge, RiskBadge, StatusBadge } from './Badges';
import type { RouteAnalysis, Shipment, ShipmentStatus } from '../types';

const STATUSES: ShipmentStatus[] = [
  'Draft',
  'Pending Analysis',
  'Monitored',
  'In Transit',
  'Delayed',
  'Completed',
  'Cancelled',
];

export function ShipmentDrawer({
  shipmentId,
  onClose,
  onEdit,
  onChanged,
}: {
  shipmentId: number | null;
  onClose: () => void;
  onEdit: (shipment: Shipment) => void;
  onChanged: () => void;
}) {
  const navigate = useNavigate();
  const [shipment, setShipment] = useState<Shipment | null>(null);
  const [analyses, setAnalyses] = useState<RouteAnalysis[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actualDeliveryInput, setActualDeliveryInput] = useState('');
  const [savingQuick, setSavingQuick] = useState(false);

  useEffect(() => {
    if (!shipmentId) {
      setShipment(null);
      setAnalyses([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getShipmentDetail(shipmentId)
      .then((res) => {
        if (cancelled) return;
        setShipment(res.shipment);
        setAnalyses(res.analyses);
        setActualDeliveryInput(toLocalDateTimeInput(res.shipment.actual_delivery_at));
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [shipmentId]);

  if (!shipmentId) return null;

  const latest = analyses[0] || null;

  async function handleStatusChange(nextStatus: ShipmentStatus) {
    if (!shipment) return;
    setSavingQuick(true);
    try {
      const updated = await api.updateShipment(shipment.id, { status: nextStatus });
      setShipment(updated);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    } finally {
      setSavingQuick(false);
    }
  }

  async function handleSaveActualDelivery() {
    if (!shipment) return;
    setSavingQuick(true);
    try {
      const updated = await api.updateShipment(shipment.id, {
        actual_delivery_at: fromLocalDateTimeInput(actualDeliveryInput),
        ...(actualDeliveryInput ? { status: 'Completed' as ShipmentStatus } : {}),
      });
      setShipment(updated);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save actual delivery time.');
    } finally {
      setSavingQuick(false);
    }
  }

  async function handleDelete() {
    if (!shipment) return;
    if (!window.confirm(`Delete shipment ${shipment.shipment_code}? This action cannot be undone.`)) {
      return;
    }
    try {
      await api.deleteShipment(shipment.id);
      onChanged();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete shipment.');
    }
  }

  return (
    <div className="fixed inset-0 z-50 !m-0 flex justify-end bg-slate-900/35 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white shadow-panel">
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900 tabular-nums">
                {shipment?.shipment_code || 'Loading...'}
              </h2>
              {shipment?.is_demo ? <DemoBadge /> : null}
            </div>
            {shipment ? (
              <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                <span className="truncate">{shipment.origin}</span>
                <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
                <span className="truncate">{shipment.destination}</span>
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Close drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {loading ? (
            <div className="py-12 text-center text-sm text-slate-500">Loading shipment details...</div>
          ) : error ? (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          ) : shipment ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={shipment.status} />
                <PriorityBadge priority={shipment.priority} />
                <RiskBadge level={shipment.risk_level} score={shipment.risk_score} />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate(`/route-analysis?shipmentId=${shipment.id}`);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-700 px-3 text-xs font-medium text-white hover:bg-blue-800"
                >
                  <Navigation className="h-3.5 w-3.5" />
                  {latest ? 'Re-analyze route' : 'Analyze route'}
                </button>
                <button
                  type="button"
                  onClick={() => onEdit(shipment)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </button>
                {shipment.google_maps_url ? (
                  <a
                    href={shipment.google_maps_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Google Maps
                  </a>
                ) : null}
                <button
                  type="button"
                  onClick={handleDelete}
                  className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 text-xs font-medium text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              </div>

              {/* Quick operational update */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Operational update
                </h3>
                <div className="mt-3 grid grid-cols-1 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Status</label>
                    <select
                      value={shipment.status}
                      disabled={savingQuick}
                      onChange={(e) => handleStatusChange(e.target.value as ShipmentStatus)}
                      className="h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900"
                    >
                      {STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Record actual delivery time (enables performance analytics)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="datetime-local"
                        value={actualDeliveryInput}
                        onChange={(e) => setActualDeliveryInput(e.target.value)}
                        className="h-9 flex-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                      />
                      <button
                        type="button"
                        disabled={savingQuick}
                        onClick={handleSaveActualDelivery}
                        className="h-9 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Schedule & Metadata */}
              <div>
                <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Shipment details
                </h3>
                <dl className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
                  <div className="flex justify-between gap-4 px-3.5 py-2.5">
                    <dt className="text-slate-500">Reference</dt>
                    <dd className="font-medium text-slate-900">{shipment.customer_ref || '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-4 px-3.5 py-2.5">
                    <dt className="text-slate-500">Travel mode</dt>
                    <dd className="font-medium text-slate-900">{formatTravelModeShort(shipment.travel_mode)}</dd>
                  </div>
                  <div className="flex justify-between gap-4 px-3.5 py-2.5">
                    <dt className="text-slate-500">Planned departure</dt>
                    <dd className="tabular-nums text-slate-900">
                      {formatFullDateTime(shipment.planned_departure_at)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 px-3.5 py-2.5">
                    <dt className="text-slate-500">Planned delivery</dt>
                    <dd className="tabular-nums text-slate-900">
                      {formatFullDateTime(shipment.planned_delivery_at)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 px-3.5 py-2.5">
                    <dt className="text-slate-500">Estimated arrival</dt>
                    <dd className="tabular-nums font-medium text-slate-900">
                      {formatFullDateTime(shipment.estimated_arrival_at)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 px-3.5 py-2.5">
                    <dt className="text-slate-500">Actual delivery</dt>
                    <dd className="tabular-nums text-slate-900">
                      {formatFullDateTime(shipment.actual_delivery_at)}
                    </dd>
                  </div>
                </dl>
                {shipment.notes ? (
                  <p className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    {shipment.notes}
                  </p>
                ) : null}
              </div>

              {/* Latest Analysis Summary */}
              {latest ? (
                <div>
                  <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Latest route analysis
                  </h3>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="text-[11px] text-slate-500">Distance</div>
                      <div className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                        {formatDistance(latest.distance_km)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="text-[11px] text-slate-500">Est. duration</div>
                      <div className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                        {formatDuration(latest.duration_seconds)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="text-[11px] text-slate-500">Buffer</div>
                      <div
                        className={`mt-1 text-sm font-semibold tabular-nums ${
                          latest.buffer_minutes !== null && latest.buffer_minutes < 0
                            ? 'text-red-600'
                            : 'text-slate-900'
                        }`}
                      >
                        {formatMinutes(latest.buffer_minutes)}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 rounded-lg border border-slate-200 divide-y divide-slate-100">
                    {latest.risk_factors.map((f, i) => (
                      <div key={i} className="flex items-start justify-between gap-3 px-3 py-2 text-xs">
                        <div>
                          <div className="font-medium text-slate-800">{f.name}</div>
                          <div className="text-slate-500">{f.detail}</div>
                        </div>
                        <span className="shrink-0 font-semibold tabular-nums text-slate-700">
                          {f.points >= 0 ? `+${f.points}` : f.points}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-center text-xs text-slate-500">
                  No Google Maps route analysis has been recorded for this shipment yet.
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
