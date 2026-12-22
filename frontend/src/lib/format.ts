import type { TravelMode } from '../types';

export const TRAVEL_MODE_OPTIONS: { value: TravelMode; label: string }[] = [
  { value: 'DRIVE', label: 'Drive (Car / Van)' },
  { value: 'TWO_WHEELER', label: 'Two-Wheeler (Last-Mile Parcel)' },
  { value: 'BICYCLE', label: 'Bicycle (Hyperlocal)' },
  { value: 'WALK', label: 'Walk (Foot Courier)' },
];

export function formatTravelModeShort(mode: string | null | undefined): string {
  switch (mode) {
    case 'DRIVE':
      return 'Drive';
    case 'TWO_WHEELER':
      return 'Two-Wheeler';
    case 'BICYCLE':
      return 'Bicycle';
    case 'WALK':
      return 'Walk';
    default:
      return mode ? mode.replace('_', ' ') : '—';
  }
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return '—';
  const totalMin = Math.round(seconds / 60);
  const hours = Math.floor(totalMin / 60);
  const minutes = totalMin % 60;
  if (hours === 0) return `${minutes} min`;
  if (minutes === 0) return `${hours} h`;
  return `${hours} h ${minutes} min`;
}

export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || Number.isNaN(minutes)) return '—';
  const abs = Math.abs(Math.round(minutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const body = h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
  return minutes < 0 ? `-${body}` : body;
}

export function formatDistance(km: number | null | undefined): string {
  if (km === null || km === undefined || Number.isNaN(km)) return '—';
  return `${km.toFixed(1)} km`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatFullDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function toLocalDateTimeInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalDateTimeInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export function formatCurrency(amount: number, symbol = '$'): string {
  const formatted = new Intl.NumberFormat(undefined, {
    minimumFractionDigits: Math.abs(amount) < 100 && amount % 1 !== 0 ? 2 : 0,
    maximumFractionDigits: Math.abs(amount) < 100 ? 2 : 0,
  }).format(amount);
  return amount < 0 ? `-${symbol}${formatted.replace('-', '')}` : `${symbol}${formatted}`;
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat().format(Math.round(n));
}
