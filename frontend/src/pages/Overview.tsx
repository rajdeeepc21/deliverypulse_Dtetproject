import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  Eye,
  Package,
  Plus,
  Route,
  Upload,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime, formatDistance } from '../lib/format';
import { DemoBadge, PriorityBadge, RiskBadge, StatusBadge } from '../components/Badges';
import { EmptyState } from '../components/EmptyState';
import { ShipmentDrawer } from '../components/ShipmentDrawer';
import { ShipmentModal } from '../components/ShipmentModal';
import type { OverviewResponse, PublicConfig, Shipment } from '../types';

export function Overview({ config }: { config: PublicConfig | null }) {
  const navigate = useNavigate();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Shipment | null>(null);
  const [drawerId, setDrawerId] = useState<number | null>(null);
  const [loadingDemo, setLoadingDemo] = useState(false);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getOverview();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load overview data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  async function handleLoadDemo() {
    setLoadingDemo(true);
    try {
      await api.loadDemoShipments();
      await fetchOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load demonstration records.');
    } finally {
      setLoadingDemo(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg border border-slate-200 bg-white" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-lg border border-slate-200 bg-white" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {error}
      </div>
    );
  }

  const counts = data?.counts || {
    total: 0,
    monitored: 0,
    attention: 0,
    high_risk: 0,
    completed: 0,
    pending_analysis: 0,
    demo_records: 0,
  };

  return (
    <div className="space-y-6">
      {/* Page action row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-slate-600">
            All metrics below are aggregated directly from records saved in SQLite.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/route-analysis')}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Route className="h-4 w-4 text-slate-500" />
            Analyze route
          </button>
          <button
            type="button"
            onClick={() => {
              setEditTarget(null);
              setCreateOpen(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-700 px-3.5 text-sm font-medium text-white hover:bg-blue-800"
          >
            <Plus className="h-4 w-4" />
            New shipment
          </button>
        </div>
      </div>

      {/* Notice if demo records are present */}
      {counts.demo_records > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <Database className="h-3.5 w-3.5 text-amber-700" />
            <span>
              Database currently includes <strong>{counts.demo_records}</strong> clearly labelled
              demonstration record(s). No route distances or weather readings are fabricated.
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate('/shipments')}
            className="font-medium text-amber-800 underline hover:text-amber-950"
          >
            Manage records
          </button>
        </div>
      ) : null}

      {/* Core KPI strip (4 restrained cards) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total shipments</span>
            <Package className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2.5 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {counts.total}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {counts.pending_analysis > 0
              ? `${counts.pending_analysis} awaiting route analysis`
              : counts.total === 0
              ? 'No shipments recorded yet'
              : 'All active records analyzed'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Currently monitored</span>
            <Eye className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2.5 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {counts.monitored}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Analyzed or active in transit
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Requiring attention</span>
            <AlertTriangle
              className={`h-4 w-4 ${counts.attention > 0 ? 'text-amber-500' : 'text-slate-400'}`}
            />
          </div>
          <div className="mt-2.5 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {counts.attention}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {counts.high_risk > 0
              ? `${counts.high_risk} classified high risk`
              : 'Medium/high risk or delayed'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Completed</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2.5 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {counts.completed}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Marked delivered in database
          </div>
        </div>
      </div>

      {/* Empty state on first-time install */}
      {counts.total === 0 ? (
        <EmptyState
          icon={Package}
          title="No shipments recorded yet"
          description="Create your first delivery shipment, import a CSV batch, or optionally load a clearly labelled demonstration dataset to explore DeliveryPulse workflows."
          actions={
            <>
              <button
                type="button"
                onClick={() => {
                  setEditTarget(null);
                  setCreateOpen(true);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-700 px-4 text-sm font-medium text-white hover:bg-blue-800"
              >
                <Plus className="h-4 w-4" />
                Add first shipment
              </button>
              <button
                type="button"
                onClick={() => navigate('/shipments')}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <Upload className="h-4 w-4" />
                Import CSV
              </button>
              <button
                type="button"
                disabled={loadingDemo}
                onClick={handleLoadDemo}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <Database className="h-4 w-4" />
                {loadingDemo ? 'Loading...' : 'Load demo records'}
              </button>
            </>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          {/* Recent shipments table */}
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs xl:col-span-2">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <h2 className="text-sm font-semibold text-slate-900">Recent shipments</h2>
              <button
                type="button"
                onClick={() => navigate('/shipments')}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800"
              >
                View all
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Shipment ID</th>
                    <th className="px-4 py-2.5">Route</th>
                    <th className="px-4 py-2.5">Distance</th>
                    <th className="px-4 py-2.5">Priority</th>
                    <th className="px-4 py-2.5">Deadline</th>
                    <th className="px-4 py-2.5">Est. arrival</th>
                    <th className="px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data?.recent_shipments.map((s) => (
                    <tr
                      key={s.id}
                      onClick={() => setDrawerId(s.id)}
                      className="cursor-pointer transition-colors hover:bg-slate-50"
                    >
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-slate-900 tabular-nums">
                            {s.shipment_code}
                          </span>
                          {s.is_demo ? <DemoBadge /> : null}
                        </div>
                      </td>
                      <td className="max-w-[210px] px-4 py-3">
                        <div className="truncate text-slate-800">{s.origin}</div>
                        <div className="truncate text-xs text-slate-500">→ {s.destination}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-700 tabular-nums">
                        {formatDistance(s.distance_km)}
                      </td>
                      <td className="px-4 py-3">
                        <PriorityBadge priority={s.priority} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600 tabular-nums">
                        {formatDateTime(s.planned_delivery_at)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600 tabular-nums">
                        {formatDateTime(s.estimated_arrival_at)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <StatusBadge status={s.status} />
                          {s.risk_level ? <RiskBadge level={s.risk_level} /> : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Recent activity log */}
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
            <div className="border-b border-slate-200 px-4 py-3">
              <h2 className="text-sm font-semibold text-slate-900">Recent activity</h2>
            </div>
            {data && data.recent_activity.length > 0 ? (
              <ul className="divide-y divide-slate-100">
                {data.recent_activity.map((item) => (
                  <li key={item.id} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs leading-relaxed text-slate-700">{item.summary}</p>
                      {item.is_demo ? <DemoBadge /> : null}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
                      {formatDateTime(item.created_at)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="px-4 py-10 text-center text-xs text-slate-500">
                No activity recorded yet.
              </div>
            )}
          </div>
        </div>
      )}

      <ShipmentModal
        open={createOpen}
        shipment={editTarget}
        browserApiKey={config?.google_browser_api_key || ''}
        onClose={() => setCreateOpen(false)}
        onSaved={() => fetchOverview()}
      />

      <ShipmentDrawer
        shipmentId={drawerId}
        onClose={() => setDrawerId(null)}
        onEdit={(s) => {
          setDrawerId(null);
          setEditTarget(s);
          setCreateOpen(true);
        }}
        onChanged={() => fetchOverview()}
      />
    </div>
  );
}
