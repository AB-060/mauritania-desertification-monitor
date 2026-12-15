"""SAHEL-SAT // MRT-OSINT — FastAPI geospatial backend.

Run from the repo root:  uvicorn backend.main:app --reload --port 8000
"""

from __future__ import annotations

import json
import logging
import os
import threading
from contextlib import asynccontextmanager
from datetime import date
from typing import Literal

from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware

from backend import analysis, gee_client, report, satellite3d

log = logging.getLogger("sahel-sat")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

_gee_error: str | None = None


def _try_init() -> bool:
    global _gee_error
    try:
        gee_client.initialize()
        _gee_error = None
        return True
    except Exception as exc:  # noqa: BLE001 - surfaced via /api/health
        _gee_error = f"{type(exc).__name__}: {exc}"
        log.error("GEE init failed: %s", _gee_error)
        return False


def _warm_summary() -> None:
    try:
        analysis.national_summary()
        log.info("National Wilaya summary cached")
    except Exception as exc:  # noqa: BLE001
        log.warning("Summary warm-up failed: %s", exc)


@asynccontextmanager
async def lifespan(_: FastAPI):
    analysis.load_boundaries()
    if _try_init():
        threading.Thread(target=_warm_summary, daemon=True).start()
    yield


app = FastAPI(title="SAHEL-SAT // MRT-OSINT", version="2.6.0", lifespan=lifespan)

_origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in _origins if o.strip()],
    allow_methods=["GET"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)


@app.get("/api/health")
def health():
    connected = gee_client.is_initialized() or _try_init()
    return {
        "status": "ONLINE" if connected else "DEGRADED",
        "gee_connected": connected,
        "gee_error": None if connected else _gee_error,
        "project_id": gee_client.project_id(),
        "dataset": gee_client.S2_COLLECTION,
        "wilaya_count": len(analysis.load_boundaries()),
        "summary_ready": analysis.summary_if_ready() is not None,
    }


@app.get("/api/wilayas")
def wilayas(wait: bool = Query(True, description="Block until the national GEE summary is computed")):
    summary = None
    try:
        summary = analysis.national_summary() if wait else analysis.summary_if_ready()
    except Exception as exc:  # noqa: BLE001 - boundaries still useful without stats
        log.warning("Summary unavailable: %s", exc)
    stats = (summary or {}).get("wilayas", {})

    features = []
    for i, row in enumerate(analysis.load_boundaries()):
        s = stats.get(row["NAME_1"], {})
        pt = row.geometry.representative_point()
        features.append(
            {
                "type": "Feature",
                "geometry": json.loads(
                    json.dumps(row.geometry.simplify(0.003, preserve_topology=True).__geo_interface__)
                ),
                "properties": {
                    "id": i + 1,
                    "NAME_1": row["NAME_1"],
                    "display_name": row["display_name"],
                    "area_km2": round(float(row["area_km2"]), 1),
                    "label_point": [round(pt.x, 4), round(pt.y, 4)],
                    "mean_savi": s.get("mean_savi"),
                    "mean_ndvi": s.get("mean_ndvi"),
                    "mean_ndwi": s.get("mean_ndwi"),
                    "mean_bsi": s.get("mean_bsi"),
                    "vegetation_pct": s.get("vegetation_pct"),
                    "alert_level": s.get("alert_level", "PENDING"),
                },
            }
        )
    return {
        "type": "FeatureCollection",
        "features": features,
        "count": len(features),
        "summary_window": {
            "start_date": (summary or {}).get("start_date"),
            "end_date": (summary or {}).get("end_date"),
        },
        "summary_ready": summary is not None,
    }


