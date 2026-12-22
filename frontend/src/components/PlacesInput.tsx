import { useEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { loadGoogleMaps } from '../lib/googleMaps';

export interface PlaceSelection {
  text: string;
  place_id: string | null;
  lat: number | null;
  lng: number | null;
}

interface NewSuggestion {
  placeId: string;
  mainText: string;
  secondaryText: string;
  fullText: string;
  toPlace: () => {
    fetchFields: (opts: { fields: string[] }) => Promise<void>;
    formattedAddress?: string;
    displayName?: string;
    location?: { lat: () => number; lng: () => number };
  };
}

export function PlacesInput({
  id,
  label,
  value,
  placeholder,
  browserApiKey,
  required,
  onChange,
  onSelectPlace,
}: {
  id?: string;
  label?: string;
  value: string;
  placeholder?: string;
  browserApiKey: string;
  required?: boolean;
  onChange: (value: string) => void;
  onSelectPlace?: (selection: PlaceSelection) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const autocompleteRef = useRef<google.maps.places.Autocomplete | null>(null);
  const [useNewPlaces, setUseNewPlaces] = useState(false);
  const [suggestions, setSuggestions] = useState<NewSuggestion[]>([]);
  const [openDropdown, setOpenDropdown] = useState(false);
  const [suppressQuery, setSuppressQuery] = useState(false);

  // Close suggestions dropdown on outside click
  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Detect Places API (New) AutocompleteSuggestion (supported by Google Maps Demo Key)
  // vs legacy google.maps.places.Autocomplete
  useEffect(() => {
    if (!browserApiKey) return;

    let cancelled = false;
    loadGoogleMaps(browserApiKey)
      .then((g) => {
        if (cancelled) return;
        const placesNs = g.maps.places as unknown as {
          AutocompleteSuggestion?: {
            fetchAutocompleteSuggestions: (req: { input: string }) => Promise<{
              suggestions?: {
                placePrediction?: {
                  placeId: string;
                  text?: { text?: string };
                  mainText?: { text?: string };
                  secondaryText?: { text?: string };
                  toPlace: NewSuggestion['toPlace'];
                };
              }[];
            }>;
          };
          Autocomplete?: typeof google.maps.places.Autocomplete;
        };

        if (placesNs?.AutocompleteSuggestion?.fetchAutocompleteSuggestions) {
          setUseNewPlaces(true);
          return;
        }

        if (inputRef.current && placesNs?.Autocomplete) {
          const ac = new placesNs.Autocomplete(inputRef.current, {
            fields: ['formatted_address', 'name', 'place_id', 'geometry'],
          });
          autocompleteRef.current = ac;
          ac.addListener('place_changed', () => {
            const place = ac.getPlace();
            const text = place.formatted_address || place.name || inputRef.current?.value || '';
            const lat = place.geometry?.location ? place.geometry.location.lat() : null;
            const lng = place.geometry?.location ? place.geometry.location.lng() : null;
            onChange(text);
            onSelectPlace?.({
              text,
              place_id: place.place_id || null,
              lat,
              lng,
            });
          });
        }
      })
      .catch(() => {
        // Fallback gracefully to plain text entry; Routes API resolves addresses server-side
      });

    return () => {
      cancelled = true;
      if (autocompleteRef.current && window.google?.maps?.event) {
        window.google.maps.event.clearInstanceListeners(autocompleteRef.current);
      }
      autocompleteRef.current = null;
    };
  }, [browserApiKey]);

  // Debounced Places API (New) suggestions fetch (conserves daily Demo Key quota)
  useEffect(() => {
    if (!useNewPlaces || !browserApiKey || suppressQuery) return;
    const trimmed = value.trim();
    if (trimmed.length < 3) {
      setSuggestions([]);
      setOpenDropdown(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const g = await loadGoogleMaps(browserApiKey);
        const placesNs = g.maps.places as unknown as {
          AutocompleteSuggestion?: {
            fetchAutocompleteSuggestions: (req: { input: string }) => Promise<{
              suggestions?: {
                placePrediction?: {
                  placeId: string;
                  text?: { text?: string };
                  mainText?: { text?: string };
                  secondaryText?: { text?: string };
                  toPlace: NewSuggestion['toPlace'];
                };
              }[];
            }>;
          };
        };
        if (!placesNs?.AutocompleteSuggestion?.fetchAutocompleteSuggestions) return;
        const res = await placesNs.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
        });
        if (cancelled) return;
        const mapped: NewSuggestion[] = (res.suggestions || [])
          .filter((s) => Boolean(s.placePrediction))
          .slice(0, 5)
          .map((s) => {
            const p = s.placePrediction!;
            return {
              placeId: p.placeId,
              mainText: p.mainText?.text || p.text?.text || '',
              secondaryText: p.secondaryText?.text || '',
              fullText: p.text?.text || p.mainText?.text || '',
              toPlace: p.toPlace.bind(p),
            };
          });
        setSuggestions(mapped);
        setOpenDropdown(mapped.length > 0);
      } catch {
        // Silently allow plain text input if Places quota is exhausted or blocked
        if (!cancelled) {
          setSuggestions([]);
          setOpenDropdown(false);
        }
      }
    }, 450);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [value, useNewPlaces, browserApiKey, suppressQuery]);

  async function handleSelectNewSuggestion(item: NewSuggestion) {
    setSuppressQuery(true);
    setOpenDropdown(false);
    setSuggestions([]);
    onChange(item.fullText);

    try {
      const place = item.toPlace();
      await place.fetchFields({ fields: ['formattedAddress', 'displayName', 'location'] });
      const text = place.formattedAddress || place.displayName || item.fullText;
      const lat = place.location ? place.location.lat() : null;
      const lng = place.location ? place.location.lng() : null;
      onChange(text);
      onSelectPlace?.({ text, place_id: item.placeId, lat, lng });
    } catch {
      onSelectPlace?.({ text: item.fullText, place_id: item.placeId, lat: null, lng: null });
    }
  }

  return (
    <div ref={containerRef} className="relative">
      {label ? (
        <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-slate-700">
          {label}
          {required ? <span className="ml-0.5 text-red-500">*</span> : null}
        </label>
      ) : null}
      <div className="relative">
        <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          ref={inputRef}
          id={id}
          type="text"
          value={value}
          required={required}
          placeholder={placeholder}
          autoComplete="off"
          onChange={(e) => {
            setSuppressQuery(false);
            onChange(e.target.value);
            onSelectPlace?.({
              text: e.target.value,
              place_id: null,
              lat: null,
              lng: null,
            });
          }}
          className="h-9 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
        />
      </div>

      {openDropdown && suggestions.length > 0 ? (
        <ul className="absolute left-0 right-0 z-50 mt-1 overflow-hidden rounded-md border border-slate-200 bg-white shadow-panel">
          {suggestions.map((item) => (
            <li key={item.placeId} className="border-t border-slate-100 first:border-t-0">
              <button
                type="button"
                onClick={() => handleSelectNewSuggestion(item)}
                className="flex w-full items-start gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-slate-50"
              >
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-900">{item.mainText}</div>
                  {item.secondaryText ? (
                    <div className="truncate text-[11px] text-slate-500">{item.secondaryText}</div>
                  ) : null}
                </div>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
