import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Database,
  Info,
  Plus,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDistance, formatMinutes, formatTravelModeShort } from '../lib/format';
import { EmptyState } from '../components/EmptyState';
import { RiskBadge } from '../components/Badges';
import type {
  AnalyticsInsight,
  AnalyticsResponse,
  AnalyticsScope,
  CorridorScatterPoint,
  RiskLevel,
} from '../types';

const PALETTE = {
  indigo: '#4f46e5',
  indigoLight: '#818cf8',
  emerald: '#10b981',
  amber: '#f59e0b',
  rose: '#e11d48',
  slate: '#64748b',
  slateLight: '#cbd5e1',
  grid: '#e2e8f0',
};

const RISK_FILL: Record<string, string> = {
  Low: PALETTE.emerald,
  Medium: PALETTE.amber,
  High: PALETTE.rose,
  Unanalyzed: PALETTE.slateLight,
};

const STATUS_COLORS = [
  '#4f46e5',
  '#10b981',
  '#f59e0b',
  '#e11d48',
  '#64748b',
  '#0ea5e9',
  '#94a3b8',
];

const BUFFER_BUCKET_COLORS: Record<string, string> = {
  '< 0 min (Late)': '#e11d48',
  '0–30 min (Critical)': '#f59e0b',
  '31–60 min (Tight)': '#fbbf24',
  '61–120 min (Moderate)': '#6366f1',
  '> 120 min (Safe)': '#10b981',
  'No deadline': '#cbd5e1',
};

const BUFFER_SHORT_LABELS: Record<string, string> = {
  '< 0 min (Late)': '<0m Late',
  '0–30 min (Critical)': '0–30m',
  '31–60 min (Tight)': '31–60m',
  '61–120 min (Moderate)': '61–120m',
  '> 120 min (Safe)': '>120m',
  'No deadline': 'No SLA',
};

