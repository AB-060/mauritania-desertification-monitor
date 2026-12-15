"""Photorealistic 3D drill-down payload for one Wilaya.

Builds, from Sentinel-2 SR (COPERNICUS/S2_SR_HARMONIZED) and SRTM, everything
the frontend needs to render the Wilaya as a satellite-textured 3D slab:

* a true-colour (B4/B3/B2) median composite clipped to the Wilaya, as a PNG
  thumbnail URL whose pixels map linearly onto the Wilaya bounding box;
* a spectral overlay (SAVI / NDVI / NDWI / BSI heatmap) on the same footprint;
* an SRTM elevation grid over the bounding box (terrain relief);
* 15-25 stratified sample points inside the boundary with per-pixel indices,
  elevation, latest cloud-free acquisition date and a land classification.
"""

from __future__ import annotations

import math
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import ee
from shapely.geometry import Point, mapping

from backend import analysis, gee_client

DEM_ASSET = "USGS/SRTMGL1_003"
TRUE_COLOR_VIS = {"bands": ["B4", "B3", "B2"], "min": 0, "max": 3000, "gamma": 1.3}
THUMB_DIM = 1024
DEM_GRID = 48  # elevation samples along the longest bbox side
POINT_TARGET = (15, 25)

# Point classes from pixel SAVI, aligned with analysis.CLASS_THRESHOLDS["SAVI"].
POINT_CLASSES = ["CRITICAL_DESERT", "SPARSE_ARID", "MODERATE_VEG", "DENSE_VEG"]

_cache = analysis.TTLCache(ttl=3600, maxsize=64)


def _mask_dn(image: ee.Image) -> ee.Image:
    """QA60 + SCL cloud/cirrus mask, keeping raw digital numbers (0-10000)."""
    qa = image.select("QA60")
    qa_mask = qa.bitwiseAnd(1 << 10).eq(0).And(qa.bitwiseAnd(1 << 11).eq(0))
    scl = image.select("SCL")
    scl_mask = scl.neq(3).And(scl.neq(8)).And(scl.neq(9)).And(scl.neq(10)).And(scl.neq(11))
    mask = qa_mask.And(scl_mask)
    t = ee.Image.constant(image.date().millis()).toDouble().rename("T")
    return image.updateMask(mask).addBands(t.updateMask(mask)).copyProperties(image, ["system:time_start"])


def _classify(savi: float | None) -> str:
    if savi is None:
        return "UNKNOWN"
    t1, t2, t3 = analysis.CLASS_THRESHOLDS["SAVI"][0]
    return POINT_CLASSES[(savi >= t1) + (savi >= t2) + (savi >= t3)]


def _sample_locations(geom, target=POINT_TARGET) -> list[tuple[float, float]]:
    """Regular grid of cell centres strictly inside the polygon (15-25 points)."""
    minx, miny, maxx, maxy = geom.bounds
    inner = geom.buffer(-0.02) if geom.buffer(-0.02).area > geom.area * 0.3 else geom
    best: list[tuple[float, float]] = []
    for n in range(4, 30):
        pts = []
        for i in range(n):
            for j in range(n):
                x = minx + (i + 0.5) * (maxx - minx) / n
                y = miny + (j + 0.5) * (maxy - miny) / n
                if inner.contains(Point(x, y)):
                    pts.append((round(x, 5), round(y, 5)))
        best = pts
        if len(pts) >= target[0]:
            break
    if len(best) > target[1]:  # thin evenly to the upper bound
        step = len(best) / target[1]
        best = [best[int(k * step)] for k in range(target[1])]
    return best


def _thumb(image: ee.Image, vis: dict, bbox_geom: ee.Geometry) -> str:
    return image.visualize(**vis).getThumbURL(
        {"region": bbox_geom, "dimensions": THUMB_DIM, "format": "png", "crs": "EPSG:4326"}
    )


def _dem_grid(dem: ee.Image, bounds: tuple[float, float, float, float]) -> dict:
    minx, miny, maxx, maxy = bounds
    w, h = maxx - minx, maxy - miny
    ratio = w / h
    cols = DEM_GRID if ratio >= 1 else max(8, round(DEM_GRID * ratio))
    rows = DEM_GRID if ratio < 1 else max(8, round(DEM_GRID / ratio))
    feats = []
    for r in range(rows):  # row 0 = north
        lat = maxy - (r + 0.5) * h / rows
        for c in range(cols):
            lon = minx + (c + 0.5) * w / cols
            feats.append(ee.Feature(ee.Geometry.Point([lon, lat]), {"i": r * cols + c}))
    fc = dem.reduceRegions(collection=ee.FeatureCollection(feats), reducer=ee.Reducer.first(), scale=90)
    pairs = ee.List(fc.aggregate_array("i")).zip(fc.aggregate_array("first")).getInfo()
    values: list[float | None] = [None] * (rows * cols)
    for i, v in pairs:
        values[int(i)] = None if v is None else round(float(v), 1)
    nums = [v for v in values if v is not None]
    return {
        "rows": rows,
        "cols": cols,
        "values": values,
        "min": min(nums) if nums else None,
        "max": max(nums) if nums else None,
        "source": DEM_ASSET,
        "order": "row-major, row 0 = north edge, cell centres",
    }


