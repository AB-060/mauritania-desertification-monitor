"""Zonal statistics, classification, tiles and trends for Mauritanian Wilayas."""

from __future__ import annotations

import json
import math
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import date, timedelta
from functools import lru_cache

import ee

from shapely.geometry import mapping, shape
from shapely.geometry.base import BaseGeometry
from shapely.ops import transform

from backend import gee_client

# Display names for GADM NAME_1 values that are concatenated.
DISPLAY_NAMES = {
    "DakhletNouadhibou": "Dakhlet Nouadhibou",
    "HodhechChargui": "Hodh ech Chargui",
    "HodhelGharbi": "Hodh el Gharbi",
    "TirisZemmour": "Tiris Zemmour",
}

# Visualization palettes (colour-mapped XYZ tiles per index).
VIS = {
    "SAVI": {"min": 0.0, "max": 0.5, "palette": ["3b1f0b", "8c510a", "d8b365", "c7e9b4", "41ab5d", "00441b"]},
    "NDVI": {"min": 0.0, "max": 0.6, "palette": ["3b1f0b", "8c510a", "d8b365", "c7e9b4", "41ab5d", "00441b"]},
    "NDWI": {"min": -0.5, "max": 0.3, "palette": ["4a2c00", "a6611a", "dfc27d", "80cdc1", "018571", "08306b"]},
    "BSI": {"min": -0.2, "max": 0.4, "palette": ["00441b", "41ab5d", "f7f7a1", "fdae61", "d7191c", "67000d"]},
}

# Class thresholds per index: (t1, t2, t3) and whether higher = more vegetated.
# Classes: 0 CRITICAL_DESERT, 1 SPARSE_ARID, 2 MODERATE_VEGETATION, 3 DENSE_VEGETATION.
# Sahel heuristics: SAVI/NDVI from arid-rangeland literature; BSI inverted
# (high bare-soil = desert), calibrated on observed Mauritanian composites.
# NDWI (McFeeters) tracks open water, not vegetation density (bare sand scores
# higher than vegetation), so its density breakdown is computed on SAVI.
CLASS_THRESHOLDS = {
    "SAVI": ((0.10, 0.20, 0.35), True),
    "NDVI": ((0.12, 0.25, 0.45), True),
    "BSI": ((0.10, 0.18, 0.26), False),
}
CLASS_BASIS = {"SAVI": "SAVI", "NDVI": "NDVI", "NDWI": "SAVI", "BSI": "BSI"}
CLASS_NAMES = ["CRITICAL_DESERT", "SPARSE_ARID", "MODERATE_VEGETATION", "DENSE_VEGETATION"]

ALERT_LEVELS = ["LOW", "MODERATE", "HIGH", "CRITICAL"]


def alert_level(mean_bsi: float | None, mean_savi: float | None) -> str:
    """Desertification pressure from bare-soil and soil-adjusted vegetation signals."""
    if mean_bsi is None or mean_savi is None:
        return "UNKNOWN"
    # Calibrated on 90-day Sentinel-2 composites (SAVI 0.05-0.18, BSI 0.18-0.26
    # across Mauritanian wilayas): Saharan north -> CRITICAL, Senegal valley -> MODERATE.
    level = 0
    if mean_savi < 0.15 or mean_bsi > 0.20:
        level = 1
    if mean_savi < 0.11 or mean_bsi > 0.24:
        level = 2
    if mean_savi < 0.08 or mean_bsi > 0.26:
        level = 3
    return ALERT_LEVELS[level]


def default_window() -> tuple[str, str]:
    end = date.today()
    return (end - timedelta(days=90)).isoformat(), end.isoformat()


# ---------------------------------------------------------------------------
# Boundaries
# ---------------------------------------------------------------------------

def _key(name: str) -> str:
    return "".join(ch for ch in name.lower() if ch.isalnum())


EARTH_RADIUS_M = 6_371_007.2  # authalic radius


def _equal_area_km2(geom: BaseGeometry) -> float:
    """Area via Lambert cylindrical equal-area projection (exact for a sphere)."""
    projected = transform(
        lambda lon, lat, z=None: (
            [EARTH_RADIUS_M * math.radians(x) for x in lon],
            [EARTH_RADIUS_M * math.sin(math.radians(y)) for y in lat],
        ),
        geom,
    )
    return projected.area / 1e6


@dataclass(frozen=True)
class Wilaya:
    NAME_1: str
    display_name: str
    key: str
    area_km2: float
    geometry: BaseGeometry

    def __getitem__(self, item: str):
        return getattr(self, item)


@lru_cache(maxsize=1)
def load_boundaries() -> tuple[Wilaya, ...]:
    """Wilaya polygons (EPSG:4326 GeoJSON, property NAME_1), sorted by name.

    Plain json + shapely (no geopandas) keeps the serverless bundle small.
    """
    with open(gee_client.boundaries_path()) as fh:
        fc = json.load(fh)
    rows = []
    for feat in fc["features"]:
        name = feat["properties"]["NAME_1"]
        geom = shape(feat["geometry"]).buffer(0)
        rows.append(
            Wilaya(
                NAME_1=name,
                display_name=DISPLAY_NAMES.get(name, name),
                key=_key(name),
                area_km2=_equal_area_km2(geom),
                geometry=geom,
            )
        )
    return tuple(sorted(rows, key=lambda w: w.NAME_1))


