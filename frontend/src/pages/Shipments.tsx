import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Download,
  Navigation,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { formatDateTime, formatDistance, formatDuration } from '../lib/format';
import { DemoBadge, PriorityBadge, RiskBadge, StatusBadge } from '../components/Badges';
import { EmptyState } from '../components/EmptyState';
import { ShipmentDrawer } from '../components/ShipmentDrawer';
import { ShipmentModal } from '../components/ShipmentModal';
import type { CsvImportResult, PublicConfig, Shipment } from '../types';

export function Shipments({ config }: { config: PublicConfig | null }) {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [items, setItems] = useState<Shipment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [includeDemo, setIncludeDemo] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Shipment | null>(null);
  const [drawerId, setDrawerId] = useState<number | null>(null);

  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<CsvImportResult | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);

  const fetchShipments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listShipments({
        search: search || undefined,
        status: statusFilter !== 'All' ? statusFilter : undefined,
        include_demo: includeDemo,
        sort_by: 'updated_at',
        sort_dir: 'desc',
      });
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load shipments.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, includeDemo]);

  useEffect(() => {
    const timer = setTimeout(fetchShipments, 180);
    return () => clearTimeout(timer);
  }, [fetchShipments]);

  const demoCount = items.filter((s) => s.is_demo).length;

  async function handleCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setImportResult(null);
    setError(null);
    try {
      const result = await api.importShipmentsCsv(file);
      setImportResult(result);
      await fetchShipments();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'CSV import failed.');
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleLoadDemo() {
    setDemoBusy(true);
    setError(null);
    try {
      await api.loadDemoShipments();
      await fetchShipments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load demonstration data.');
    } finally {
      setDemoBusy(false);
    }
  }

  async function handleClearDemo() {
    if (!window.confirm('Remove all demonstration shipment records and their analyses?')) return;
    setDemoBusy(true);
    setError(null);
    try {
      await api.clearDemoShipments();
      await fetchShipments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove demonstration records.');
    } finally {
      setDemoBusy(false);
    }
  }

  async function handleDelete(s: Shipment) {
    if (!window.confirm(`Delete shipment ${s.shipment_code}?`)) return;
    try {
      await api.deleteShipment(s.id);
      await fetchShipments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ID, city, or reference..."
              className="h-9 w-64 rounded-md border border-slate-300 bg-white pl-8 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            />
          </div>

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

          <label className="ml-1 inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={includeDemo}
              onChange={(e) => setIncludeDemo(e.target.checked)}
              className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            Show demo records
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={api.getCsvTemplateUrl()}
            download
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5 text-slate-500" />
            CSV template
          </a>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={handleCsvUpload}
          />
          <button
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <Upload className="h-3.5 w-3.5 text-slate-500" />
            {importing ? 'Importing...' : 'Import CSV'}
          </button>

          {demoCount > 0 ? (
            <button
              type="button"
              disabled={demoBusy}
              onClick={handleClearDemo}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-60"
            >
              Clear demo data
            </button>
          ) : (
            <button
              type="button"
              disabled={demoBusy}
              onClick={handleLoadDemo}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              <Database className="h-3.5 w-3.5 text-slate-500" />
              Load demo data
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setEditTarget(null);
              setModalOpen(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-700 px-3.5 text-sm font-medium text-white hover:bg-blue-800"
          >
            <Plus className="h-4 w-4" />
            New shipment
          </button>
        </div>
      </div>

      {/* Feedback banners */}
      {error ? (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {importResult ? (
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              Imported {importResult.imported_count} shipment(s)
              {importResult.error_count > 0 ? (
                <span className="text-amber-700">
                  · {importResult.error_count} row(s) rejected
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setImportResult(null)}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Dismiss
            </button>
          </div>
          {importResult.errors.length > 0 ? (
            <ul className="mt-2.5 max-h-36 space-y-1 overflow-y-auto rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {importResult.errors.map((err, i) => (
                <li key={i}>
                  <strong className="tabular-nums">Row {err.row}:</strong> {err.message}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {/* Table */}
      {loading ? (
        <div className="h-64 animate-pulse rounded-lg border border-slate-200 bg-white" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Package}
          title={search || statusFilter !== 'All' ? 'No matching shipments' : 'No shipments in database'}
          description={
            search || statusFilter !== 'All'
              ? 'Adjust your search query or status filter to view records.'
              : 'Create a shipment manually, upload a CSV file using the template, or load clearly labelled demonstration records.'
          }
          actions={
            !search && statusFilter === 'All' ? (
              <button
                type="button"
                onClick={() => {
                  setEditTarget(null);
                  setModalOpen(true);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-700 px-4 text-sm font-medium text-white hover:bg-blue-800"
              >
                <Plus className="h-4 w-4" />
                Create shipment
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Shipment ID</th>
                  <th className="px-4 py-2.5">Origin / Destination</th>
                  <th className="px-4 py-2.5">Priority</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Planned delivery</th>
                  <th className="px-4 py-2.5">Route metrics</th>
                  <th className="px-4 py-2.5">Risk</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((s) => (
                  <tr key={s.id} className="transition-colors hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setDrawerId(s.id)}
                        className="flex items-center gap-1.5 text-left font-medium text-blue-700 hover:underline tabular-nums"
                      >
                        {s.shipment_code}
                        {s.is_demo ? <DemoBadge /> : null}
                      </button>
                      {s.customer_ref ? (
                        <div className="mt-0.5 text-[11px] text-slate-400">{s.customer_ref}</div>
                      ) : null}
                    </td>
                    <td className="max-w-[240px] px-4 py-3">
                      <div className="truncate font-medium text-slate-800">{s.origin}</div>
                      <div className="truncate text-xs text-slate-500">→ {s.destination}</div>
                    </td>
                    <td className="px-4 py-3">
                      <PriorityBadge priority={s.priority} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={s.status} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600 tabular-nums">
                      {formatDateTime(s.planned_delivery_at)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs tabular-nums">
                      {s.distance_km !== null ? (
                        <div>
                          <div className="font-medium text-slate-800">{formatDistance(s.distance_km)}</div>
                          <div className="text-slate-500">{formatDuration(s.duration_seconds)}</div>
                        </div>
                      ) : (
                        <span className="text-slate-400">Not analyzed</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <RiskBadge level={s.risk_level} score={s.risk_score} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => navigate(`/route-analysis?shipmentId=${s.id}`)}
                          title="Analyze route"
                          className="rounded-md p-1.5 text-slate-500 hover:bg-blue-50 hover:text-blue-700"
                        >
                          <Navigation className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditTarget(s);
                            setModalOpen(true);
                          }}
                          title="Edit shipment"
                          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(s)}
                          title="Delete shipment"
                          className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/60 px-4 py-2 text-xs text-slate-500">
            <span className="tabular-nums">
              {items.length} record{items.length === 1 ? '' : 's'} shown
              {demoCount > 0 ? ` (${demoCount} demonstration)` : ''}
            </span>
            <span>User-entered records are stored permanently in SQLite</span>
          </div>
        </div>
      )}

      <ShipmentModal
        open={modalOpen}
        shipment={editTarget}
        browserApiKey={config?.google_browser_api_key || ''}
        onClose={() => setModalOpen(false)}
        onSaved={() => fetchShipments()}
      />

      <ShipmentDrawer
        shipmentId={drawerId}
        onClose={() => setDrawerId(null)}
        onEdit={(s) => {
          setDrawerId(null);
          setEditTarget(s);
          setModalOpen(true);
        }}
        onChanged={() => fetchShipments()}
      />
    </div>
  );
}
