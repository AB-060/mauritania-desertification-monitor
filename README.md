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
Google Earth Engine. The results are shown in a tactical terminal UI: a full-screen 3D prism map of Mauritania over a
wireframe grid, a per-Wilaya 3D slab textured with real Sentinel-2 imagery and SRTM relief, a 3D chart of the 12-month
trends, ASCII telemetry and alert levels.

## Architecture

```
┌────────────────────────────┐   HTTP/JSON    ┌──────────────────────────────┐   ee API    ┌──────────────────────┐
│ frontend/ (Next.js 16)     │ ─────────────▶ │ backend/ (FastAPI)           │ ──────────▶ │ Google Earth Engine  │
│  App Router + Tailwind v4  │                │  main.py        routes, CORS │             │ COPERNICUS/          │
│  three / react-three-fiber │ ◀───────────── │  analysis.py    zonal stats, │ ◀────────── │  S2_SR_HARMONIZED    │
│  ASCII / glitch HUD        │                │                 tiles, trend │ getMapId,   │ USGS/SRTMGL1_003     │
└────────────────────────────┘ ◀── direct ─── │  satellite3d.py textures,    │ getThumbURL └──────────────────────┘
                                  from GEE    │                 SRTM, points │
                                  (PNG/XYZ)   │  gee_client.py  auth, mask,  │
                                              │                 indices      │
                                              └──────────────┬───────────────┘
                                                             │ shapely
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
`https://sahel-sat-api.vercel.app`. This variable is read at build time, so redeploy after changing it. If it is
missing, a deployed site falls back to `https://sahel-sat-api.vercel.app` and localhost falls back to
`http://localhost:8000`.

The site is public, so anyone with the link can start Earth Engine computations on your project. Results are cached
per function instance (1 h for analyses, 6 h for the national summary). A cold start can make the first analysis take
20–30 s, within the function's 60 s limit.

## Using the console

- **Boot intro.** On the first visit of a browser session an ASCII nomad walks across the desert, plants a flag, and the
  camera zooms onto the unfurling Mauritanian flag (about 12 s). Press **Esc** or **Enter**, or click
  `[ SKIP_INTRO // ESC ]`, to skip it.
- **Themes.** After the intro, the dashboard and Wilaya pages use a high-legibility Blueprint Grid UI. Switch with
  `[ THEME: COBALT_BLUEPRINT | SLATE_DAYLIGHT | DARK_CAD ]` in the top bar; the choice is remembered in the browser.
- **National grid (`/`).** The 3D prism map fills the screen over the wireframe grid: each Wilaya's height is its 90-day
  mean of the selected index and its colour is its alert level. Drag to orbit, scroll to zoom.
- The top bar holds the index switch (`SAVI | NDVI | NDWI | BSI`), the `[START_DATE]` / `[END_DATE]` window,
  **▶ EXECUTE**, `ZONAL_TELEMETRY` and `TREND_3D` (12 monthly means as 3D bars; hover for exact values). Sentinel-2 SR
  data starts on 2017-03-28. Telemetry targets Trarza on load; the `◎` button on a Wilaya row re-targets it.
- **Deep-dive (`/wilaya/[slug]`).** Click a Wilaya row or its prism to open it. The Wilaya is rendered as a slab cut along
  its border, textured with the Sentinel-2 true-colour composite and raised by SRTM elevation (exaggerated; range shown
  in `SCENE_INTEL`). Toggle `[ TEXTURE: TRUE_COLOR_SAT | <INDEX>_HEATMAP ]`, and size the pillars by SAVI or BSI.
  Each pillar stands on a sample point; hover or click it (or its row in `SAMPLE_PILLARS`) for its coordinates
  (decimal and DMS), 10 m pixel indices, elevation and scene metadata. `[ < RETURN_TO_NATIONAL_GRID ]` goes back with the
  same index and dates.
- The deep-dive data takes about 20–40 s on first request; the texture PNGs then render on Earth Engine's side, which
  can take up to a minute for a large Wilaya. Results are cached for 1 h. The faint log at the bottom shows the latest
  API requests and GEE steps.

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
