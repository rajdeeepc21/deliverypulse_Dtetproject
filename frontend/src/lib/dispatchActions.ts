import type { RouteAnalysis } from '../types';
import {
  formatDistance,
  formatDuration,
  formatMinutes,
  formatTravelModeShort,
} from './format';

export const SAFETY_MARGIN_MINUTES = 30;

export type DispatchAnalysisInput = Pick<
  RouteAnalysis,
  | 'origin_input'
  | 'destination_input'
  | 'origin_resolved'
  | 'destination_resolved'
  | 'travel_mode'
  | 'distance_km'
  | 'duration_seconds'
  | 'planned_delivery_at'
  | 'estimated_arrival_at'
  | 'buffer_minutes'
  | 'risk_score'
  | 'risk_level'
  | 'weather'
>;

export interface LeaveByPlan {
  leaveByDate: Date;
  leaveByLabel: string;
  deadlineLabel: string;
  isInPast: boolean;
  renegotiateMinutes: number | null;
  safetyMarginMinutes: number;
}

function formatLocalDateTime(d: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function computeLeaveByPlan(
  analysis: DispatchAnalysisInput,
  nowMs: number = Date.now(),
  safetyMarginMinutes: number = SAFETY_MARGIN_MINUTES
): LeaveByPlan | null {
  if (!analysis.planned_delivery_at) return null;
  const deadlineMs = Date.parse(analysis.planned_delivery_at);
  if (Number.isNaN(deadlineMs)) return null;

  const durationMs = Math.max(0, analysis.duration_seconds) * 1000;
  const marginMs = Math.max(0, safetyMarginMinutes) * 60_000;
  const leaveByMs = deadlineMs - durationMs - marginMs;
  const earliestArrivalMs = nowMs + durationMs;

  const renegotiateMinutes =
    earliestArrivalMs > deadlineMs
      ? Math.ceil((earliestArrivalMs - deadlineMs) / 60_000)
      : null;

  const leaveByDate = new Date(leaveByMs);
  return {
    leaveByDate,
    leaveByLabel: formatLocalDateTime(leaveByDate),
    deadlineLabel: formatLocalDateTime(new Date(deadlineMs)),
    isInPast: leaveByMs < nowMs,
    renegotiateMinutes,
    safetyMarginMinutes,
  };
}

export function buildSlaAlertMessage(
  analysis: DispatchAnalysisInput,
  shipmentCode?: string | null
): string {
  const origin = analysis.origin_resolved || analysis.origin_input;
  const destination = analysis.destination_resolved || analysis.destination_input;
  const mode = formatTravelModeShort(analysis.travel_mode);
  const ref = shipmentCode ? `Shipment ${shipmentCode}` : 'Shipment';
  const etaText = analysis.estimated_arrival_at
    ? formatLocalDateTime(new Date(analysis.estimated_arrival_at))
    : 'pending confirmation';
  const deadlineText = analysis.planned_delivery_at
    ? formatLocalDateTime(new Date(analysis.planned_delivery_at))
    : 'not specified';
  const bufferText =
    analysis.buffer_minutes === null
      ? 'not verified (no deadline set)'
      : analysis.buffer_minutes < 0
      ? `${formatMinutes(Math.abs(analysis.buffer_minutes))} behind deadline`
      : `${formatMinutes(analysis.buffer_minutes)} ahead of deadline`;

  const destWeather = analysis.weather?.destination;
  const wxSummary =
    destWeather && destWeather.available
      ? `${destWeather.condition}${destWeather.temperature_c !== null && destWeather.temperature_c !== undefined ? `, ${destWeather.temperature_c.toFixed(1)} °C` : ''}`
      : 'unavailable';

  return [
    `DeliveryPulse SLA Alert — ${ref}`,
    `Route: ${origin} → ${destination} (${mode}, ${formatDistance(analysis.distance_km)})`,
    `Risk Assessment: ${analysis.risk_level} (${analysis.risk_score}/100)`,
    `Estimated Travel Time: ${formatDuration(analysis.duration_seconds)}`,
    `Estimated Arrival: ${etaText}`,
    `Planned Deadline: ${deadlineText} (${bufferText})`,
    `Destination Weather: ${wxSummary}`,
    '',
    'Action requested: Please review dispatch timing and confirm whether an adjusted delivery window should be communicated.',
  ].join('\n');
}
