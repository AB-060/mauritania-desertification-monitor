"""Phase-1 smoke test: GEE auth + Sentinel-2 SR pipeline over Trarza Wilaya.

Run from the repo root:  .venv/bin/python backend/test_gee.py
"""

import sys
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import ee  # noqa: E402
import geopandas as gpd  # noqa: E402
from shapely.geometry import mapping  # noqa: E402

from backend import gee_client  # noqa: E402

WILAYA = "Trarza"


def main() -> int:
    print(f"> AUTH  project={gee_client.project_id()} ...", end=" ")
    gee_client.initialize()
    print("OK")

    gdf = gpd.read_file(gee_client.boundaries_path())
    print(f"> GEOJSON  {len(gdf)} wilayas loaded (NAME_1)")
    row = gdf[gdf["NAME_1"].str.lower() == WILAYA.lower()]
    if row.empty:
        print(f"! {WILAYA} not found in NAME_1")
        return 1
    geom = row.geometry.iloc[0].buffer(0)
    region = ee.Geometry(mapping(geom))

    end = date.today()
    start = end - timedelta(days=90)
    composite, col = gee_client.index_composite(region, start.isoformat(), end.isoformat())
    count = col.size().getInfo()
    print(f"> S2_SR_HARMONIZED  {start} -> {end}  CLOUDY_PIXEL_PERCENTAGE<15  images={count}")
    if count == 0:
        print("! no images found")
        return 1

    stats = composite.select(["SAVI", "NDVI"]).reduceRegion(
        reducer=ee.Reducer.mean(),
        geometry=region,
        scale=250,
        maxPixels=1e10,
        bestEffort=True,
        tileScale=4,
    ).getInfo()
    print(f"> TRARZA  MEAN_SAVI={stats['SAVI']:.4f}  MEAN_NDVI={stats['NDVI']:.4f}")
    print("> PIPELINE OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
