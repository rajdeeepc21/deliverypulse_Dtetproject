import { useEffect, useRef, useState } from 'react';
import { AlertCircle, KeyRound, Map as MapIcon } from 'lucide-react';
import { decodeEncodedPolyline, loadGoogleMaps } from '../lib/googleMaps';
import type { RouteAnalysis } from '../types';

export function GoogleRouteMap({
  browserApiKey,
  analysis,
  height = 420,
}: {
  browserApiKey: string;
  analysis: RouteAnalysis | null;
  height?: number;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const overlaysRef = useRef<(google.maps.Polyline | google.maps.Marker)[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  useEffect(() => {
    if (!browserApiKey || !containerRef.current) return;

    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);

    loadGoogleMaps(browserApiKey)
      .then((g) => {
        if (cancelled || !containerRef.current) return;
        if (!mapRef.current) {
          mapRef.current = new g.maps.Map(containerRef.current, {
            center: { lat: 22.9734, lng: 78.6569 },
            zoom: 5,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: true,
            zoomControl: true,
            styles: [
              {
                featureType: 'poi',
                elementType: 'labels',
                stylers: [{ visibility: 'off' }],
              },
              {
                featureType: 'transit',
                stylers: [{ visibility: 'off' }],
              },
            ],
          });
        }

        // Clear existing overlays
        overlaysRef.current.forEach((ov) => ov.setMap(null));
        overlaysRef.current = [];

        if (analysis) {
          const originPos = { lat: analysis.origin_lat, lng: analysis.origin_lng };
          const destPos = { lat: analysis.dest_lat, lng: analysis.dest_lng };

          let path: google.maps.LatLngLiteral[] = [];
          if (analysis.encoded_polyline) {
            if (g.maps.geometry?.encoding?.decodePath) {
              path = g.maps.geometry.encoding
                .decodePath(analysis.encoded_polyline)
                .map((p) => ({ lat: p.lat(), lng: p.lng() }));
            } else {
              path = decodeEncodedPolyline(analysis.encoded_polyline);
            }
          }
          if (path.length === 0) {
            path = [originPos, destPos];
          }

          const line = new g.maps.Polyline({
            path,
            geodesic: true,
            strokeColor: '#1d4ed8',
            strokeOpacity: 0.92,
            strokeWeight: 4.5,
            map: mapRef.current,
          });

          const originMarker = new g.maps.Marker({
            position: originPos,
            map: mapRef.current,
            title: `Origin: ${analysis.origin_resolved || analysis.origin_input}`,
            label: {
              text: 'A',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: '600',
            },
            icon: {
              path: g.maps.SymbolPath.CIRCLE,
              fillColor: '#0f172a',
              fillOpacity: 1,
              strokeColor: '#ffffff',
              strokeWeight: 2,
              scale: 11,
            },
          });

          const destMarker = new g.maps.Marker({
            position: destPos,
            map: mapRef.current,
            title: `Destination: ${analysis.destination_resolved || analysis.destination_input}`,
            label: {
              text: 'B',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: '600',
            },
            icon: {
              path: g.maps.SymbolPath.CIRCLE,
              fillColor: '#1d4ed8',
              fillOpacity: 1,
              strokeColor: '#ffffff',
              strokeWeight: 2,
              scale: 11,
            },
          });

          overlaysRef.current.push(line, originMarker, destMarker);

          const bounds = new g.maps.LatLngBounds();
          path.forEach((pt) => bounds.extend(pt));
          bounds.extend(originPos);
          bounds.extend(destPos);
          mapRef.current.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 });
        }

        setIsLoading(false);
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setLoadError(err.message);
        setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [browserApiKey, analysis]);

  if (!browserApiKey) {
    return (
      <div
        style={{ height }}
        className="flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-6 text-center"
      >
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500">
          <KeyRound className="h-5 w-5" />
        </div>
        <h4 className="text-sm font-semibold text-slate-900">Google Maps Browser Key Required</h4>
        <p className="mt-1.5 max-w-md text-sm leading-relaxed text-slate-500">
          Add <code className="rounded bg-slate-200/70 px-1.5 py-0.5 text-xs text-slate-800">GOOGLE_MAPS_BROWSER_API_KEY</code> to{' '}
          <code className="rounded bg-slate-200/70 px-1.5 py-0.5 text-xs text-slate-800">DeliveryPulse/.env</code> and restart the frontend dev server to enable
          the interactive Google Map and Places Autocomplete. DeliveryPulse does not render substitute maps.
        </p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div
        style={{ height }}
        className="flex flex-col items-center justify-center rounded-lg border border-red-200 bg-red-50/70 px-6 text-center"
      >
        <AlertCircle className="mb-3 h-6 w-6 text-red-600" />
        <h4 className="text-sm font-semibold text-red-900">Unable to load Google Maps</h4>
        <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-red-700">{loadError}</p>
        <p className="mt-2 text-xs text-red-600">
          Verify <code className="rounded bg-red-100 px-1 py-0.5">GOOGLE_MAPS_BROWSER_API_KEY</code> in{' '}
          <code className="rounded bg-red-100 px-1 py-0.5">DeliveryPulse/.env</code> and restart the frontend server.
        </p>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100" style={{ height }}>
      <div ref={containerRef} className="h-full w-full" />
      {isLoading ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-white/70 text-sm text-slate-600">
          Loading Google Maps...
        </div>
      ) : null}
      {!analysis && !isLoading ? (
        <div className="pointer-events-none absolute bottom-8 left-3 flex max-w-[calc(100%-6rem)] items-center gap-2 rounded-md border border-slate-200 bg-white/95 px-3 py-1.5 text-xs text-slate-600 shadow-xs">
          <MapIcon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span className="truncate">Submit an origin and destination to display the Google Routes polyline.</span>
        </div>
      ) : null}
    </div>
  );
}