def find_wilaya(name: str) -> Wilaya | None:
    k = _key(name)
    return next((w for w in load_boundaries() if k in (w.key, _key(w.display_name))), None)


def ee_geometry(row) -> ee.Geometry:
    # Light simplification (~200 m) keeps the EE request payload small.
    return ee.Geometry(mapping(row.geometry.simplify(0.002, preserve_topology=True)))


def analysis_scale(area_km2: float) -> int:
    """Pick a pixel scale yielding ~2M pixels per zone, clamped to [20 m, 1000 m]."""
    return int(min(1000, max(20, math.sqrt(area_km2 * 1e6 / 2e6))))


# ---------------------------------------------------------------------------
# Caching
# ---------------------------------------------------------------------------

class TTLCache:
    def __init__(self, ttl: float, maxsize: int = 128):
        self.ttl, self.maxsize = ttl, maxsize
        self._data: dict = {}
        self._lock = threading.Lock()

    def get(self, key):
        with self._lock:
            item = self._data.get(key)
            if item and time.time() - item[0] < self.ttl:
                return item[1]
            self._data.pop(key, None)
            return None

    def set(self, key, value):
        with self._lock:
            if len(self._data) >= self.maxsize:
                self._data.pop(next(iter(self._data)))
            self._data[key] = (time.time(), value)


_analysis_cache = TTLCache(ttl=3600)
_summary_cache = TTLCache(ttl=6 * 3600, maxsize=4)
_summary_lock = threading.Lock()


# ---------------------------------------------------------------------------
# National summary (one reduceRegions call over all wilayas)
# ---------------------------------------------------------------------------

def national_summary() -> dict:
    """Mean SAVI/NDVI/NDWI/BSI per Wilaya over the last 90 days (cached 6 h)."""
    start, end = default_window()
    cached = _summary_cache.get((start, end))
    if cached:
        return cached
    with _summary_lock:
        cached = _summary_cache.get((start, end))
        if cached:
            return cached
        gee_client.initialize()
        features = [ee.Feature(ee_geometry(row), {"NAME_1": row.NAME_1}) for row in load_boundaries()]
        fc = ee.FeatureCollection(features)
        composite, _ = gee_client.index_composite(fc.geometry(), start, end)
        reduced = composite.reduceRegions(
            collection=fc, reducer=ee.Reducer.mean(), scale=1000, tileScale=8
        )
        props = reduced.aggregate_array("NAME_1").zip(
            reduced.toList(reduced.size()).map(lambda f: ee.Feature(f).toDictionary())
        ).getInfo()
        out = {}
        for name, p in props:
            savi, bsi = p.get("SAVI"), p.get("BSI")
            veg_pct = None if savi is None else max(0.0, min(100.0, savi / 0.5 * 100))
            out[name] = {
                "mean_savi": savi,
                "mean_ndvi": p.get("NDVI"),
                "mean_ndwi": p.get("NDWI"),
                "mean_bsi": bsi,
                "vegetation_pct": veg_pct,
                "alert_level": alert_level(bsi, savi),
            }
        result = {"start_date": start, "end_date": end, "wilayas": out}
        _summary_cache.set((start, end), result)
        return result


def summary_if_ready() -> dict | None:
    return _summary_cache.get(default_window())


# ---------------------------------------------------------------------------
# Per-Wilaya analysis
# ---------------------------------------------------------------------------

def _class_image(img: ee.Image, index: str) -> ee.Image:
    (t1, t2, t3), higher_is_greener = CLASS_THRESHOLDS[index]
    band = img.select(index)
    if higher_is_greener:
        cls = band.gte(t1).add(band.gte(t2)).add(band.gte(t3))
    else:
        cls = ee.Image(3).subtract(band.gt(t1).add(band.gt(t2)).add(band.gt(t3)))
    return cls.rename("CLASS").updateMask(band.mask())


def _zonal_stats(composite: ee.Image, region: ee.Geometry, index: str, scale: int) -> dict:
    reducer = ee.Reducer.mean().combine(ee.Reducer.minMax(), sharedInputs=True).combine(
        ee.Reducer.stdDev(), sharedInputs=True
    )
    stats = composite.reduceRegion(
        reducer=reducer, geometry=region, scale=scale, maxPixels=1e10, bestEffort=True, tileScale=4
    )
    hist = _class_image(composite, CLASS_BASIS[index]).reduceRegion(
        reducer=ee.Reducer.frequencyHistogram(),
        geometry=region,
        scale=scale,
        maxPixels=1e10,
        bestEffort=True,
        tileScale=4,
    )
    return ee.Dictionary({"stats": stats, "hist": hist.get("CLASS")}).getInfo()


