import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // Load root DeliveryPulse/.env so only one .env file is required.
  // ONLY GOOGLE_MAPS_BROWSER_API_KEY is injected for the Maps JavaScript API.
  // GOOGLE_MAPS_SERVER_API_KEY is NEVER passed to the frontend bundle.
  const rootEnv = loadEnv(mode, path.resolve(__dirname, '..'), '');
  const browserKey =
    rootEnv.GOOGLE_MAPS_BROWSER_API_KEY || rootEnv.VITE_GOOGLE_MAPS_BROWSER_API_KEY || '';

  return {
    plugins: [react()],
    define: {
      'import.meta.env.VITE_GOOGLE_MAPS_BROWSER_API_KEY': JSON.stringify(browserKey),
    },
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:8000',
          changeOrigin: true,
        },
      },
    },
  };
});
