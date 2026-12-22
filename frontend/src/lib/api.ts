import type {
  AnalyticsResponse,
  CsvImportResult,
  OverviewResponse,
  PublicConfig,
  RouteAnalysis,
  Shipment,
  ShipmentPayload,
  SystemStatus,
} from '../types';

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: string;

  constructor(message: string, status: number, code?: string, details?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...options,
    headers: {
      ...(options?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...options?.headers,
    },
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code: string | undefined;
    let details: string | undefined;
    try {
      const body = await res.json();
      if (typeof body?.detail === 'string') {
        message = body.detail;
      } else if (body?.detail && typeof body.detail === 'object') {
        message = body.detail.message || message;
        code = body.detail.code;
        details = body.detail.details;
      } else if (body?.message) {
        message = body.message;
      }
    } catch {
      // Keep default HTTP message
    }
    throw new ApiError(message, res.status, code, details);
  }

  return res.json() as Promise<T>;
}

export const api = {
  getPublicConfig: () => request<PublicConfig>('/api/config/public'),
  getSystemStatus: () => request<SystemStatus>('/api/config/status'),
  getOverview: () => request<OverviewResponse>('/api/overview'),

  listShipments: (params?: {
    status?: string;
    priority?: string;
    risk_level?: string;
    search?: string;
    destination?: string;
    include_demo?: boolean;
    sort_by?: string;
    sort_dir?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== '' && v !== 'All') {
          qs.set(k, String(v));
        }
      });
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ items: Shipment[]; total: number }>(`/api/shipments${suffix}`);
  },

  getShipmentDetail: (id: number) =>
    request<{ shipment: Shipment; analyses: RouteAnalysis[] }>(`/api/shipments/${id}`),

  createShipment: (payload: ShipmentPayload) =>
    request<Shipment>('/api/shipments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateShipment: (id: number, payload: Partial<ShipmentPayload>) =>
    request<Shipment>(`/api/shipments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteShipment: (id: number) =>
    request<{ deleted: boolean; shipment_code: string }>(`/api/shipments/${id}`, {
      method: 'DELETE',
    }),

  importShipmentsCsv: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return request<CsvImportResult>('/api/shipments/csv-import', {
      method: 'POST',
      body: formData,
    });
  },

  loadDemoShipments: () =>
    request<{ loaded_count: number }>('/api/shipments/demo/load', { method: 'POST' }),

  clearDemoShipments: () =>
    request<{ deleted_count: number }>('/api/shipments/demo/clear', { method: 'DELETE' }),

  analyzeRoute: (payload: {
    shipment_id?: number | null;
    origin: string;
    origin_place_id?: string | null;
    origin_lat?: number | null;
    origin_lng?: number | null;
    destination: string;
    destination_place_id?: string | null;
    destination_lat?: number | null;
    destination_lng?: number | null;
    travel_mode: string;
    priority: string;
    planned_departure_at?: string | null;
    planned_delivery_at?: string | null;
    force_refresh?: boolean;
    save_to_shipment?: boolean;
  }) =>
    request<RouteAnalysis>('/api/routes/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getRouteHistory: (limit = 20) =>
    request<{ items: RouteAnalysis[] }>(`/api/routes/history?limit=${limit}`),

  promoteAnalysisToShipment: (
    analysisId: number,
    payload: { customer_ref?: string; priority: string; notes?: string }
  ) =>
    request<{ shipment: Shipment; analysis: RouteAnalysis }>(
      `/api/routes/analyses/${analysisId}/promote`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  getAnalytics: (
    includeDemo = true,
    options?: { priority?: string; scope?: 'all' | 'active' | 'completed' }
  ) => {
    const qs = new URLSearchParams({ include_demo: String(includeDemo) });
    if (options?.priority && options.priority !== 'All') {
      qs.set('priority', options.priority);
    }
    if (options?.scope && options.scope !== 'all') {
      qs.set('scope', options.scope);
    }
    return request<AnalyticsResponse>(`/api/analytics?${qs.toString()}`);
  },

  getCsvTemplateUrl: () => '/api/shipments/csv-template',

  getExportCsvUrl: (params?: {
    status?: string;
    priority?: string;
    risk_level?: string;
    destination?: string;
    include_demo?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== '' && v !== 'All') {
          qs.set(k, String(v));
        }
      });
    }
    return `/api/shipments/export${qs.toString() ? `?${qs.toString()}` : ''}`;
  },
};
