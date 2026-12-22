import type { PriorityLevel, RiskLevel, ShipmentStatus } from '../types';

export function RiskBadge({
  level,
  score,
}: {
  level: RiskLevel | null | undefined;
  score?: number | null;
}) {
  if (!level) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-500">
        Unanalyzed
      </span>
    );
  }
  const styles: Record<RiskLevel, string> = {
    Low: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    Medium: 'border-amber-200 bg-amber-50 text-amber-700',
    High: 'border-red-200 bg-red-50 text-red-700',
  };
  const dots: Record<RiskLevel, string> = {
    Low: 'bg-emerald-500',
    Medium: 'bg-amber-500',
    High: 'bg-red-500',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${styles[level]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dots[level]}`} />
      {level}
      {score !== null && score !== undefined ? (
        <span className="tabular-nums opacity-80">· {score}</span>
      ) : null}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: PriorityLevel }) {
  const styles: Record<PriorityLevel, string> = {
    Low: 'border-slate-200 bg-white text-slate-600',
    Standard: 'border-slate-200 bg-slate-50 text-slate-700',
    High: 'border-blue-200 bg-blue-50 text-blue-700',
    Express: 'border-indigo-200 bg-indigo-50 text-indigo-700 font-semibold',
  };
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${styles[priority]}`}
    >
      {priority}
    </span>
  );
}

export function StatusBadge({ status }: { status: ShipmentStatus }) {
  const styles: Record<ShipmentStatus, string> = {
    Draft: 'border-slate-200 bg-slate-50 text-slate-600',
    'Pending Analysis': 'border-slate-200 bg-slate-50 text-slate-700',
    Monitored: 'border-blue-200 bg-blue-50 text-blue-700',
    'In Transit': 'border-sky-200 bg-sky-50 text-sky-700',
    Delayed: 'border-red-200 bg-red-50 text-red-700',
    Completed: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    Cancelled: 'border-slate-200 bg-slate-100 text-slate-500 line-through',
  };
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${styles[status]}`}
    >
      {status}
    </span>
  );
}

export function DemoBadge() {
  return (
    <span
      title="Demonstration record imported optionally for evaluation"
      className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800 whitespace-nowrap"
    >
      Demo
    </span>
  );
}
