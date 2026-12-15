```
 ███████╗ █████╗ ██╗  ██╗███████╗██╗          ███████╗ █████╗ ████████╗
 ██╔════╝██╔══██╗██║  ██║██╔════╝██║          ██╔════╝██╔══██╗╚══██╔══╝
 ███████╗███████║███████║█████╗  ██║    █████╗███████╗███████║   ██║
 ╚════██║██╔══██║██╔══██║██╔══╝  ██║    ╚════╝╚════██║██╔══██║   ██║
 ███████║██║  ██║██║  ██║███████╗███████╗     ███████║██║  ██║   ██║
 ╚══════╝╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝╚══════╝     ╚══════╝╚═╝  ╚═╝   ╚═╝
                 // MRT-OSINT v2.6 :: SENTINEL-2 // GEE //
```

# SAHEL-SAT // MRT-OSINT

SAHEL-SAT is a dashboard for monitoring vegetation and desertification in Mauritania. For each Wilaya it computes the
Sahel-adapted spectral indices **SAVI, NDVI, NDWI and BSI** from cloud-masked Sentinel-2 Surface Reflectance with
Google Earth Engine. The results are shown in a tactical terminal UI: a live raster overlay on a Leaflet map, a 3D prism map of Mauritania,
a 3D chart of the 12-month trends, ASCII telemetry and alert levels.

## Architecture

```
┌────────────────────────────┐   HTTP/JSON    ┌──────────────────────────────┐   ee API   ┌──────────────────────┐
│ frontend/ (Next.js 16)     │ ─────────────▶ │ backend/ (FastAPI)           │ ─────────▶ │ Google Earth Engine  │
│  App Router + Tailwind v4  │                │  main.py      routes + CORS  │            │ COPERNICUS/          │
│  react-leaflet map + three │ ◀───────────── │  analysis.py  zonal stats,   │ ◀───────── │  S2_SR_HARMONIZED    │
│  ASCII / glitch HUD        │   XYZ tiles    │               tiles, trends  │  getMapId  └──────────────────────┘
└────────────────────────────┘ ◀── direct ─── │  gee_client.py auth, masking,│
                                  from GEE    │               indices        │
                                              └──────────────┬───────────────┘
                                                             │ geopandas
                                              data/boundaries/mauritania_wilayas.geojson (NAME_1)
```

**Pipeline per request.** The backend loads the Sentinel-2 scenes for the Wilaya and date window, keeps those with
`CLOUDY_PIXEL_PERCENTAGE < 15`, and applies the QA60 (bits 10/11) and SCL cloud masks (shadow, cloud, cirrus, snow). It
scales reflectance to 0–1, computes the four indices, takes the median composite and clips it to the Wilaya. It then
runs `reduceRegion` (mean, min, max and stdDev, plus a frequency histogram of land classes), calls `getMapId` to get the
XYZ tile URL, and builds a 12-month trend of monthly means.

| Index | Formula | Reading |
|---|---|---|
| SAVI | `((B8 − B4) / (B8 + B4 + 0.5)) × 1.5` | Vegetation, corrected for bright Saharan sand |
| NDVI | `(B8 − B4) / (B8 + B4)` | Vegetation vigour |
| NDWI | `(B3 − B8) / (B3 + B8)` | Surface water and seasonal wadi moisture |
| BSI  | `((B11 + B4) − (B8 + B2)) / ((B11 + B4) + (B8 + B2))` | Bare soil, sand encroachment |

### API

| Endpoint | Description |
|---|---|
| `GET /api/health` | GEE connection status, project ID, dataset, Wilaya count |
| `GET /api/wilayas?wait=true` | GeoJSON boundaries and national 90-day risk summary per Wilaya (one `reduceRegions` call, cached 6 h). With `wait=false`, returns boundaries right away while the summary is still computing |
| `GET /api/analyze/{wilaya}?start_date=&end_date=&index=` | Zonal stats, land-class percentages, alert level, GEE tile URL and 12-month trend. Defaults: last 90 days, `SAVI`. Results cached 1 h |
| `GET /api/wilaya/{wilaya}/satellite-3d?start_date=&end_date=&overlay=` | Sentinel-2 true-colour (B4/B3/B2, 0–3000, γ 1.3) and spectral-overlay PNG textures (`getThumbURL`, 1024 px, EPSG:4326, clipped to the Wilaya), bounding box, simplified polygon, SRTM (`USGS/SRTMGL1_003`) elevation grid, and 15–25 sample points with per-pixel SAVI/NDVI/NDWI/BSI, elevation, latest cloud-free date and class. Cached 1 h. The texture PNGs render on first fetch, which can take ~1 min for a large Wilaya |

The `wilaya` path parameter matches `NAME_1` and is case- and space-insensitive: `Trarza`, `hodh el gharbi` and
`TirisZemmour` all work.

### Classification and alerts

The class percentages (`CRITICAL_DESERT`, `SPARSE_ARID`, `MODERATE_VEGETATION`, `DENSE_VEGETATION`) come from fixed
thresholds:

- **SAVI:** 0.10, 0.20, 0.35
- **NDVI:** 0.12, 0.25, 0.45
- **BSI:** 0.26, 0.18, 0.10 (inverted: a higher BSI means more desert)

NDWI tracks open water rather than vegetation density (bare sand scores higher than vegetated land), so when NDWI is
selected the class breakdown is computed on SAVI. The response says which index was used in `zonal.class_basis`.

