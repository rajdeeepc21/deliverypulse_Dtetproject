import { NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  LayoutDashboard,
  Menu,
  Package,
  Route,
  Truck,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { PublicConfig } from '../types';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/shipments', label: 'Shipments', icon: Package },
  { to: '/route-analysis', label: 'Route Analysis', icon: Route },
  { to: '/operations', label: 'Operations Monitor', icon: Activity },
  { to: '/analytics', label: 'Business Analytics', icon: BarChart3 },
];

const PAGE_TITLES: Record<string, { title: string; subtitle: string }> = {
  '/': {
    title: 'Overview',
    subtitle: 'Operational summary from stored shipment records',
  },
  '/shipments': {
    title: 'Shipments',
    subtitle: 'Manage orders, schedules, and bulk CSV imports',
  },
  '/route-analysis': {
    title: 'Route Analysis',
    subtitle: 'Google Routes calculation, corridor weather, and delivery risk',
  },
  '/operations': {
    title: 'Operations Monitor',
    subtitle: 'Filter, prioritize, and monitor calculated delivery estimates',
  },
  '/analytics': {
    title: 'Business Analytics',
    subtitle: 'Reporting generated strictly from stored database records',
  },
};

export function Layout({
  children,
  config,
}: {
  children: ReactNode;
  config: PublicConfig | null;
}) {
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const meta = PAGE_TITLES[location.pathname] || PAGE_TITLES['/'];

  const mapsReady = Boolean(config?.google_server_key_configured && config?.google_browser_key_configured);
  const partialMaps = Boolean(
    config && (config.google_server_key_configured || config.google_browser_key_configured) && !mapsReady
  );

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-14 items-center gap-2.5 border-b border-slate-200 px-5">
        <div className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-900 text-white">
          <Truck className="h-4 w-4" strokeWidth={2} />
        </div>
        <span className="text-[15px] font-semibold tracking-tight text-slate-900">
          DeliveryPulse
        </span>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="ml-auto rounded-md p-1 text-slate-400 hover:bg-slate-100 lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4">
        <div className="mb-2 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Workspace
        </div>
        <ul className="space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.to === '/'}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13.5px] font-medium transition-colors ${
                      isActive
                        ? 'bg-blue-50 text-blue-700'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.85} />
                  {item.label}
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-slate-200 px-4 py-3.5">
        <div className="text-[11px] font-medium text-slate-500">External Integrations</div>
        <div className="mt-2 space-y-1.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-600">Google Routes API</span>
            <span
              className={`h-2 w-2 rounded-full ${
                config?.google_server_key_configured ? 'bg-emerald-500' : 'bg-amber-400'
              }`}
              title={config?.google_server_key_configured ? 'Server key configured' : 'Server key missing'}
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-600">Maps JS & Places</span>
            <span
              className={`h-2 w-2 rounded-full ${
                config?.google_browser_key_configured ? 'bg-emerald-500' : 'bg-amber-400'
              }`}
              title={config?.google_browser_key_configured ? 'Browser key configured' : 'Browser key missing'}
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-600">Open-Meteo Weather</span>
            <span className="h-2 w-2 rounded-full bg-emerald-500" title="No API key required" />
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#f8fafc] text-slate-900">
      {/* Desktop sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-slate-200 lg:fixed lg:inset-y-0 lg:left-0 lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile sidebar drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/35"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-50 w-64 border-r border-slate-200 shadow-panel">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-[15px] font-semibold text-slate-900">{meta.title}</h1>
              <p className="hidden truncate text-xs text-slate-500 sm:block">{meta.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium sm:inline-flex ${
                mapsReady
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : partialMaps
                  ? 'border-amber-200 bg-amber-50 text-amber-800'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  mapsReady ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              {mapsReady
                ? 'Google Maps configured'
                : partialMaps
                ? 'Google Maps partial setup'
                : 'Google Maps key required'}
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1380px] flex-1 px-4 py-6 sm:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
