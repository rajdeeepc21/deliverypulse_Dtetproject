import { useState } from 'react';
import { Check, Clock, Copy, Eye, EyeOff, AlertTriangle } from 'lucide-react';
import type { RouteAnalysis } from '../types';
import {
  buildSlaAlertMessage,
  computeLeaveByPlan,
  SAFETY_MARGIN_MINUTES,
} from '../lib/dispatchActions';
import { formatMinutes } from '../lib/format';

export function DispatchActionsCard({
  analysis,
  shipmentCode,
}: {
  analysis: RouteAnalysis;
  shipmentCode?: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  const leaveByPlan = computeLeaveByPlan(analysis, Date.now(), SAFETY_MARGIN_MINUTES);
  const canSendAlert = analysis.risk_level === 'Medium' || analysis.risk_level === 'High';

  if (!leaveByPlan && !canSendAlert) {
    return null;
  }

  const alertMessage = canSendAlert ? buildSlaAlertMessage(analysis, shipmentCode) : '';

  async function handleCopy() {
    if (!alertMessage) return;
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(alertMessage);
        ok = true;
      }
    } catch {
      ok = false;
    }

    if (!ok) {
      const textarea = document.createElement('textarea');
      textarea.value = alertMessage;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        ok = document.execCommand('copy');
      } finally {
        document.body.removeChild(textarea);
      }
    }

    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
      <h3 className="text-sm font-semibold text-slate-900">Dispatch actions</h3>

      {leaveByPlan ? (
        <div
          className={`mt-3 flex items-start gap-2.5 rounded-md border px-3.5 py-3 text-xs ${
            leaveByPlan.renegotiateMinutes !== null
              ? 'border-red-200 bg-red-50 text-red-900'
              : leaveByPlan.isInPast
              ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-slate-200 bg-slate-50 text-slate-800'
          }`}
        >
          {leaveByPlan.renegotiateMinutes !== null ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          ) : (
            <Clock
              className={`mt-0.5 h-4 w-4 shrink-0 ${
                leaveByPlan.isInPast ? 'text-amber-700' : 'text-blue-700'
              }`}
            />
          )}
          <div className="min-w-0 leading-relaxed">
            {leaveByPlan.renegotiateMinutes !== null ? (
              <>
                <div className="font-semibold">
                  Immediate dispatch still misses the {leaveByPlan.deadlineLabel} deadline by ~
                  {formatMinutes(leaveByPlan.renegotiateMinutes)}.
                </div>
                <p className="mt-0.5 opacity-90">
                  Consider renegotiating the delivery window or expediting transit. (Target leave-by
                  with {leaveByPlan.safetyMarginMinutes}-min margin was {leaveByPlan.leaveByLabel}.)
                </p>
              </>
            ) : leaveByPlan.isInPast ? (
              <>
                <div className="font-semibold">
                  Safety-margin leave-by window ({leaveByPlan.leaveByLabel}) has passed — dispatch
                  ASAP.
                </div>
                <p className="mt-0.5 opacity-90">
                  Deadline is {leaveByPlan.deadlineLabel} (target margin:{' '}
                  {leaveByPlan.safetyMarginMinutes} min).
                </p>
              </>
            ) : (
              <>
                <div className="font-semibold tabular-nums">
                  Leave by {leaveByPlan.leaveByLabel}
                </div>
                <p className="mt-0.5 text-slate-600">
                  Arrives by {leaveByPlan.deadlineLabel} with a {leaveByPlan.safetyMarginMinutes}
                  -min safety margin.
                </p>
              </>
            )}
          </div>
        </div>
      ) : null}

      {canSendAlert ? (
        <div className={leaveByPlan ? 'mt-3.5' : 'mt-3'}>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-slate-500" />
                  Copy customer/carrier alert
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowPreview((prev) => !prev)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              {showPreview ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" />
                  Hide preview
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  Preview message
                </>
              )}
            </button>
          </div>

          {showPreview ? (
            <textarea
              readOnly
              rows={8}
              value={alertMessage}
              className="mt-3 w-full rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-700 focus:outline-none"
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