The alert level (`LOW`, `MODERATE`, `HIGH` or `CRITICAL`) comes from mean SAVI and mean BSI. The thresholds were
calibrated on 90-day composites over Mauritania; see `alert_level()` in `backend/analysis.py`. The UI shows a
`[CRITICAL ALERT]` box when the level is CRITICAL or when mean BSI is above 0.24. These thresholds are heuristics for
monitoring and have not been validated against field data.

## Setup

**Requirements:** Python 3.10+, Node.js 20+, and a Google Cloud project with Earth Engine enabled. You also need a
service-account JSON key for an account registered for Earth Engine.

### 1. Secrets (never committed)

Put the service-account key at `credentials/gee-credentials.json`, then create `.env` in the repo root:

```
GEE_PROJECT_ID=your-gcp-project-id
GEE_CREDENTIALS_PATH=credentials/gee-credentials.json
MAURITANIA_GEOJSON_PATH=data/boundaries/mauritania_wilayas.geojson
# optional, comma-separated
CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
```

### 2. Backend

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r backend/requirements.txt
python backend/test_gee.py                     # auth + Sentinel-2 smoke test over Trarza
uvicorn backend.main:app --reload --port 8000  # run from the repo root
```

Interactive API docs are served at <http://localhost:8000/docs>.

### 3. Frontend

```bash
cd frontend
npm install
npm run dev          # http://localhost:3000  (or: npm run build && npm start)
```

You can set these optional variables in `frontend/.env.local`:

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | FastAPI base URL |
| `NEXT_PUBLIC_CARTO_API_KEY` | none | CARTO Dark Matter basemap. CARTO now requires a free key, available at <https://carto.com/basemaps/apikey>. Without a key, the map falls back to Esri Dark Gray Canvas |

## Deploying to Vercel

There are two Vercel projects. Both are live:

| Project | Root | URL |
|---|---|---|
| `sahel-sat-api` (FastAPI, Python function) | repo root, entry point `api/index.py` | <https://sahel-sat-api.vercel.app> |
| `sahel-sat` (Next.js) | `frontend/` | <https://sahel-sat.vercel.app> |

**Backend.** Deploy from the repo root with `npx vercel deploy --prod`. Vercel detects FastAPI and installs the root
`requirements.txt`. That file deliberately leaves out geopandas, because the function bundle has a size limit; the
boundaries are read with plain `json` and `shapely`. `.vercelignore` keeps `credentials/`, `.env*` and `frontend/` out
of the upload. Set these environment variables in the Vercel project:

| Variable | Value |
|---|---|
| `GEE_PROJECT_ID` | Your GCP project ID |
| `GEE_CREDENTIALS_JSON` | The full content of the service-account JSON key. Add it with `--sensitive`, for example `vercel env add GEE_CREDENTIALS_JSON production --sensitive < credentials/gee-credentials.json` |
| `CORS_ORIGINS` | `https://sahel-sat.vercel.app` |

**Frontend.** Deploy from `frontend/` with `npx vercel deploy --prod`, after setting `NEXT_PUBLIC_API_URL` to
`https://sahel-sat-api.vercel.app`. This variable is read at build time, so redeploy after changing it.

The site is public, so anyone with the link can start Earth Engine computations on your project. Results are cached
per function instance (1 h for analyses, 6 h for the national summary). A cold start can make the first analysis take
20–30 s, within the function's 60 s limit.

## Using the console

- A 1.5 s boot sequence plays on load; press **Esc** or **Enter**, or click *Skip*, to skip it.
- Trarza is analysed automatically on load. To analyse another Wilaya, click its row in the sidebar or its polygon on
  the map.
- Choose the overlay with the `SAVI`, `NDVI`, `NDWI` or `BSI` buttons. After changing `[START_DATE]` or `[END_DATE]`,
  press **▶ EXECUTE**. Sentinel-2 SR data starts on 2017-03-28.
- **2D MAP / 3D MAURITANIE** switches the viewport. The 3D view extrudes each Wilaya: height is its 90-day mean of the
  selected index, colour is its alert level. Drag to orbit, scroll to zoom, click a Wilaya to analyse it.
- **TREND_3D** (bottom right) shows the 12 monthly means of SAVI, BSI and the selected index as 3D bars. Each series is
  scaled to its own range; hover a bar to read its exact value.
- A fresh analysis takes about 8–15 s, and the Earth Engine tiles render progressively. The `[LAST_EVENT]` line under
  the map shows the latest API request or GEE step.

## Security notes

- `credentials/`, `*.json` (except `package.json`, `package-lock.json`, `tsconfig.json` and the boundaries GeoJSON),
  `.env` and `.env.*` are git-ignored. Run `git status` before every commit to confirm that no secrets are staged.
- On Vercel, the key is stored only in the encrypted `GEE_CREDENTIALS_JSON` environment variable. It is never in the
  deployed files.
- The service-account key is used only by the backend. The browser never receives credentials. It receives only GEE
  tile URLs, which work without a key and expire after a few hours. If tiles stop loading, press EXECUTE again.
- CORS allows only the origins in `CORS_ORIGINS`, and the API is read-only (`GET` only).
- If a key is ever exposed, revoke it in Google Cloud IAM and issue a new one.

## Data notes

- Wilaya boundaries come from GADM level-1. The file has **13 units**: Nouakchott is a single unit rather than the three
  Wilayas created in 2014. The app works with whatever features the GeoJSON contains, so you can replace the file to
  switch to the 15-Wilaya boundaries.
- Sentinel-2 imagery is © Copernicus / ESA, processed in Google Earth Engine.
