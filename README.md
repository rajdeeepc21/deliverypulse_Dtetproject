# DeliveryPulse

Full-stack B2B SaaS prototype for logistics and delivery route management demonstrating a live multi-API mashup with **Google Maps Platform** (Routes API v2, Maps JavaScript API, Places Autocomplete) and **Open-Meteo** weather data.

## Architecture

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, Recharts, Lucide Icons
- **Backend**: Python, FastAPI, Uvicorn, Pydantic
- **Database**: SQLite (`data/deliverypulse.db`, created automatically on first run)
- **External APIs**:
  - Google Maps **Routes API** (`POST https://routes.googleapis.com/directions/v2:computeRoutes`) with `X-Goog-FieldMask`
  - Google Maps **JavaScript API** & **Places Autocomplete API**
  - **Open-Meteo** Weather API (`https://api.open-meteo.com/v1/forecast`) sampled at origin, route midpoint, and destination

DeliveryPulse does **not** fall back to OpenStreetMap, OSRM, or fabricated route/weather data when Google API keys are missing or fail authentication.

## Local Setup

### 1. Backend environment

```powershell
cd DeliveryPulse
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

### 2. Frontend dependencies

```powershell
cd frontend
npm install
```

### 3. Configure Google Maps API keys

Copy `.env.example` to `.env` in the `DeliveryPulse/` folder:

```powershell
copy .env.example .env
```

In **Google Cloud Console**:
1. Enable a billing account (required by Google Maps Platform even when usage stays within monthly free usage caps). Configure a budget alert first.
2. Enable **Routes API**, **Maps JavaScript API**, and **Places API**.
3. Create a **Server Key** for the backend:
   - Restrict **API restrictions** to **Routes API** only.
   - Set `GOOGLE_MAPS_SERVER_API_KEY=<your-server-key>` in `.env`.
   - This key is **never** exposed to the browser or committed to Git.
4. Create a **Browser Key** for the frontend:
   - Restrict **Application restrictions** to HTTP referrers:
     - `http://localhost:5173/*`
     - `http://127.0.0.1:5173/*`
   - Restrict **API restrictions** to **Maps JavaScript API** and **Places API**.
   - Set `GOOGLE_MAPS_BROWSER_API_KEY=<your-browser-key>` in `.env`.

### 4. Run locally

Option A — One command (Windows PowerShell):
```powershell
.\start.ps1
```

Option B — Two terminals:

Terminal 1 (FastAPI backend):
```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
```

Terminal 2 (React frontend):
```powershell
cd frontend
npm run dev
```

Open:
- Web App: `http://localhost:5173`
- API Documentation: `http://127.0.0.1:8000/docs`

## Pages

1. **Overview**: Real SQLite shipment counts, recent shipments table, activity feed, and clean empty state.
2. **Shipments**: Full CRUD, unique shipment IDs (`DP-YYYY-NNNN`), CSV template download, validated bulk CSV upload, and optional clearly labelled demo records.
3. **Route Analysis**: Google Places input, Google Routes API v2 calculation, interactive Google Map with encoded polyline, corridor weather from Open-Meteo, transparent rule-based risk score (0–100), and operational recommendations.
4. **Operations Monitor**: Filtering (status, priority, risk, destination), sorting, slide-over detail drawer with actual delivery recording, and CSV export.
5. **Business Analytics**: Recharts reporting computed strictly from stored database records. Delivery performance metrics appear only when actual delivery timestamps exist.

Unit-economics modeling (`/api/economics/*`) and methodology documentation (`/api/methodology`) remain available in the FastAPI backend API docs (`/docs`).

## Billing, Quotas & Security Notes

- Google Maps Platform uses SKU-based monthly free usage caps (Essentials, Pro, Enterprise tiers) and requires an active billing account. Review current pricing at [Google Maps Platform Pricing](https://mapsplatform.google.com/pricing/).
- Route calculations run **only** on explicit user action and are cached locally in SQLite to prevent unnecessary charges.
- `.env` and SQLite runtime files are excluded by `.gitignore`.
- DeliveryPulse provides route-based delivery estimates, not live driver GPS telemetry.
