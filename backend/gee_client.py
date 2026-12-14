"""Headless Google Earth Engine client for SAHEL-SAT // MRT-OSINT.

Authenticates with a service account (GEE_CREDENTIALS_PATH) and initializes
Earth Engine against GEE_PROJECT_ID. Also exposes the shared Sentinel-2
pipeline helpers (cloud masking + Sahel-adapted spectral indices).
"""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path

import ee
from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")

S2_COLLECTION = "COPERNICUS/S2_SR_HARMONIZED"
MAX_CLOUD_PCT = 15
INDICES = ("SAVI", "NDVI", "NDWI", "BSI")

_lock = threading.Lock()
_initialized = False


def _resolve(path_str: str) -> Path:
    p = Path(path_str)
    return p if p.is_absolute() else ROOT_DIR / p


def project_id() -> str | None:
    return os.getenv("GEE_PROJECT_ID")


def boundaries_path() -> Path:
    return _resolve(os.getenv("MAURITANIA_GEOJSON_PATH", "data/boundaries/mauritania_wilayas.geojson"))


def initialize() -> None:
    """Initialize Earth Engine once, headlessly, from the service-account key."""
    global _initialized
    with _lock:
        if _initialized:
            return
        # Serverless hosts (Vercel) pass the key's JSON content in an env var;
        # local runs read the key file from GEE_CREDENTIALS_PATH.
        key_json = os.getenv("GEE_CREDENTIALS_JSON")
        if key_json:
            service_account = json.loads(key_json)["client_email"]
            credentials = ee.ServiceAccountCredentials(service_account, key_data=key_json)
        else:
            cred_path = _resolve(os.getenv("GEE_CREDENTIALS_PATH", "credentials/gee-credentials.json"))
            if not cred_path.exists():
                raise FileNotFoundError(f"GEE credentials not found at {cred_path}")
            with open(cred_path) as fh:
                service_account = json.load(fh)["client_email"]
            credentials = ee.ServiceAccountCredentials(service_account, str(cred_path))
        ee.Initialize(credentials, project=project_id())
        _initialized = True


def is_initialized() -> bool:
    return _initialized


# ---------------------------------------------------------------------------
# Sentinel-2 pipeline
# ---------------------------------------------------------------------------

def mask_s2_clouds(image: ee.Image) -> ee.Image:
    """Mask clouds/cirrus via QA60 bits 10/11 and SCL (shadow, cloud, cirrus, snow)."""
    qa = image.select("QA60")
    qa_mask = qa.bitwiseAnd(1 << 10).eq(0).And(qa.bitwiseAnd(1 << 11).eq(0))
    scl = image.select("SCL")
    scl_mask = scl.neq(3).And(scl.neq(8)).And(scl.neq(9)).And(scl.neq(10)).And(scl.neq(11))
    return (
        image.updateMask(qa_mask.And(scl_mask))
        .divide(10000)
        .copyProperties(image, ["system:time_start"])
    )


def s2_collection(geometry: ee.Geometry, start: str, end: str) -> ee.ImageCollection:
    return (
        ee.ImageCollection(S2_COLLECTION)
        .filterBounds(geometry)
        .filterDate(start, end)
        .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", MAX_CLOUD_PCT))
    )


def add_indices(image: ee.Image) -> ee.Image:
    """Compute SAVI / NDVI / NDWI / BSI (formulas per CLAUDE.md) on reflectance [0-1]."""
    b2, b3, b4, b8, b11 = (image.select(b) for b in ("B2", "B3", "B4", "B8", "B11"))
    ndvi = b8.subtract(b4).divide(b8.add(b4)).rename("NDVI")
    savi = b8.subtract(b4).divide(b8.add(b4).add(0.5)).multiply(1.5).rename("SAVI")
    ndwi = b3.subtract(b8).divide(b3.add(b8)).rename("NDWI")
    bsi_num = b11.add(b4).subtract(b8.add(b2))
    bsi_den = b11.add(b4).add(b8.add(b2))
    bsi = bsi_num.divide(bsi_den).rename("BSI")
    return ee.Image.cat([savi, ndvi, ndwi, bsi]).copyProperties(image, ["system:time_start"])


def index_composite(geometry: ee.Geometry, start: str, end: str) -> tuple[ee.Image, ee.ImageCollection]:
    """Cloud-masked median composite of all four indices, clipped to geometry."""
    col = s2_collection(geometry, start, end)
    composite = col.map(mask_s2_clouds).map(add_indices).median().clip(geometry)
    return composite, col
