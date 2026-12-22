import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import {
  TRAVEL_MODE_OPTIONS,
  fromLocalDateTimeInput,
  toLocalDateTimeInput,
} from '../lib/format';
import { PlacesInput } from './PlacesInput';
import type { PriorityLevel, Shipment, ShipmentStatus, TravelMode } from '../types';

const PRIORITIES: PriorityLevel[] = ['Low', 'Standard', 'High', 'Express'];
const STATUSES: ShipmentStatus[] = [
  'Draft',
  'Pending Analysis',
  'Monitored',
  'In Transit',
  'Delayed',
  'Completed',
  'Cancelled',
];

export function ShipmentModal({
  open,
  shipment,
  browserApiKey,
  onClose,
  onSaved,
}: {
  open: boolean;
  shipment: Shipment | null;
  browserApiKey: string;
  onClose: () => void;
  onSaved: (saved: Shipment) => void;
}) {
  const isEdit = Boolean(shipment);

  const [customerRef, setCustomerRef] = useState('');
  const [origin, setOrigin] = useState('');
  const [originPlaceId, setOriginPlaceId] = useState<string | null>(null);
  const [originLat, setOriginLat] = useState<number | null>(null);
  const [originLng, setOriginLng] = useState<number | null>(null);
  const [destination, setDestination] = useState('');
  const [destPlaceId, setDestPlaceId] = useState<string | null>(null);
  const [destLat, setDestLat] = useState<number | null>(null);
  const [destLng, setDestLng] = useState<number | null>(null);
  const [priority, setPriority] = useState<PriorityLevel>('Standard');
  const [travelMode, setTravelMode] = useState<TravelMode>('DRIVE');
  const [status, setStatus] = useState<ShipmentStatus>('Pending Analysis');
  const [plannedDeparture, setPlannedDeparture] = useState('');
  const [plannedDelivery, setPlannedDelivery] = useState('');
  const [actualDelivery, setActualDelivery] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (shipment) {
      setCustomerRef(shipment.customer_ref || '');
      setOrigin(shipment.origin);
      setOriginPlaceId(shipment.origin_place_id);
      setOriginLat(shipment.origin_lat);
      setOriginLng(shipment.origin_lng);
      setDestination(shipment.destination);
      setDestPlaceId(shipment.destination_place_id);
      setDestLat(shipment.destination_lat);
      setDestLng(shipment.destination_lng);
      setPriority(shipment.priority);
      setTravelMode(shipment.travel_mode);
      setStatus(shipment.status);
      setPlannedDeparture(toLocalDateTimeInput(shipment.planned_departure_at));
      setPlannedDelivery(toLocalDateTimeInput(shipment.planned_delivery_at));
      setActualDelivery(toLocalDateTimeInput(shipment.actual_delivery_at));
      setNotes(shipment.notes || '');
    } else {
      setCustomerRef('');
      setOrigin('');
      setOriginPlaceId(null);
      setOriginLat(null);
      setOriginLng(null);
      setDestination('');
      setDestPlaceId(null);
      setDestLat(null);
      setDestLng(null);
      setPriority('Standard');
      setTravelMode('DRIVE');
      setStatus('Pending Analysis');
      setPlannedDeparture('');
      setPlannedDelivery('');
      setActualDelivery('');
      setNotes('');
    }
  }, [open, shipment]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (origin.trim().length < 2 || destination.trim().length < 2) {
      setError('Both origin and destination must be at least 2 characters.');
      return;
    }
    if (origin.trim().toLowerCase() === destination.trim().toLowerCase()) {
      setError('Origin and destination must be different locations.');
      return;
    }

    const payload = {
      customer_ref: customerRef.trim(),
      origin: origin.trim(),
      origin_place_id: originPlaceId,
      origin_lat: originLat,
      origin_lng: originLng,
      destination: destination.trim(),
      destination_place_id: destPlaceId,
      destination_lat: destLat,
      destination_lng: destLng,
      priority,
      travel_mode: travelMode,
      status,
      planned_departure_at: fromLocalDateTimeInput(plannedDeparture),
      planned_delivery_at: fromLocalDateTimeInput(plannedDelivery),
      actual_delivery_at: fromLocalDateTimeInput(actualDelivery),
      notes: notes.trim(),
    };

    setSaving(true);
    try {
      const saved =
        isEdit && shipment
          ? await api.updateShipment(shipment.id, payload)
          : await api.createShipment(payload);
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save shipment.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 !m-0 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-panel">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {isEdit ? `Edit ${shipment?.shipment_code}` : 'Create Shipment'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {isEdit
                ? 'Update shipment details, deadline, or operational status.'
                : 'Enter shipment origin, destination, and delivery schedule. Stored locally in SQLite.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="max-h-[80vh] overflow-y-auto px-5 py-4">
          {error ? (
            <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          ) : null}

          <div className="space-y-4">
            <PlacesInput
              id="shipment-origin"
              label="Origin location"
              value={origin}
              placeholder="e.g., Mumbai, Maharashtra, India"
              browserApiKey={browserApiKey}
              required
              onChange={setOrigin}
              onSelectPlace={(sel) => {
                setOriginPlaceId(sel.place_id);
                setOriginLat(sel.lat);
                setOriginLng(sel.lng);
              }}
            />

            <PlacesInput
              id="shipment-destination"
              label="Destination location"
              value={destination}
              placeholder="e.g., Pune, Maharashtra, India"
              browserApiKey={browserApiKey}
              required
              onChange={setDestination}
              onSelectPlace={(sel) => {
                setDestPlaceId(sel.place_id);
                setDestLat(sel.lat);
                setDestLng(sel.lng);
              }}
            />

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">Travel mode</label>
              <select
                value={travelMode}
                onChange={(e) => setTravelMode(e.target.value as TravelMode)}
                className="h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              >
                {TRAVEL_MODE_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">Priority</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ShipmentStatus)}
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                >
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  Planned departure (local)
                </label>
                <input
                  type="datetime-local"
                  value={plannedDeparture}
                  onChange={(e) => setPlannedDeparture(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  Planned delivery deadline (local)
                </label>
                <input
                  type="datetime-local"
                  value={plannedDelivery}
                  onChange={(e) => setPlannedDelivery(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  Internal order reference
                </label>
                <input
                  type="text"
                  value={customerRef}
                  placeholder="Optional (e.g., PO-2041)"
                  onChange={(e) => setCustomerRef(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
              {isEdit ? (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Actual delivery timestamp (optional)
                  </label>
                  <input
                    type="datetime-local"
                    value={actualDelivery}
                    onChange={(e) => setActualDelivery(e.target.value)}
                    className="h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>
              ) : null}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">Notes</label>
              <textarea
                rows={2}
                value={notes}
                placeholder="Operational instructions or handling constraints..."
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>
          </div>

          <div className="mt-5 flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-9 rounded-md bg-blue-700 px-4 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {saving ? 'Saving...' : isEdit ? 'Save changes' : 'Create shipment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