function TooltipCard({
  title,
  rows,
}: {
  title?: string;
  rows: { label: string; value: string; color?: string }[];
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs text-slate-700 shadow-lg backdrop-blur-sm">
      {title ? <div className="mb-1.5 font-semibold text-slate-900">{title}</div> : null}
      <div className="space-y-1">
        {rows.map((r, i) => (
          <div key={i} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-500">
              {r.color ? (
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: r.color }} />
              ) : null}
              {r.label}
            </span>
            <span className="font-medium text-slate-900 tabular-nums">{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ChartEmpty({ message }: { message: string }) {
  return (
    <div className="flex h-60 flex-col items-center justify-center rounded-md border border-dashed border-slate-200 bg-slate-50/70 px-6 text-center text-xs text-slate-500">
      <Clock className="mb-2 h-5 w-5 text-slate-400" />
      {message}
    </div>
  );
}

function riskBandFromScore(score: number | null): RiskLevel | null {
  if (score === null) return null;
  if (score >= 65) return 'High';
  if (score >= 35) return 'Medium';
  return 'Low';
}

function InsightPill({ item }: { item: AnalyticsInsight }) {
  const styles =
    item.tone === 'warning'
      ? 'border-amber-200 bg-amber-50/80 text-amber-900'
      : item.tone === 'positive'
      ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900'
      : 'border-indigo-200 bg-indigo-50/70 text-indigo-900';
  const Icon =
    item.tone === 'warning'
      ? AlertTriangle
      : item.tone === 'positive'
      ? CheckCircle2
      : Info;

  return (
    <div className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs leading-relaxed ${styles}`}>
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-85" />
      <span>{item.text}</span>
    </div>
  );
}

export function Analytics() {
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [includeDemo, setIncludeDemo] = useState(true);
  const [scope, setScope] = useState<AnalyticsScope>('all');
  const [priority, setPriority] = useState<string>('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getAnalytics(includeDemo, { priority, scope })
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [includeDemo, scope, priority]);

  const scatterByRisk = useMemo(() => {
    const pts = data?.corridor_scatter_points || [];
    return {
      Low: pts.filter((p) => p.risk_level === 'Low'),
      Medium: pts.filter((p) => p.risk_level === 'Medium'),
      High: pts.filter((p) => p.risk_level === 'High'),
    };
  }, [data]);

  const bufferChartData = useMemo(
    () =>
      (Array.isArray(data?.buffer_bins) ? data.buffer_bins : []).map((b) => ({
        ...b,
        shortLabel: BUFFER_SHORT_LABELS[b.label] || b.label,
      })),
    [data]
  );

  const insights = Array.isArray(data?.insights) ? data.insights : [];
  const riskDrivers = Array.isArray(data?.risk_driver_breakdown) ? data.risk_driver_breakdown : [];
  const priorityRiskMatrix = Array.isArray(data?.priority_risk_matrix) ? data.priority_risk_matrix : [];
  const weatherImpact = Array.isArray(data?.weather_impact) ? data.weather_impact : [];
  const scatterPoints = Array.isArray(data?.corridor_scatter_points) ? data.corridor_scatter_points : [];
  const corridorLeaderboard = Array.isArray(data?.corridor_leaderboard) ? data.corridor_leaderboard : [];
  const byStatus = Array.isArray(data?.by_status) ? data.by_status : [];
  const volumeByMonth = Array.isArray(data?.volume_by_month) ? data.volume_by_month : [];
  const distanceDistribution = Array.isArray(data?.distance_distribution) ? data.distance_distribution : [];
  const durationByMode = Array.isArray(data?.duration_by_mode) ? data.duration_by_mode : [];
  const isBackendStale = Boolean(
    data &&
      (!data.summary_kpis ||
        !Array.isArray(data.risk_driver_breakdown) ||
        !Array.isArray(data.priority_risk_matrix) ||
        !Array.isArray(data.buffer_bins) ||
        !Array.isArray(data.weather_impact) ||
        !Array.isArray(data.corridor_scatter_points) ||
        !Array.isArray(data.corridor_leaderboard) ||
        !Array.isArray(data.insights))
  );

  const unanalyzedCount = bufferChartData[0]?.unanalyzed_count ?? 0;

  const filterBar = (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-xs">
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 text-xs font-medium">
          {(['all', 'active', 'completed'] as AnalyticsScope[]).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => setScope(opt)}
              className={`rounded px-2.5 py-1 capitalize transition-colors ${
                scope === opt
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {opt}
            </button>
          ))}
        </div>

        <select
          value={priority}
          onChange={(e) => setPriority(e.target.value)}
          aria-label="Filter analytics by priority"
          className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700"
        >
          <option value="All">All priorities</option>
          <option value="Express">Express</option>
          <option value="High">High</option>
          <option value="Standard">Standard</option>
          <option value="Low">Low</option>
        </select>

        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={includeDemo}
            onChange={(e) => setIncludeDemo(e.target.checked)}
            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
          Show demo records
        </label>
      </div>

      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600">
        <Database className="h-3 w-3 text-emerald-600" />
        Live SQLite metrics · no synthetic data
      </span>
    </div>
  );

  if (loading) {
    return (
      <div className="space-y-5">
        {filterBar}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg border border-slate-200 bg-white" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="h-72 animate-pulse rounded-lg border border-slate-200 bg-white" />
          <div className="h-72 animate-pulse rounded-lg border border-slate-200 bg-white" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-4">
        {filterBar}
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      </div>
    );
  }

  if (!data || data.total_shipments === 0) {
    const isFiltered = scope !== 'all' || priority !== 'All' || !includeDemo;
    return (
      <div className="space-y-5">
        {filterBar}
        <EmptyState
          icon={BarChart3}
          title={isFiltered ? 'No shipments match these analytics filters' : 'Insufficient data for reporting'}
          description={
            isFiltered
              ? 'Relax the Scope, Priority, or Demo toggle above to inspect stored records.'
              : 'Business Analytics is computed strictly from stored shipment records and completed route analyses. Add shipments or import a CSV to populate this dashboard.'
          }
          actions={
            isFiltered ? (
              <button
                type="button"
                onClick={() => {
                  setScope('all');
                  setPriority('All');
                  setIncludeDemo(true);
                }}
                className="inline-flex h-9 items-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Reset filters
              </button>
            ) : (
              <Link
                to="/shipments"
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-700 px-4 text-sm font-medium text-white hover:bg-blue-800"
              >
                <Plus className="h-4 w-4" />
                Go to Shipments
              </Link>
            )
          }
        />
      </div>
    );
  }

  const kpi = data.summary_kpis ?? {
    active_shipments: 0,
    analyzed_coverage_pct: null,
    at_risk_active_count: 0,
    at_risk_pct: null,
    avg_risk_score: null,
    avg_traffic_delay_minutes: null,
    avg_traffic_delay_pct: null,
    avg_buffer_minutes: null,
    negative_buffer_count: 0,
    missing_deadline_count: 0,
  };
  const perf = data.delivery_performance ?? {
    available: false,
    completed_with_timestamps: 0,
    on_time_count: null,
    delayed_count: null,
    on_time_rate_pct: null,
    avg_variance_minutes: null,
  };
  const avgBand = riskBandFromScore(kpi.avg_risk_score ?? null);

  return (
    <div className="space-y-5">
      {/* Header + Filter Bar */}
      {filterBar}

      {isBackendStale ? (
        <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
          Analytics backend is missing upgraded fields — restart the FastAPI server.
        </div>
      ) : null}

      {data.contains_demo_data ? (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          <Database className="h-3.5 w-3.5 shrink-0 text-amber-700" />
          Report includes demonstration records. Toggle off “Show demo records” above to view user-entered shipments only.
        </div>
      ) : null}

      {/* Deterministic Insights Strip */}
      {insights.length > 0 ? (
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {insights.map((ins, i) => (
            <InsightPill key={i} item={ins} />
          ))}
        </div>
      ) : null}

      {/* Row 1 — 5 Enhanced KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-[11px] font-medium text-slate-500">Total & analyzed coverage</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 tabular-nums">
              {data.total_shipments}
            </span>
            <span className="text-xs font-medium text-indigo-600 tabular-nums">
              {kpi.analyzed_coverage_pct !== null ? `${kpi.analyzed_coverage_pct}%` : '—'}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {data.analyzed_shipments} analyzed · {kpi.active_shipments} active
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-[11px] font-medium text-slate-500">Active SLA exposure</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-2xl font-semibold tabular-nums ${
                kpi.at_risk_active_count > 0 ? 'text-rose-600' : 'text-slate-900'
              }`}
            >
              {kpi.at_risk_active_count}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {kpi.at_risk_pct !== null ? `${kpi.at_risk_pct}% of active` : '—'}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Medium or High risk active orders
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-[11px] font-medium text-slate-500">Avg traffic delay</div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-semibold text-slate-900 tabular-nums">
              {kpi.avg_traffic_delay_minutes !== null
                ? `+${kpi.avg_traffic_delay_minutes.toFixed(0)}m`
                : '—'}
            </span>
            {kpi.avg_traffic_delay_pct !== null ? (
              <span className="text-xs font-medium text-amber-600 tabular-nums">
                +{kpi.avg_traffic_delay_pct.toFixed(1)}%
              </span>
            ) : null}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            vs free-flow static duration
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-[11px] font-medium text-slate-500">Avg SLA buffer</div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
            {kpi.avg_buffer_minutes !== null ? formatMinutes(kpi.avg_buffer_minutes) : '—'}
          </div>
          <div className="mt-1 text-[11px] tabular-nums">
            {kpi.negative_buffer_count > 0 ? (
              <span className="font-medium text-rose-600">
                {kpi.negative_buffer_count} negative buffer
              </span>
            ) : (
              <span className="text-slate-500">
                {kpi.missing_deadline_count} missing deadline
              </span>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-[11px] font-medium text-slate-500">Avg risk score</div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-2xl font-semibold text-slate-900 tabular-nums">
              {kpi.avg_risk_score !== null ? kpi.avg_risk_score.toFixed(1) : '—'}
            </span>
            {avgBand ? <RiskBadge level={avgBand} /> : null}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            Avg dist: {data.avg_distance_km !== null ? formatDistance(data.avg_distance_km) : '—'}
          </div>
        </div>
      </div>

      {/* Row 2 — Actual Delivery Performance (preserves strict timestamp gating rule) */}
      <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Actual delivery performance</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Computed only when shipments record both planned delivery deadline and actual delivery timestamp
            </p>
          </div>
          {!perf.available ? (
            <Link
              to="/operations"
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
            >
              Record timestamps in Operations
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          ) : null}
        </div>
        {perf.available ? (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-medium text-slate-500">On-time rate</div>
              <div className="mt-1 text-xl font-semibold text-slate-900 tabular-nums">
                {perf.on_time_rate_pct !== null ? `${perf.on_time_rate_pct}%` : '—'}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {perf.completed_with_timestamps} verified shipment(s)
              </div>
            </div>
            <div className="rounded-md border border-emerald-200 bg-emerald-50/70 p-3">
              <div className="text-[11px] font-medium text-emerald-700">On time</div>
              <div className="mt-1 text-xl font-semibold text-emerald-900 tabular-nums">
                {perf.on_time_count}
              </div>
            </div>
            <div className="rounded-md border border-rose-200 bg-rose-50/70 p-3">
              <div className="text-[11px] font-medium text-rose-700">Delayed</div>
              <div className="mt-1 text-xl font-semibold text-rose-900 tabular-nums">
                {perf.delayed_count}
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-medium text-slate-500">Avg. variance</div>
              <div className="mt-1 text-xl font-semibold text-slate-900 tabular-nums">
                {formatMinutes(perf.avg_variance_minutes)}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-3 rounded-md border border-dashed border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-500">
            Delivery success rates and delay percentages are withheld because no filtered shipments have both planned and actual delivery timestamps recorded.
          </div>
        )}
      </div>

      {/* Row 3 — Root-Cause & SLA Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Risk Driver Attribution */}
        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900">Risk driver attribution</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Average rule-based points contributed per analyzed shipment (baseline shown in slate)
          </p>
          {riskDrivers.length > 0 ? (
            <div className="mt-4 h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={riskDrivers}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 10, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={PALETTE.grid} horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="factor"
                    width={132}
                    tick={{ fill: '#334155', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#f8fafc' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const d = payload[0].payload;
                      return (
                        <TooltipCard
                          title={d.factor}
                          rows={[
                            { label: 'Avg points', value: `${d.avg_points >= 0 ? '+' : ''}${d.avg_points}` },
                            { label: 'Total points', value: `${d.total_points}` },
                            { label: 'Max single', value: `${d.max_points}` },
                            { label: 'Shipments impacted', value: `${d.shipments_impacted}` },
                          ]}
                        />
                      );
                    }}
                  />
                  <Bar dataKey="avg_points" radius={[0, 4, 4, 0]} maxBarSize={22}>
                    {riskDrivers.map((entry) => (
                      <Cell
                        key={entry.factor}
                        fill={
                          entry.is_baseline
                            ? '#94a3b8'
                            : entry.avg_points >= 10
                            ? PALETTE.rose
                            : entry.avg_points >= 4
                            ? PALETTE.amber
                            : PALETTE.indigo
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="mt-4">
              <ChartEmpty message="No analyzed route factors available in the current filter." />
            </div>
          )}
        </div>

        {/* Priority × Risk Exposure */}
        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900">Priority × Risk exposure</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Stacked shipment counts across SLA priorities and risk classifications
          </p>
          <div className="mt-4 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={priorityRiskMatrix}
                margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={PALETTE.grid} vertical={false} />
                <XAxis
                  dataKey="priority"
                  tick={{ fill: '#334155', fontSize: 12 }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#f8fafc' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload;
                    return (
                      <TooltipCard
                        title={`${row.priority} priority (${row.total} total)`}
                        rows={[
                          { label: 'Low', value: String(row.low), color: RISK_FILL.Low },
                          { label: 'Medium', value: String(row.medium), color: RISK_FILL.Medium },
                          { label: 'High', value: String(row.high), color: RISK_FILL.High },
                          { label: 'Unanalyzed', value: String(row.unanalyzed), color: RISK_FILL.Unanalyzed },
                          {
                            label: 'Avg risk score',
                            value: row.avg_risk_score !== null ? String(row.avg_risk_score) : '—',
                          },
                        ]}
                      />
                    );
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
                <Bar dataKey="low" name="Low" stackId="a" fill={RISK_FILL.Low} maxBarSize={52} />
                <Bar dataKey="medium" name="Medium" stackId="a" fill={RISK_FILL.Medium} maxBarSize={52} />
                <Bar dataKey="high" name="High" stackId="a" fill={RISK_FILL.High} maxBarSize={52} />
                <Bar
                  dataKey="unanalyzed"
                  name="Unanalyzed"
                  stackId="a"
                  fill={RISK_FILL.Unanalyzed}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={52}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 4 — Congestion & Buffer Diagnostics */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Distance vs. Traffic Delay Scatter */}
        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900">Distance vs. traffic delay</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Up to 100 analyzed shipments; delay = traffic-aware duration minus free-flow duration
          </p>
          {scatterPoints.length > 0 ? (
            <div className="mt-4 h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 14, right: 18, left: -10, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={PALETTE.grid} />
                  <XAxis
                    type="number"
                    dataKey="distance_km"
                    name="Distance"
                    unit=" km"
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    type="number"
                    dataKey="traffic_delay_min"
                    name="Traffic delay"
                    unit="m"
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <ReferenceLine
                    y={15}
                    stroke={PALETTE.amber}
                    strokeDasharray="4 4"
                    label={{
                      value: 'Risk threshold (+15m)',
                      position: 'insideTopRight',
                      fill: '#b45309',
                      fontSize: 10,
                    }}
                  />
                  <Tooltip
                    cursor={{ strokeDasharray: '3 3' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload as CorridorScatterPoint;
                      return (
                        <TooltipCard
                          title={`${pt.shipment_code} · ${pt.origin} → ${pt.destination}`}
                          rows={[
                            { label: 'Mode', value: formatTravelModeShort(pt.travel_mode) },
                            { label: 'Distance', value: formatDistance(pt.distance_km) },
                            {
                              label: 'Traffic delay',
                              value: `+${pt.traffic_delay_min} min${pt.traffic_delay_pct !== null ? ` (+${pt.traffic_delay_pct}%)` : ''}`,
                            },
                            { label: 'Buffer', value: formatMinutes(pt.buffer_minutes) },
                            { label: 'Weather', value: pt.worst_weather },
                            {
                              label: 'Risk',
                              value: pt.risk_score !== null ? `${pt.risk_level} (${pt.risk_score}/100)` : '—',
                            },
                          ]}
                        />
                      );
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11, paddingTop: 6 }} />
                  <Scatter name="Low risk" data={scatterByRisk.Low} fill={RISK_FILL.Low} />
                  <Scatter name="Medium risk" data={scatterByRisk.Medium} fill={RISK_FILL.Medium} />
                  <Scatter name="High risk" data={scatterByRisk.High} fill={RISK_FILL.High} />
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="mt-4">
              <ChartEmpty message="No analyzed routes in this filter to plot distance vs. traffic delay." />
            </div>
          )}
        </div>

        {/* SLA Buffer Distribution */}
        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900">SLA buffer distribution</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Analyzed shipments grouped by exact risk-engine thresholds
            {unanalyzedCount > 0 ? ` · ${unanalyzedCount} unanalyzed excluded` : ''}
          </p>
          {data.analyzed_shipments > 0 ? (
            <div className="mt-4 h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={bufferChartData}
                  margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={PALETTE.grid} vertical={false} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fill: '#475569', fontSize: 11 }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#f8fafc' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const b = payload[0].payload;
                      return (
                        <TooltipCard
                          title={b.label}
                          rows={[
                            { label: 'Analyzed shipments', value: String(b.analyzed_only_count) },
                            { label: 'Unanalyzed (separate)', value: String(b.unanalyzed_count) },
                          ]}
                        />
                      );
                    }}
                  />
                  <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={46}>
                    {bufferChartData.map((entry) => (
                      <Cell
                        key={entry.label}
                        fill={BUFFER_BUCKET_COLORS[entry.label] || PALETTE.slate}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="mt-4">
              <ChartEmpty message="No analyzed shipments yet. Run Route Analysis to compute SLA buffers." />
            </div>
          )}
        </div>
      </div>

      {/* Row 5 — Weather Impact & Top Corridors Leaderboard */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5">
          <h3 className="text-sm font-semibold text-slate-900">Corridor weather impact</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Average risk score grouped by worst condition across origin, midpoint, and destination
          </p>
          {weatherImpact.length > 0 ? (
            <>
              <div className="mt-4 h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={weatherImpact}
                    margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={PALETTE.grid} vertical={false} />
                    <XAxis
                      dataKey="condition"
                      tick={{ fill: '#475569', fontSize: 11 }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fill: '#64748b', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: '#f8fafc' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const w = payload[0].payload;
                        return (
                          <TooltipCard
                            title={w.condition}
                            rows={[
                              { label: 'Shipments', value: String(w.count) },
                              {
                                label: 'Avg risk score',
                                value: w.avg_risk_score !== null ? `${w.avg_risk_score}/100` : '—',
                              },
                              {
                                label: 'Avg traffic delay',
                                value:
                                  w.avg_traffic_delay_min !== null
                                    ? `+${w.avg_traffic_delay_min} min`
                                    : '—',
                              },
                              {
                                label: 'Avg distance',
                                value:
                                  w.avg_distance_km !== null
                                    ? formatDistance(w.avg_distance_km)
                                    : '—',
                              },
                            ]}
                          />
                        );
                      }}
                    />
                    <Bar dataKey="avg_risk_score" name="Avg risk" fill={PALETTE.indigo} radius={[4, 4, 0, 0]} maxBarSize={44} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-3 overflow-hidden rounded-md border border-slate-200">
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-500">
                    <tr>
                      <th className="px-3 py-1.5">Condition</th>
                      <th className="px-3 py-1.5 text-right">Runs</th>
                      <th className="px-3 py-1.5 text-right">Avg delay</th>
                      <th className="px-3 py-1.5 text-right">Avg risk</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {weatherImpact.map((w) => (
                      <tr key={w.condition}>
                        <td className="px-3 py-1.5 font-medium text-slate-800">{w.condition}</td>
                        <td className="px-3 py-1.5 text-right text-slate-600">{w.count}</td>
                        <td className="px-3 py-1.5 text-right text-slate-600">
                          {w.avg_traffic_delay_min !== null ? `+${w.avg_traffic_delay_min}m` : '—'}
                        </td>
                        <td className="px-3 py-1.5 text-right font-semibold text-slate-900">
                          {w.avg_risk_score !== null ? w.avg_risk_score : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="mt-4">
              <ChartEmpty message="No corridor weather readings available in the current filter." />
            </div>
          )}
        </div>

        {/* Highest-Risk Corridors Leaderboard */}
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Highest-risk corridors</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Top 10 origin–destination lanes ranked by average risk score and traffic delay
              </p>
            </div>
            <Link
              to="/operations"
              className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
            >
              Operations
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {corridorLeaderboard.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Lane</th>
                    <th className="px-2.5 py-2.5 text-right">Runs</th>
                    <th className="px-2.5 py-2.5 text-right">Dist.</th>
                    <th className="px-2.5 py-2.5 text-right">Transit / Free</th>
                    <th className="px-2.5 py-2.5 text-right">Delay</th>
                    <th className="px-2.5 py-2.5">Weather</th>
                    <th className="px-2.5 py-2.5 text-right">Worst buf.</th>
                    <th className="px-4 py-2.5">Avg risk</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {corridorLeaderboard.map((lane) => {
                    const barColor =
                      lane.avg_risk_score >= 65
                        ? PALETTE.rose
                        : lane.avg_risk_score >= 35
                        ? PALETTE.amber
                        : PALETTE.emerald;
                    return (
                      <tr key={`${lane.origin}::${lane.destination}`} className="hover:bg-slate-50">
                        <td className="max-w-[180px] px-4 py-2.5">
                          <div className="truncate font-medium text-slate-900">{lane.origin}</div>
                          <div className="truncate text-[11px] text-slate-500">→ {lane.destination}</div>
                        </td>
                        <td className="px-2.5 py-2.5 text-right text-slate-600">{lane.shipment_count}</td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-right text-slate-700">
                          {formatDistance(lane.avg_distance_km)}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-right text-slate-600">
                          {formatMinutes(lane.avg_duration_min)}
                          {lane.avg_static_duration_min !== null ? (
                            <span className="text-slate-400">
                              {' / '}
                              {formatMinutes(lane.avg_static_duration_min)}
                            </span>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium text-amber-700">
                          +{lane.avg_traffic_delay_min.toFixed(0)}m
                          {lane.avg_traffic_delay_pct !== null ? (
                            <span className="ml-1 text-[10px] text-slate-400">
                              (+{lane.avg_traffic_delay_pct}%)
                            </span>
                          ) : null}
                        </td>
                        <td className="px-2.5 py-2.5">
                          <span className="inline-flex rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                            {lane.dominant_weather}
                          </span>
                        </td>
                        <td
                          className={`whitespace-nowrap px-2.5 py-2.5 text-right font-medium ${
                            lane.worst_buffer_min === null
                              ? 'text-slate-400'
                              : lane.worst_buffer_min < 0
                              ? 'text-rose-600'
                              : lane.worst_buffer_min <= 30
                              ? 'text-amber-600'
                              : 'text-emerald-700'
                          }`}
                        >
                          {formatMinutes(lane.worst_buffer_min)}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.min(100, Math.max(4, lane.avg_risk_score))}%`,
                                  backgroundColor: barColor,
                                }}
                              />
                            </div>
                            <span className="font-semibold text-slate-900">{lane.avg_risk_score}</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-5">
              <ChartEmpty message="No analyzed corridors yet. Promote or analyze shipments to populate the leaderboard." />
            </div>
          )}
        </div>
      </div>

      {/* Row 6 — Upgraded Core Breakdowns */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Monthly Shipment Volume */}
        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900">Monthly shipment volume</h3>
          <p className="mt-0.5 text-xs text-slate-500">Created shipment records grouped by month</p>
          <div className="mt-4 h-60">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={volumeByMonth}
                margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="dpVolumeFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={PALETTE.indigo} stopOpacity={0.2} />
                    <stop offset="95%" stopColor={PALETTE.indigo} stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={PALETTE.grid} vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fill: '#475569', fontSize: 11 }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload;
                    return (
                      <TooltipCard
                        title={row.month}
                        rows={[{ label: 'Shipments', value: String(row.count), color: PALETTE.indigo }]}
                      />
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="count"
                  stroke={PALETTE.indigo}
                  strokeWidth={2}
                  fill="url(#dpVolumeFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Status Mix Donut */}
        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900">Status mix</h3>
          <p className="mt-0.5 text-xs text-slate-500">Current distribution across operational statuses</p>
          <div className="mt-4 flex h-60 flex-col items-center gap-4 sm:flex-row">
            <div className="relative h-52 w-52 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={byStatus}
                    dataKey="count"
                    nameKey="name"
                    innerRadius={56}
                    outerRadius={82}
                    paddingAngle={2}
                  >
                    {byStatus.map((entry, idx) => (
                      <Cell key={entry.name} fill={STATUS_COLORS[idx % STATUS_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0].payload;
                      const pct = ((row.count / data.total_shipments) * 100).toFixed(1);
                      return (
                        <TooltipCard
                          title={row.name}
                          rows={[
                            { label: 'Shipments', value: String(row.count) },
                            { label: 'Share', value: `${pct}%` },
                          ]}
                        />
                      );
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-semibold text-slate-900 tabular-nums">
                  {data.total_shipments}
                </span>
                <span className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                  total
                </span>
              </div>
            </div>
            <ul className="grid w-full flex-1 grid-cols-1 gap-1.5 text-xs">
              {byStatus.map((s, idx) => (
                <li key={s.name} className="flex items-center justify-between gap-2 rounded px-2 py-1 hover:bg-slate-50">
                  <span className="flex items-center gap-2 text-slate-700">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: STATUS_COLORS[idx % STATUS_COLORS.length] }}
                    />
                    {s.name}
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {s.count}{' '}
                    <span className="font-normal text-slate-400">
                      ({Math.round((s.count / data.total_shipments) * 100)}%)
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Distance Bins */}
        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900">Distance distribution</h3>
          <p className="mt-0.5 text-xs text-slate-500">Computed Google Routes distance bands (km)</p>
          {data.analyzed_shipments > 0 ? (
            <div className="mt-4 h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={distanceDistribution}
                  margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={PALETTE.grid} vertical={false} />
                  <XAxis
                    dataKey="range"
                    tick={{ fill: '#475569', fontSize: 11 }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#f8fafc' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0].payload;
                      return (
                        <TooltipCard
                          title={row.range}
                          rows={[{ label: 'Shipments', value: String(row.count), color: PALETTE.indigo }]}
                        />
                      );
                    }}
                  />
                  <Bar dataKey="count" fill={PALETTE.indigo} radius={[4, 4, 0, 0]} maxBarSize={48} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="mt-4">
              <ChartEmpty message="No route distance data yet. Analyze at least one shipment to populate this chart." />
            </div>
          )}
        </div>

        {/* Average Duration by Travel Mode */}
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
          <div className="border-b border-slate-200 px-5 py-4">
            <h3 className="text-sm font-semibold text-slate-900">Average duration by travel mode</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Mean estimated transit duration across analyzed shipments
            </p>
          </div>
          {durationByMode.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5">Travel mode</th>
                    <th className="px-5 py-2.5 text-right">Analyzed</th>
                    <th className="px-5 py-2.5 text-right">Average duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {durationByMode.map((row) => (
                    <tr key={row.mode} className="hover:bg-slate-50">
                      <td className="px-5 py-3 font-medium text-slate-800">
                        {formatTravelModeShort(row.mode)}
                      </td>
                      <td className="px-5 py-3 text-right text-slate-600">{row.count}</td>
                      <td className="px-5 py-3 text-right font-semibold text-slate-900">
                        {formatMinutes(row.avg_minutes)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-5">
              <ChartEmpty message="No analyzed shipments yet to average duration by mode." />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
