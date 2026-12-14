# Project: Mauritania Vegetation & Desertification Monitoring Platform (SAHEL-SAT // MRT-OSINT)
- **Repository:** `https://github.com/AB-060/mauritania-desertification-monitor` (branch: `main`)

## Git & Commit Workflow (MANDATORY)
1. **Atomic Commits Per Phase:** After completing and verifying each phase/step (Environment & GEE Test, FastAPI Backend, Hacker Terminal UI Frontend, E2E Integration), create a clean, descriptive Git commit using Conventional Commits (`feat:`, `chore:`, `fix:`, `test:`).
2. **Security Check Before Every Commit:** NEVER stage or commit `credentials/`, `gee-credentials.json`, or `.env`. Always verify `git status` shows only safe source code and `data/boundaries/mauritania_wilayas.geojson`.
3. **Push Policy:** After committing each verified phase, push to `origin main` (`git push -u origin main`) if remote authentication is configured; otherwise leave clean local commits ready to push.

## Architecture & Stack
- **Backend:** Python 3.10+, FastAPI, `earthengine-api`, `geopandas`, `shapely`, `pydantic`, `python-dotenv`.
- **Frontend:** Next.js (App Router, Tailwind CSS) + Leaflet (`react-leaflet`) with dark vector/satellite tiles.
- **Authentication:** Authenticate Google Earth Engine headlessly using `ee.ServiceAccountCredentials` loaded from `GEE_CREDENTIALS_PATH` and initialized with `project=os.getenv("GEE_PROJECT_ID")`.

## Visual Identity & UI/UX Directives (STRICT)
The entire frontend must look like a **tactical satellite command console / Hacker Terminal UI**:
1. **Color Palette:** Deep void black background (`#050505`), CRT scanline overlay (`pointer-events-none`), phosphor terminal green (`#00FF41`), alert amber (`#FFB000`), and desertification critical crimson (`#FF003C`).
2. **Digital Typography:** Strictly monospace typography (`JetBrains Mono`, `Fira Code`, or `Share Tech Mono`), uppercase headers with tracking, bracketed status tags (`[STATUS: ONLINE]`, `[WILAYA: TRARZA]`), and live telemetry counters.
3. **ASCII Art Integration:**
   - Render a custom **ASCII Art banner** of Mauritania / satellite telemetry in the top header and terminal boot sequence.
   - Include an **ASCII-style mini radar / vegetation density bar** (`[████░░░░░░] 42.1%`) alongside numeric metrics for each Wilaya.
4. **Glitch Art Effects:**
   - Subtle CSS chromatic aberration (`text-shadow` RGB split) and keyframe glitch jitter on primary titles, critical desertification alerts (`BSI > threshold`), and active hover states.
   - Sharp `0px` border-radius everywhere (no rounded corners), `1px solid` glowing grid borders, and terminal command-line log stream showing live GEE API queries.

## Geospatial & Remote Sensing Rules (Strict)
1. **Satellite Dataset:** Use Sentinel-2 Surface Reflectance (`COPERNICUS/S2_SR_HARMONIZED`).
2. **Cloud Masking:** Always filter `CLOUDY_PIXEL_PERCENTAGE < 15` and apply the QA60 or SCL cloud/cirrus mask.
3. **Boundaries:** Clip all spatial analyses and compute zonal statistics (`reduceRegions`) per Wilaya using `data/boundaries/mauritania_wilayas.geojson` (property `NAME_1` contains the Wilaya name).
4. **Scientific Indices (Arid/Sahel-adapted):**
   - **NDVI:** `(B8 - B4) / (B8 + B4)` (Vegetation vigor)
   - **SAVI:** `((B8 - B4) / (B8 + B4 + 0.5)) * 1.5` (Soil-Adjusted Vegetation Index — mandatory to minimize bright Saharan sand reflectance bias)
   - **NDWI:** `(B3 - B8) / (B3 + B8)` (Surface water & seasonal wadi moisture)
   - **BSI (Bare Soil Index):** `((B11 + B4) - (B8 + B2)) / ((B11 + B4) + (B8 + B2))` (Sand encroachment & desertification pressure)

## Commands & Verification
- Backend setup: `python3 -m venv .venv && source .venv/bin/activate && pip install -r backend/requirements.txt`
- Run backend: `uvicorn backend.main:app --reload --port 8000`
- Test GEE connection before building UI: write and run `backend/test_gee.py` to verify EE initialization and print Sentinel-2 image count over Trarza Wilaya.
