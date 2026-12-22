import { useCallback, useEffect, useState } from 'react';
import { Activity, Download, Info, Search } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime, formatDistance, formatDuration, formatMinutes } from '../lib/format';
import { DemoBadge, PriorityBadge, RiskBadge, StatusBadge } from '../components/Badges';
import { EmptyState } from '../components/EmptyState';
import { ShipmentDrawer } from '../components/ShipmentDrawer';
import { ShipmentModal } from '../components/ShipmentModal';
import type { PublicConfig, Shipment } from '../types';

export function Operations({ config }: { config: PublicConfig | null }) {
  const [items, setItems] = useState<Shipment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState('All');
  const [priorityFilter, setPriorityFilter] = useState('All');
  const [riskFilter, setRiskFilter] = useState('All');
  const [destinationFilter, setDestinationFilter] = useState('');
  const [sortBy, setSortBy] = useState('risk_score');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [includeDemo, setIncludeDemo] = useState(true);

  const [drawerId, setDrawerId] = useState<number | null>(null);
  const [editTarget, setEditTarget] = useState<Shipment | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const fetchItems = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listShipments({
        status: statusFilter,
        priority: priorityFilter,
        risk_level: riskFilter,
        destination: destinationFilter || undefined,
        include_demo: includeDemo,
        sort_by: sortBy,
        sort_dir: sortDir,
      });
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load operations queue.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, riskFilter, destinationFilter, sortBy, sortDir, includeDemo]);

  useEffect(() => {
    const t = setTimeout(fetchItems, 180);
    return () => clearTimeout(t);
  }, [fetchItems]);

  const exportUrl = api.getExportCsvUrl({
    status: statusFilter,
    priority: priorityFilter,
    risk_level: riskFilter,
    destination: destinationFilter || undefined,
    include_demo: includeDemo,
  });

  return (
    <div className="space-y-5">
      {/* Factual disclaimer */}
      <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 shadow-xs">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
        <span>
          DeliveryPulse calculates route-based delivery estimates using Google Maps Routes API and Open-Meteo weather. It does not provide live driver GPS telemetry.
        </span>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-700"
            >
              <option value="All">All statuses</option>
              <option value="Draft">Draft</option>
              <option value="Pending Analysis">Pending Analysis</option>
              <option value="Monitored">Monitored</option>
              <option value="In Transit">In Transit</option>
              <option value="Delayed">Delayed</option>
              <option value="Completed">Completed</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Priority</label>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-700"
            >
              <option value="All">All priorities</option>
              <option value="Express">Express</option>
              <option value="High">High</option>
              <option value="Standard">Standard</option>
              <option value="Low">Low</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Risk category</label>
            <select
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value)}
              className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-700"
            >
              <option value="All">All categories</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
              <option value="Unanalyzed">Unanalyzed</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Destination</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={destinationFilter}
                onChange={(e) => setDestinationFilter(e.target.value)}
                placeholder="Filter city..."
                className="h-9 w-44 rounded-md border border-slate-300 bg-white pl-8 pr-2.5 text-sm text-slate-900 placeholder:text-slate-400"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Sort by</label>
            <div className="flex gap-1.5">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-700"
              >
                <option value="risk_score">Risk score</option>
                <option value="estimated_arrival_at">Estimated arrival</option>
                <option value="planned_delivery_at">Delivery deadline</option>
                <option value="distance_meters">Distance</option>
              </select>
              <select
                value={sortDir}
                onChange={(e) => setSortDir(e.target.value as 'asc' | 'desc')}
                className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-700"
              >
                <option value="desc">Desc</option>
                <option value="asc">Asc</option>
              </select>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={includeDemo}
              onChange={(e) => setIncludeDemo(e.target.checked)}
              className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            Include demo
          </label>
          <a
            href={exportUrl}
            download
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5 text-slate-500" />
            Export CSV
          </a>
        </div>
      </div>

      {error ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="h-64 animate-pulse rounded-lg border border-slate-200 bg-white" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="No shipments match the current filters"
          description="Clear or relax one of the filter criteria above, or create shipments and run route analyses to populate the operations queue."
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Shipment</th>
                  <th className="px-3 py-2.5">Lane</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Priority</th>
                  <th className="px-3 py-2.5">Dist.</th>
                  <th className="px-3 py-2.5">Duration</th>
                  <th className="px-3 py-2.5">Deadline / ETA</th>
                  <th className="px-3 py-2.5">Buffer</th>
                  <th className="px-3 py-2.5">Risk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => setDrawerId(s.id)}
                    className="cursor-pointer transition-colors hover:bg-slate-50"
                  >
                    <td className="whitespace-nowrap px-3 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-medium text-slate-900 tabular-nums">
                          {s.shipment_code}
                        </span>
                        {s.is_demo ? <DemoBadge /> : null}
                      </div>
                    </td>
                    <td className="max-w-[190px] px-3 py-3">
                      <div className="truncate text-xs font-medium text-slate-800">{s.origin}</div>
                      <div className="truncate text-[11px] text-slate-500">→ {s.destination}</div>
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge status={s.status} />
                    </td>
                    <td className="px-3 py-3">
                      <PriorityBadge priority={s.priority} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-700 tabular-nums">
                      {formatDistance(s.distance_km)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-700 tabular-nums">
                      {formatDuration(s.duration_seconds)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-[11px] text-slate-600 tabular-nums">
                      <div>Due: {formatDateTime(s.planned_delivery_at)}</div>
                      <div className="text-slate-400">ETA: {formatDateTime(s.estimated_arrival_at)}</div>
                    </td>
                    <td
                      className={`whitespace-nowrap px-3 py-3 text-xs font-medium tabular-nums ${
                        s.buffer_minutes === null
                          ? 'text-slate-400'
                          : s.buffer_minutes < 0
                          ? 'text-red-600'
                          : s.buffer_minutes <= 30
                          ? 'text-amber-600'
                          : 'text-emerald-700'
                      }`}
                    >
                      {formatMinutes(s.buffer_minutes)}
                    </td>
                    <td className="px-3 py-3">
                      <RiskBadge level={s.risk_level} score={s.risk_score} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-200 bg-slate-50/60 px-4 py-2 text-xs text-slate-500 tabular-nums">
            Showing {items.length} shipment{items.length === 1 ? '' : 's'}. Click any row to inspect details, update status, or record actual delivery.
          </div>
        </div>
      )}

      <ShipmentDrawer
        shipmentId={drawerId}
        onClose={() => setDrawerId(null)}
        onEdit={(s) => {
          setDrawerId(null);
          setEditTarget(s);
          setModalOpen(true);
        }}
        onChanged={fetchItems}
      />

      <ShipmentModal
        open={modalOpen}
        shipment={editTarget}
        browserApiKey={config?.google_browser_api_key || ''}
        onClose={() => setModalOpen(false)}
        onSaved={fetchItems}
      />
    </div>
  );
}
