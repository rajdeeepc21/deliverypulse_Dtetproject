import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { api } from './lib/api';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { Overview } from './pages/Overview';
import { Shipments } from './pages/Shipments';
import { RouteAnalysisPage } from './pages/RouteAnalysis';
import { Operations } from './pages/Operations';
import { Analytics } from './pages/Analytics';
import type { PublicConfig } from './types';

export default function App() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const browserApiKey = (import.meta.env.VITE_GOOGLE_MAPS_BROWSER_API_KEY || '').trim();

  useEffect(() => {
    api
      .getPublicConfig()
      .then((serverCfg) => {
        setConfig({
          ...serverCfg,
          google_browser_api_key: browserApiKey,
          google_browser_key_configured: Boolean(browserApiKey) || serverCfg.google_browser_key_configured,
        });
      })
      .catch(() => {
        setConfig({
          google_browser_api_key: browserApiKey,
          google_browser_key_configured: Boolean(browserApiKey),
          google_server_key_configured: false,
          api_timeout_seconds: 15,
          route_cache_ttl_seconds: 1800,
        });
      });
  }, [browserApiKey]);

  return (
    <BrowserRouter>
      <Layout config={config}>
        <ErrorBoundary>
          <Routes>
            <Route path="/" element={<Overview config={config} />} />
            <Route path="/shipments" element={<Shipments config={config} />} />
            <Route path="/route-analysis" element={<RouteAnalysisPage config={config} />} />
            <Route path="/operations" element={<Operations config={config} />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ErrorBoundary>
      </Layout>
    </BrowserRouter>
  );
}