def _points(stack: ee.Image, locations: list[tuple[float, float]]) -> list[dict]:
    fc = ee.FeatureCollection(
        [ee.Feature(ee.Geometry.Point([lon, lat]), {"pid": k}) for k, (lon, lat) in enumerate(locations)]
    )
    sampled = stack.reduceRegions(collection=fc, reducer=ee.Reducer.first(), scale=10, tileScale=4)
    rows = sampled.toList(len(locations)).map(lambda f: ee.Feature(f).toDictionary()).getInfo()
    by_id = {int(r["pid"]): r for r in rows}
    out = []
    for k, (lon, lat) in enumerate(locations):
        r = by_id.get(k, {})
        savi = r.get("SAVI")
        t = r.get("T")
        out.append(
            {
                "id": k + 1,
                "latitude": lat,
                "longitude": lon,
                "savi": savi,
                "ndvi": r.get("NDVI"),
                "ndwi": r.get("NDWI"),
                "bsi": r.get("BSI"),
                "elevation": r.get("elevation"),
                "valid_observations": r.get("OBS"),
                "acquisition_date": (
                    datetime.fromtimestamp(t / 1000, tz=timezone.utc).date().isoformat() if t else None
                ),
                "status": _classify(savi),
            }
        )
    return out


def satellite_3d(row, start: str, end: str, overlay: str) -> dict:
    key = (row.NAME_1, start, end, overlay)
    cached = _cache.get(key)
    if cached:
        return {**cached, "cached": True}

    gee_client.initialize()
    t0 = time.time()
    geom = row.geometry
    minx, miny, maxx, maxy = geom.bounds
    region = analysis.ee_geometry(row)
    bbox = ee.Geometry.Rectangle([minx, miny, maxx, maxy], proj="EPSG:4326", geodesic=False)

    col = gee_client.s2_collection(region, start, end)
    masked = col.map(_mask_dn)
    dn = masked.select(["B2", "B3", "B4", "B8", "B11"]).median()
    true_color = dn.clip(region)
    indices = ee.Image(gee_client.add_indices(dn.divide(10000))).clip(region)
    latest = masked.select("T").max().rename("T")
    obs = masked.select("T").count().rename("OBS")
    dem = ee.Image(DEM_ASSET).select("elevation")
    stack = indices.addBands(dem).addBands(latest).addBands(obs)

    vis = analysis.VIS[overlay]
    overlay_vis = {"bands": [overlay], "min": vis["min"], "max": vis["max"], "palette": vis["palette"]}
    locations = _sample_locations(geom)

    with ThreadPoolExecutor(max_workers=5) as pool:
        f_count = pool.submit(lambda: col.size().getInfo())
        f_tc = pool.submit(_thumb, true_color, TRUE_COLOR_VIS, bbox)
        f_ov = pool.submit(_thumb, indices, overlay_vis, bbox)
        f_dem = pool.submit(_dem_grid, dem, (minx, miny, maxx, maxy))
        f_pts = pool.submit(_points, stack, locations)
        image_count = f_count.result()
        tc_url, ov_url = f_tc.result(), f_ov.result()
        dem_grid = f_dem.result()
        points = f_pts.result()

    simple = geom.simplify(0.004, preserve_topology=True)
    lat_mid = math.radians((miny + maxy) / 2)
    result = {
        "wilaya": row.NAME_1,
        "display_name": row.display_name,
        "dataset": gee_client.S2_COLLECTION,
        "start_date": start,
        "end_date": end,
        "image_count": image_count,
        "cloud_filter": f"CLOUDY_PIXEL_PERCENTAGE < {gee_client.MAX_CLOUD_PCT} + QA60/SCL mask",
        "area_km2": round(float(row.area_km2), 1),
        "bbox": [round(minx, 5), round(miny, 5), round(maxx, 5), round(maxy, 5)],
        "bbox_km": [
            round((maxx - minx) * 111.32 * math.cos(lat_mid), 1),
            round((maxy - miny) * 110.57, 1),
        ],
        "geometry": mapping(simple),
        "texture": {
            "true_color_url": tc_url,
            "true_color_vis": TRUE_COLOR_VIS,
            "overlay_url": ov_url,
            "overlay_index": overlay,
            "overlay_vis": {"min": vis["min"], "max": vis["max"], "palette": ["#" + c for c in vis["palette"]]},
            "dimensions": THUMB_DIM,
            "crs": "EPSG:4326",
            "footprint": "bbox (linear lon/lat), transparent outside the Wilaya boundary",
        },
        "elevation": dem_grid,
        "sample_points": points,
        "pixel_resolution_m": 10,
        "compute_seconds": round(time.time() - t0, 2),
        "cached": False,
    }
    _cache.set(key, result)
    return result