@app.get("/api/analyze/{wilaya_name}")
def analyze(
    wilaya_name: str,
    start_date: date | None = Query(None, description="YYYY-MM-DD, default today-90d"),
    end_date: date | None = Query(None, description="YYYY-MM-DD, default today"),
    index: Literal["SAVI", "NDVI", "NDWI", "BSI"] = Query("SAVI"),
):
    row = analysis.find_wilaya(wilaya_name)
    if row is None:
        raise HTTPException(404, f"Unknown wilaya '{wilaya_name}'")
    d_start, d_end = analysis.default_window()
    start = start_date.isoformat() if start_date else d_start
    end = end_date.isoformat() if end_date else d_end
    if start >= end:
        raise HTTPException(422, "start_date must be before end_date")
    if start < "2017-03-28":
        raise HTTPException(422, "Sentinel-2 SR harmonized coverage begins 2017-03-28")

    if not (gee_client.is_initialized() or _try_init()):
        raise HTTPException(503, f"Earth Engine unavailable: {_gee_error}")
    try:
        result = analysis.analyze(row, start, end, index)
    except Exception as exc:  # noqa: BLE001
        log.exception("Analysis failed")
        raise HTTPException(502, f"Earth Engine computation failed: {exc}") from exc
    if result["image_count"] == 0:
        raise HTTPException(404, "No Sentinel-2 scenes under 15% cloud for this window")
    return result


@app.get("/api/wilaya/{wilaya_name}/satellite-3d")
def satellite_3d(
    wilaya_name: str,
    start_date: date | None = Query(None, description="YYYY-MM-DD, default today-90d"),
    end_date: date | None = Query(None, description="YYYY-MM-DD, default today"),
    overlay: Literal["SAVI", "NDVI", "NDWI", "BSI"] = Query("SAVI", description="Spectral heatmap overlay"),
):
    """Sentinel-2 true-colour texture, SRTM relief and sample pillars for one Wilaya."""
    row = analysis.find_wilaya(wilaya_name)
    if row is None:
        raise HTTPException(404, f"Unknown wilaya '{wilaya_name}'")
    d_start, d_end = analysis.default_window()
    start = start_date.isoformat() if start_date else d_start
    end = end_date.isoformat() if end_date else d_end
    if start >= end:
        raise HTTPException(422, "start_date must be before end_date")
    if start < "2017-03-28":
        raise HTTPException(422, "Sentinel-2 SR harmonized coverage begins 2017-03-28")
    if not (gee_client.is_initialized() or _try_init()):
        raise HTTPException(503, f"Earth Engine unavailable: {_gee_error}")
    try:
        result = satellite3d.satellite_3d(row, start, end, overlay)
    except Exception as exc:  # noqa: BLE001
        log.exception("Satellite 3D build failed")
        raise HTTPException(502, f"Earth Engine computation failed: {exc}") from exc
    if result["image_count"] == 0:
        raise HTTPException(404, "No Sentinel-2 scenes under 15% cloud for this window")
    return result


DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


@app.get("/api/wilaya/{wilaya_name}/report.docx")
def report_docx(
    wilaya_name: str,
    start_date: date | None = Query(None, description="YYYY-MM-DD, default today-90d"),
    end_date: date | None = Query(None, description="YYYY-MM-DD, default today"),
    index: Literal["SAVI", "NDVI", "NDWI", "BSI"] = Query("SAVI"),
):
    """Executive Word report (cover, maps, formulas, zonal results, GPS points, recommendations)."""
    row = analysis.find_wilaya(wilaya_name)
    if row is None:
        raise HTTPException(404, f"Unknown wilaya '{wilaya_name}'")
    d_start, d_end = analysis.default_window()
    start = start_date.isoformat() if start_date else d_start
    end = end_date.isoformat() if end_date else d_end
    if start >= end:
        raise HTTPException(422, "start_date must be before end_date")
    if start < "2017-03-28":
        raise HTTPException(422, "Sentinel-2 SR harmonized coverage begins 2017-03-28")
    if not (gee_client.is_initialized() or _try_init()):
        raise HTTPException(503, f"Earth Engine unavailable: {_gee_error}")
    try:
        content = report.build_docx(row, start, end, index)
    except Exception as exc:  # noqa: BLE001
        log.exception("Report generation failed")
        raise HTTPException(502, f"Report generation failed: {exc}") from exc
    filename = report.report_filename(row, start, end)
    return Response(
        content,
        media_type=DOCX_MIME,
        headers={"Content-Disposition": f'attachment; filename="{filename}"', "Cache-Control": "no-store"},
    )