def _tile_url(composite: ee.Image, index: str) -> str:
    map_id = composite.select(index).getMapId(VIS[index])
    return map_id["tile_fetcher"].url_format


def _trend(region: ee.Geometry, index: str, end: str, scale: int, months: int = 12) -> list[dict]:
    """Monthly mean of the index (and SAVI/BSI) for the `months` months ending at `end`."""
    end_d = date.fromisoformat(end)
    first = date(end_d.year, end_d.month, 1)
    starts = []
    y, m = first.year, first.month
    for _ in range(months):
        starts.append(date(y, m, 1))
        m -= 1
        if m == 0:
            y, m = y - 1, 12
    starts.reverse()

    bands = sorted({index, "SAVI", "BSI"})
    full = gee_client.s2_collection(region, starts[0].isoformat(), end_d.isoformat() + "T23:59:59")
    full = full.map(gee_client.mask_s2_clouds).map(gee_client.add_indices)

    def month_feature(s):
        s = ee.Date(s)
        e = s.advance(1, "month")
        sub = full.filterDate(s, e)
        vals = ee.Algorithms.If(
            sub.size().gt(0),
            sub.select(bands).mean().reduceRegion(
                reducer=ee.Reducer.mean(),
                geometry=region,
                scale=scale,
                maxPixels=1e10,
                bestEffort=True,
                tileScale=4,
            ),
            ee.Dictionary({}),
        )
        return ee.Feature(None, ee.Dictionary(vals)).set(
            {"month": s.format("YYYY-MM"), "images": sub.size()}
        )

    fc = ee.FeatureCollection(ee.List([s.isoformat() for s in starts]).map(month_feature))
    rows = fc.toList(months).map(lambda f: ee.Feature(f).toDictionary()).getInfo()
    out = []
    for r in rows:
        out.append(
            {
                "month": r.get("month"),
                "images": r.get("images", 0),
                "value": r.get(index),
                "savi": r.get("SAVI"),
                "bsi": r.get("BSI"),
            }
        )
    return out


def analyze(wilaya_row, start: str, end: str, index: str) -> dict:
    cache_key = (wilaya_row["NAME_1"], start, end, index)
    cached = _analysis_cache.get(cache_key)
    if cached:
        return {**cached, "cached": True}

    gee_client.initialize()
    t0 = time.time()
    region = ee_geometry(wilaya_row)
    scale = analysis_scale(float(wilaya_row["area_km2"]))
    composite, col = gee_client.index_composite(region, start, end)

    with ThreadPoolExecutor(max_workers=4) as pool:
        f_count = pool.submit(lambda: col.size().getInfo())
        f_stats = pool.submit(_zonal_stats, composite, region, index, scale)
        f_tile = pool.submit(_tile_url, composite, index)
        f_trend = pool.submit(_trend, region, index, end, max(scale * 3, 250))
        image_count = f_count.result()
        zonal = f_stats.result()
        tile_url = f_tile.result()
        trend = f_trend.result()

    s = zonal.get("stats") or {}
    hist = {str(int(float(k))): v for k, v in (zonal.get("hist") or {}).items()}
    total = sum(hist.values()) or 0
    breakdown = {
        name: (round(hist.get(str(i), 0) / total * 100, 2) if total else None)
        for i, name in enumerate(CLASS_NAMES)
    }

    def band_stats(b):
        return {
            "mean": s.get(f"{b}_mean"),
            "min": s.get(f"{b}_min"),
            "max": s.get(f"{b}_max"),
            "std": s.get(f"{b}_stdDev"),
        }

    metrics = {b: band_stats(b) for b in gee_client.INDICES}
    mean_bsi, mean_savi = metrics["BSI"]["mean"], metrics["SAVI"]["mean"]
    vis = VIS[index]

    result = {
        "wilaya": wilaya_row["NAME_1"],
        "display_name": wilaya_row["display_name"],
        "index": index,
        "start_date": start,
        "end_date": end,
        "image_count": image_count,
        "scale_m": scale,
        "area_km2": round(float(wilaya_row["area_km2"]), 1),
        "tile_url": tile_url,
        "vis": {"min": vis["min"], "max": vis["max"], "palette": ["#" + c for c in vis["palette"]]},
        "zonal": {
            **metrics[index],
            "class_breakdown_pct": breakdown,
            "class_basis": CLASS_BASIS[index],
            "class_thresholds": list(CLASS_THRESHOLDS[CLASS_BASIS[index]][0]),
            "class_higher_is_greener": CLASS_THRESHOLDS[CLASS_BASIS[index]][1],
            "pixel_count": total,
        },
        "metrics": metrics,
        "alert_level": alert_level(mean_bsi, mean_savi),
        "trend": trend,
        "compute_seconds": round(time.time() - t0, 2),
        "cached": False,
    }
    _analysis_cache.set(cache_key, result)
    return result
