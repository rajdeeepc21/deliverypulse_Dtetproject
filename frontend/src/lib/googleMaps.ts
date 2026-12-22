let mapsPromise: Promise<typeof google> | null = null;
let loadedKey = '';

export function loadGoogleMaps(apiKey: string): Promise<typeof google> {
  if (!apiKey) {
    return Promise.reject(new Error('Google Maps browser API key is not configured.'));
  }

  if (window.google?.maps?.Map && loadedKey === apiKey) {
    return Promise.resolve(window.google);
  }

  if (mapsPromise && loadedKey === apiKey) {
    return mapsPromise;
  }

  loadedKey = apiKey;
  mapsPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById('deliverypulse-gmaps-script');
    if (existing) {
      existing.remove();
    }

    const script = document.createElement('script');
    script.id = 'deliverypulse-gmaps-script';
    script.async = true;
    script.defer = true;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      apiKey
    )}&libraries=places,geometry&v=weekly`;

    // Global auth failure hook provided by Google Maps JavaScript API
    (window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
      reject(
        new Error(
          'Google Maps JavaScript API authentication failed. Verify your browser key, HTTP referrer restriction (http://localhost:5173/*), enabled APIs (Maps JavaScript API, Places API), and billing status.'
        )
      );
      mapsPromise = null;
    };

    script.onload = () => {
      if (window.google?.maps) {
        resolve(window.google);
      } else {
        mapsPromise = null;
        reject(new Error('Google Maps script loaded without exposing google.maps.'));
      }
    };

    script.onerror = () => {
      mapsPromise = null;
      reject(
        new Error(
          'Failed to load Google Maps JavaScript API script. Check network connectivity or browser blockers.'
        )
      );
    };

    document.head.appendChild(script);
  });

  return mapsPromise;
}

/**
 * Pure TypeScript fallback polyline decoder (matches google.maps.geometry.encoding.decodePath).
 */
export function decodeEncodedPolyline(encoded: string): { lat: number; lng: number }[] {
  if (!encoded) return [];
  const points: { lat: number; lng: number }[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let b: number;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < encoded.length);
    const dlat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dlat;

    result = 0;
    shift = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < encoded.length);
    const dlng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dlng;

    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}
