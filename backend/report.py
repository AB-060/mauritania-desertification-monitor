"""Executive Word (.docx) report for one Wilaya and analysis window.

The report reuses the cached /api/analyze and /satellite-3d computations, so
it reflects exactly the Wilaya, spectral index and date range selected in the
UI. Figures are rendered with matplotlib (Agg); satellite images come from the
Earth Engine thumbnails of the same Sentinel-2 median composite.
"""

from __future__ import annotations

import io
import logging
import math
import os
import tempfile
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

# Serverless file systems are read-only except /tmp: give matplotlib a cache dir there.
os.environ.setdefault("MPLCONFIGDIR", os.path.join(tempfile.gettempdir(), "matplotlib"))

import matplotlib  # noqa: E402

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from docx import Document  # noqa: E402
from docx.enum.section import WD_ORIENT  # noqa: E402
from docx.enum.table import WD_TABLE_ALIGNMENT  # noqa: E402
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK  # noqa: E402
from docx.oxml import OxmlElement  # noqa: E402
from docx.oxml.ns import qn  # noqa: E402
from docx.shared import Cm, Pt, RGBColor  # noqa: E402
from matplotlib.colors import LinearSegmentedColormap  # noqa: E402
from matplotlib.patches import Polygon as MplPolygon  # noqa: E402
from matplotlib.patches import Rectangle  # noqa: E402
from PIL import Image  # noqa: E402

from backend import analysis, gee_client, satellite3d  # noqa: E402

log = logging.getLogger("sahel-sat.report")

# ---------------------------------------------------------------------------
# Visual identity (Blueprint palette, print-friendly)
# ---------------------------------------------------------------------------
NAVY = "0A192F"
ACCENT = "0284C7"
INK = "0F172A"
DIM = "475569"
RULE = "CBD5E1"
ZEBRA = "F1F5F9"
ALERT_HEX = {"LOW": "10B981", "MODERATE": "D97706", "HIGH": "EA580C", "CRITICAL": "DC2626", "UNKNOWN": "64748B"}
ALERT_FR = {"LOW": "FAIBLE", "MODERATE": "MODÉRÉE", "HIGH": "ÉLEVÉE", "CRITICAL": "CRITIQUE", "UNKNOWN": "INDÉTERMINÉE"}
CLASS_FR = {
    "CRITICAL_DESERT": "Désert critique",
    "SPARSE_ARID": "Steppe aride clairsemée",
    "MODERATE_VEGETATION": "Végétation modérée",
    "DENSE_VEGETATION": "Végétation dense",
}
POINT_FR = {
    "CRITICAL_DESERT": "Désert critique",
    "SPARSE_ARID": "Aride clairsemé",
    "MODERATE_VEG": "Végétation modérée",
    "DENSE_VEG": "Végétation dense",
    "UNKNOWN": "Non mesuré",
}
POINT_COLOR = {
    "CRITICAL_DESERT": "#DC2626",
    "SPARSE_ARID": "#D97706",
    "MODERATE_VEG": "#10B981",
    "DENSE_VEG": "#0F766E",
    "UNKNOWN": "#64748B",
}
INDEX_FR = {
    "SAVI": "SAVI — indice de végétation ajusté au sol",
    "NDVI": "NDVI — indice de végétation par différence normalisée",
    "NDWI": "NDWI — indice d'eau par différence normalisée",
    "BSI": "BSI — indice de sol nu",
}

# Senegal-river and Great Green Wall belt Wilayas (GADM NAME_1 values).
RIVER_VALLEY = {"Trarza", "Brakna", "Gorgol", "Guidimaka"}
GREEN_WALL = {"Trarza", "Brakna", "Gorgol", "Guidimaka", "Assaba", "Tagant", "HodhelGharbi", "HodhechChargui"}
COASTAL = {"Trarza", "Nouakchott", "DakhletNouadhibou", "Inchiri"}
SAHARAN = {"TirisZemmour", "Adrar", "Inchiri", "DakhletNouadhibou"}

FIG_DPI = 200


def _n(v, digits=3) -> str:
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return "—"
    return f"{v:+.{digits}f}"


def _fr_num(v: float, digits=1) -> str:
    """French number formatting: thin-space thousands, comma decimal."""
    s = f"{v:,.{digits}f}".replace(",", " ").replace(".", ",")
    return s


def _dms(value: float, axis: str) -> str:
    hemi = ("N" if value >= 0 else "S") if axis == "lat" else ("E" if value >= 0 else "O")
    a = abs(value)
    d = int(a)
    m_float = (a - d) * 60
    m = int(m_float)
    s = (m_float - m) * 60
    return f"{d}°{m:02d}′{s:04.1f}″ {hemi}"


# ---------------------------------------------------------------------------
# Data gathering
# ---------------------------------------------------------------------------

def _fetch_png(url: str | None, timeout: float = 50) -> Image.Image | None:
    if not url:
        return None
    try:
        with urllib.request.urlopen(url, timeout=timeout) as resp:  # noqa: S310 - Earth Engine URL
            return Image.open(io.BytesIO(resp.read())).convert("RGBA")
    except Exception as exc:  # noqa: BLE001 - the report degrades gracefully without the image
        log.warning("Thumbnail fetch failed: %s", exc)
        return None


def gather(row, start: str, end: str, index: str) -> dict:
    """Run (or reuse cached) zonal analysis + satellite slab, then fetch the images."""
    with ThreadPoolExecutor(max_workers=2) as pool:
        f_an = pool.submit(analysis.analyze, row, start, end, index)
        f_sat = pool.submit(satellite3d.satellite_3d, row, start, end, index)
        an, sat = f_an.result(), f_sat.result()
    with ThreadPoolExecutor(max_workers=2) as pool:
        f_tc = pool.submit(_fetch_png, sat["texture"]["true_color_url"])
        f_ov = pool.submit(_fetch_png, sat["texture"]["overlay_url"])
        tc, ov = f_tc.result(), f_ov.result()
    return {"analysis": an, "sat": sat, "true_color": tc, "overlay": ov}


# ---------------------------------------------------------------------------
# Figures
# ---------------------------------------------------------------------------

plt.rcParams.update(
    {
        "font.family": "DejaVu Sans",
        "font.size": 8.5,
        "axes.edgecolor": "#334155",
        "axes.labelcolor": "#0F172A",
        "axes.titleweight": "bold",
        "axes.titlesize": 9.5,
        "xtick.color": "#334155",
        "ytick.color": "#334155",
        "grid.color": "#94A3B8",
        "grid.linestyle": ":",
        "grid.linewidth": 0.6,
    }
)


def _png(fig) -> io.BytesIO:
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=FIG_DPI, bbox_inches="tight", facecolor="white")
    plt.close(fig)
    buf.seek(0)
    return buf


def _geom_rings(geom):
    polys = getattr(geom, "geoms", [geom])
    for poly in polys:
        yield list(poly.exterior.coords)


def _map_axes(ax, bbox, title):
    minx, miny, maxx, maxy = bbox
    padx, pady = (maxx - minx) * 0.04, (maxy - miny) * 0.04
    ax.set_xlim(minx - padx, maxx + padx)
    ax.set_ylim(miny - pady, maxy + pady)
    ax.set_aspect(1 / math.cos(math.radians((miny + maxy) / 2)))
    ax.grid(True)
    ax.set_xlabel("Longitude (°)")
    ax.set_ylabel("Latitude (°)")
    ax.set_title(title, loc="left")


def fig_true_color(row, sat, img: Image.Image) -> io.BytesIO:
    minx, miny, maxx, maxy = sat["bbox"]
    rgb = Image.new("RGBA", img.size, (255, 255, 255, 255))
    rgb.alpha_composite(img)
    fig, ax = plt.subplots(figsize=(6.6, 5.2))
    ax.imshow(rgb.convert("RGB"), extent=(minx, maxx, miny, maxy), interpolation="lanczos")
    for ring in _geom_rings(row.geometry):
        xs, ys = zip(*ring)
        ax.plot(xs, ys, color="#0284C7", lw=1.1)
    _map_axes(ax, sat["bbox"], f"Sentinel-2 vraies couleurs (B4/B3/B2) — {row.display_name}")
    return _png(fig)


def fig_location_map(row, sat) -> io.BytesIO:
    minx, miny, maxx, maxy = sat["bbox"]
    fig, ax = plt.subplots(figsize=(6.6, 5.4))
    # Other Wilayas for context, then the target.
    for other in analysis.load_boundaries():
        if other.NAME_1 == row.NAME_1:
            continue
        for ring in _geom_rings(other.geometry):
            ax.add_patch(MplPolygon(ring, closed=True, fc="#F1F5F9", ec="#CBD5E1", lw=0.6, zorder=1))
    for ring in _geom_rings(row.geometry):
        ax.add_patch(MplPolygon(ring, closed=True, fc="#E0F2FE", ec="#0A192F", lw=1.4, zorder=2))
    ax.add_patch(
        Rectangle((minx, miny), maxx - minx, maxy - miny, fill=False, ec="#DC2626", lw=1.0, ls="--", zorder=3)
    )
    for p in sat["sample_points"]:
        c = POINT_COLOR.get(p["status"], "#64748B")
        ax.scatter(p["longitude"], p["latitude"], s=34, c=c, edgecolors="#0F172A", linewidths=0.6, zorder=5)
        ax.annotate(
            f"P{p['id']:02d}",
            (p["longitude"], p["latitude"]),
            xytext=(4, 3),
            textcoords="offset points",
            fontsize=6.8,
            fontweight="bold",
            color="#0F172A",
            zorder=6,
        )
    _map_axes(ax, sat["bbox"], f"Carte de localisation — {row.display_name}")
    note = (
        f"Emprise (bbox) : {minx:.3f}, {miny:.3f}, {maxx:.3f}, {maxy:.3f}\n"
        f"Superficie : {_fr_num(sat['area_km2'], 0)} km²   ·   {len(sat['sample_points'])} points d'échantillonnage\n"
        f"Projection : WGS 84 (EPSG:4326)"
    )
    ax.text(
        0.01, 0.01, note, transform=ax.transAxes, fontsize=7, va="bottom", ha="left",
        bbox={"boxstyle": "square,pad=0.4", "fc": "white", "ec": "#94A3B8", "lw": 0.6}, zorder=7,
    )
    # Legend for point classes present.
    present = []
    for key in ("CRITICAL_DESERT", "SPARSE_ARID", "MODERATE_VEG", "DENSE_VEG"):
        if any(p["status"] == key for p in sat["sample_points"]):
            present.append(
                ax.scatter([], [], s=34, c=POINT_COLOR[key], edgecolors="#0F172A", linewidths=0.6, label=POINT_FR[key])
            )
    present.append(ax.plot([], [], color="#DC2626", ls="--", lw=1.0, label="Emprise (bbox)")[0])
    # Legend and north arrow sit outside the frame so they never hide a sample point.
    ax.legend(
        handles=present, loc="upper center", bbox_to_anchor=(0.5, -0.11), ncol=len(present), fontsize=7,
        frameon=False, columnspacing=1.2, handletextpad=0.4,
    )
    ax.annotate(
        "N", xy=(1.035, 1.0), xytext=(1.035, 0.90), xycoords="axes fraction", ha="center", fontsize=9,
        fontweight="bold", arrowprops={"arrowstyle": "-|>", "color": "#0F172A", "lw": 1.2}, annotation_clip=False,
    )
    return _png(fig)


def fig_index_heatmap(row, sat, img: Image.Image, index: str) -> io.BytesIO:
    minx, miny, maxx, maxy = sat["bbox"]
    vis = analysis.VIS[index]
    rgb = Image.new("RGBA", img.size, (255, 255, 255, 255))
    rgb.alpha_composite(img)
    fig, ax = plt.subplots(figsize=(6.6, 5.2))
    ax.imshow(rgb.convert("RGB"), extent=(minx, maxx, miny, maxy), interpolation="nearest")
    for ring in _geom_rings(row.geometry):
        xs, ys = zip(*ring)
        ax.plot(xs, ys, color="#0F172A", lw=0.9)
    _map_axes(ax, sat["bbox"], f"Carte {index} (médiane Sentinel-2, 10 m) — {row.display_name}")
    cmap = LinearSegmentedColormap.from_list(index, ["#" + c for c in vis["palette"]])
    sm = plt.cm.ScalarMappable(cmap=cmap, norm=plt.Normalize(vis["min"], vis["max"]))
    cb = fig.colorbar(sm, ax=ax, fraction=0.035, pad=0.02)
    cb.set_label(index)
    return _png(fig)


def fig_trend(an) -> io.BytesIO:
    trend = an["trend"]
    months = [t["month"] for t in trend]
    x = list(range(len(months)))
    fig, ax = plt.subplots(figsize=(6.8, 2.9))

    def series(key):
        return [t.get(key) if t.get(key) is not None else float("nan") for t in trend]

    ax.plot(x, series("savi"), marker="o", ms=3.5, color="#10B981", lw=1.8, label="SAVI (végétation)")
    ax.plot(x, series("bsi"), marker="s", ms=3.2, color="#DC2626", lw=1.8, label="BSI (sol nu)")
    if an["index"] not in ("SAVI", "BSI"):
        ax.plot(x, series("value"), marker="^", ms=3.2, color="#0284C7", lw=1.5, label=an["index"])
    ax.set_xticks(x)
    ax.set_xticklabels([m[2:].replace("-", "/") if m else "" for m in months], rotation=0, fontsize=7.5)
    ax.grid(True)
    ax.set_ylabel("Valeur moyenne de l'indice")
    ax.set_title("Évolution mensuelle sur 12 mois (moyenne zonale)", loc="left")
    ax2 = ax.twinx()
    ax2.bar(x, [t.get("images") or 0 for t in trend], color="#94A3B8", alpha=0.25, width=0.6, label="Scènes / mois")
    ax2.set_ylabel("Scènes valides")
    ax2.set_zorder(0)
    ax.set_zorder(1)
    ax.patch.set_visible(False)
    h1, l1 = ax.get_legend_handles_labels()
    h2, l2 = ax2.get_legend_handles_labels()
    ax.legend(h1 + h2, l1 + l2, loc="upper center", bbox_to_anchor=(0.5, -0.12), fontsize=7, ncol=4, frameon=False)
    return _png(fig)


def formula_png(tex: str, size: float = 15) -> io.BytesIO:
    fig = plt.figure(figsize=(0.01, 0.01))
    fig.text(0, 0, f"${tex}$", fontsize=size, color="#0F172A")
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=300, bbox_inches="tight", pad_inches=0.06, facecolor="white")
    plt.close(fig)
    buf.seek(0)
    return buf


# ---------------------------------------------------------------------------
# docx helpers
# ---------------------------------------------------------------------------

def _shade(cell, hex_fill: str) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hex_fill)
    tc_pr.append(shd)


def _cell_margins(table, cm: float = 0.12) -> None:
    tbl_pr = table._tbl.tblPr
    mar = OxmlElement("w:tblCellMar")
    for side in ("top", "bottom", "left", "right"):
        el = OxmlElement(f"w:{side}")
        el.set(qn("w:w"), str(int(cm * 567)))
        el.set(qn("w:type"), "dxa")
        mar.append(el)
    tbl_pr.append(mar)


def _borders(table, color: str = RULE) -> None:
    tbl_pr = table._tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), "4")
        el.set(qn("w:color"), color)
        borders.append(el)
    tbl_pr.append(borders)


def _run(par, text, *, bold=False, size=None, color=None, italic=False, font=None):
    r = par.add_run(text)
    r.bold, r.italic = bold, italic
    if size:
        r.font.size = Pt(size)
    if color:
        r.font.color.rgb = RGBColor.from_string(color)
    if font:
        r.font.name = font
        r._element.rPr.rFonts.set(qn("w:eastAsia"), font)
    return r


def _para(doc, text="", *, size=10, color=INK, bold=False, align=None, space_after=4, italic=False):
    p = doc.add_paragraph()
    if text:
        _run(p, text, size=size, color=color, bold=bold, italic=italic)
    p.paragraph_format.space_after = Pt(space_after)
    if align:
        p.alignment = align
    return p


def _heading(doc, text: str, level: int = 1):
    h = doc.add_heading(level=level)
    _run(h, text, color=NAVY if level == 1 else ACCENT, size=15 if level == 1 else 12, bold=True)
    h.paragraph_format.space_before = Pt(12 if level == 1 else 8)
    h.paragraph_format.space_after = Pt(5)
    return h


def _table(doc, header: list[str], rows: list[list[str]], widths_cm: list[float] | None = None,
           align_right_from: int = 1, font_size: float = 8.5, color_col: dict | None = None):
    t = doc.add_table(rows=1, cols=len(header))
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    _borders(t)
    _cell_margins(t, 0.08)
    for i, h in enumerate(header):
        c = t.rows[0].cells[i]
        _shade(c, NAVY)
        p = c.paragraphs[0]
        _run(p, h, bold=True, size=font_size, color="FFFFFF")
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    for r_i, row in enumerate(rows):
        cells = t.add_row().cells
        for i, val in enumerate(row):
            p = cells[i].paragraphs[0]
            color = (color_col or {}).get((r_i, i), INK)
            _run(p, val, size=font_size, color=color, bold=(color != INK))
            p.alignment = WD_ALIGN_PARAGRAPH.RIGHT if i >= align_right_from else WD_ALIGN_PARAGRAPH.LEFT
            if r_i % 2 == 1:
                _shade(cells[i], ZEBRA)
    # Keep each row on one page.
    for row_ in t.rows:
        cant = OxmlElement("w:cantSplit")
        cant.set(qn("w:val"), "true")
        row_._tr.get_or_add_trPr().append(cant)
    # Repeat the header row on each page.
    tr_pr = t.rows[0]._tr.get_or_add_trPr()
    th = OxmlElement("w:tblHeader")
    th.set(qn("w:val"), "true")
    tr_pr.append(th)
    if widths_cm:
        _fixed_widths(t, widths_cm)
    return t


def _fixed_widths(table, widths_cm: list[float]) -> None:
    """Fixed table layout with explicit grid widths (Word and LibreOffice both honour it)."""
    table.autofit = False
    tbl_pr = table._tbl.tblPr
    layout = OxmlElement("w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    tbl_pr.append(layout)
    for i, w in enumerate(widths_cm):
        table.columns[i].width = Cm(w)
        for cell in table.columns[i].cells:
            cell.width = Cm(w)


def _figure(doc, buf: io.BytesIO, caption: str, width_cm: float = 16.0):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.add_run().add_picture(buf, width=Cm(width_cm))
    p.paragraph_format.space_after = Pt(2)
    cap = _para(doc, caption, size=8.5, color=DIM, italic=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=10)
    return cap


def _badge(doc, text: str, fill: str, size: float = 9, width_cm: float | None = None):
    t = doc.add_table(rows=1, cols=1)
    t.alignment = WD_TABLE_ALIGNMENT.LEFT
    _cell_margins(t, 0.15)
    c = t.rows[0].cells[0]
    _shade(c, fill)
    _run(c.paragraphs[0], text, bold=True, size=size, color="FFFFFF")
    if width_cm:
        c.width = Cm(width_cm)
    return t


def _page_number_footer(section, label: str) -> None:
    p = section.footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _run(p, f"{label}   ·   page ", size=7.5, color=DIM)
    r = p.add_run()
    for kind, text in (("begin", None), (None, "PAGE"), ("end", None)):
        if kind:
            fld = OxmlElement("w:fldChar")
            fld.set(qn("w:fldCharType"), kind)
            r._r.append(fld)
        else:
            instr = OxmlElement("w:instrText")
            instr.set(qn("xml:space"), "preserve")
            instr.text = text
            r._r.append(instr)
    r.font.size = Pt(7.5)


# ---------------------------------------------------------------------------
# Narrative
# ---------------------------------------------------------------------------

def _trend_direction(trend: list[dict], key: str) -> float | None:
    vals = [t.get(key) for t in trend if t.get(key) is not None]
    if len(vals) < 6:
        return None
    k = max(2, len(vals) // 4)
    return sum(vals[-k:]) / k - sum(vals[:k]) / k


def executive_summary(row, an, sat) -> str:
    m = an["metrics"]
    z = an["zonal"]["class_breakdown_pct"]
    level = an["alert_level"]
    savi, bsi, ndwi = m["SAVI"]["mean"], m["BSI"]["mean"], m["NDWI"]["mean"]
    desert = (z.get("CRITICAL_DESERT") or 0) + (z.get("SPARSE_ARID") or 0)
    veg = (z.get("MODERATE_VEGETATION") or 0) + (z.get("DENSE_VEGETATION") or 0)
    area = an["area_km2"]
    d_savi = _trend_direction(an["trend"], "savi")

    pressure = {
        "LOW": "une pression de désertification faible",
        "MODERATE": "une pression de désertification modérée",
        "HIGH": "une pression de désertification élevée",
        "CRITICAL": "une pression de désertification critique",
    }.get(level, "un niveau de pression indéterminé")
    parts = [
        f"Sur la période du {an['start_date']} au {an['end_date']}, l'analyse de {an['image_count']} scènes "
        f"Sentinel-2 (couverture nuageuse < 15 %, masque QA60/SCL) couvrant la Wilaya de {row.display_name} "
        f"({_fr_num(area, 0)} km²) révèle {pressure}.",
        f"Le SAVI moyen s'établit à {_n(savi)} et l'indice de sol nu BSI à {_n(bsi)} ; "
        f"{_fr_num(desert)} % du territoire relève des classes « désert critique » ou « steppe aride », "
        f"soit environ {_fr_num(desert / 100 * area, 0)} km², contre {_fr_num(veg)} % de couvert végétal "
        f"modéré à dense.",
    ]
    if d_savi is not None:
        if d_savi > 0.01:
            parts.append(
                f"La tendance mensuelle sur 12 mois est favorable (SAVI en hausse de {d_savi:+.3f} entre le début "
                "et la fin de la série), cohérente avec une réponse saisonnière de la végétation."
            )
        elif d_savi < -0.01:
            parts.append(
                f"La tendance sur 12 mois est défavorable (SAVI en baisse de {d_savi:+.3f}), signal d'un "
                "dessèchement du couvert à surveiller."
            )
        else:
            parts.append("Le SAVI reste globalement stable sur les 12 derniers mois.")
    if ndwi is not None and ndwi > -0.05:
        parts.append(f"Le NDWI moyen ({_n(ndwi)}) signale une humidité de surface notable (eaux libres ou zones humides).")
    crit_pts = sum(1 for p in sat["sample_points"] if p["status"] == "CRITICAL_DESERT")
    parts.append(
        f"Sur les {len(sat['sample_points'])} points de contrôle relevés à 10 m de résolution, {crit_pts} sont "
        "classés en désert critique."
    )
    return " ".join(parts)


def recommendations(row, an) -> list[tuple[str, str]]:
    level = an["alert_level"]
    m = an["metrics"]
    name = row.NAME_1
    recs: list[tuple[str, str]] = []
    if level in ("HIGH", "CRITICAL") or (m["BSI"]["mean"] or 0) > 0.24:
        recs.append((
            "Fixation des dunes et lutte contre l'ensablement",
            "Installer des palissades mécaniques (tiges de Leptadenia, Euphorbia balsamifera) puis une fixation "
            "biologique par Prosopis juliflora, Acacia raddiana et Panicum turgidum sur les cordons dunaires "
            "actifs, en priorité autour des axes routiers, des oasis et des points d'eau.",
        ))
    if name in GREEN_WALL:
        recs.append((
            "Grande Muraille Verte",
            "Inscrire les zones classées « steppe aride » dans les parcelles de reboisement de la Grande Muraille "
            "Verte : demi-lunes et zaï pour la récupération des eaux de ruissellement, plantations d'Acacia "
            "senegal (gomme arabique) et de Balanites aegyptiaca, mises en défens de 3 à 5 ans.",
        ))
    recs.append((
        "Gestion pastorale",
        "Organiser la rotation des parcours et des charges animales selon la productivité indiquée par le SAVI ; "
        "éviter la concentration du bétail autour des forages, cause principale de dégradation en auréole, "
        "et établir des couloirs de transhumance balisés.",
    ))
    if name in RIVER_VALLEY:
        recs.append((
            "Agriculture de la vallée du fleuve Sénégal",
            "Optimiser les périmètres irrigués (drainage pour limiter la salinisation, réhabilitation des "
            "aménagements), et protéger les cultures de décrue (walo) par des brise-vent arborés.",
        ))
    if name in COASTAL:
        recs.append((
            "Protection du littoral et des zones urbaines",
            "Consolider le cordon dunaire littoral et la ceinture verte de Nouakchott contre l'ensablement et "
            "les submersions marines ; proscrire les prélèvements de sable sur le cordon.",
        ))
    if name in SAHARAN:
        recs.append((
            "Oasis et points d'eau sahariens",
            "Protéger les palmeraies (brise-vent, gestion économe des nappes par goutte-à-goutte) et surveiller "
            "l'avancée des ergs vers les oasis à l'aide du BSI.",
        ))
    if (m["NDWI"]["mean"] or -1) > -0.15:
        recs.append((
            "Gestion de l'eau de surface",
            "Valoriser les mares et oueds temporaires repérés par le NDWI : petits barrages et seuils "
            "d'épandage pour la recharge des nappes et l'abreuvement du bétail.",
        ))
    recs.append((
        "Suivi satellitaire",
        f"Reproduire cette analyse chaque trimestre ; déclencher une alerte si le BSI moyen dépasse "
        f"{0.24:.2f} ou si le SAVI baisse de plus de 0,02 d'une saison à l'autre, et vérifier sur le terrain "
        "les points classés en désert critique.",
    ))
    return recs


# ---------------------------------------------------------------------------
# Document
# ---------------------------------------------------------------------------

def build_docx(row, start: str, end: str, index: str) -> bytes:
    data = gather(row, start, end, index)
    an, sat = data["analysis"], data["sat"]
    m = an["metrics"]
    level = an["alert_level"]
    generated = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

    doc = Document()
    sec = doc.sections[0]
    sec.orientation = WD_ORIENT.PORTRAIT
    sec.page_width, sec.page_height = Cm(21.0), Cm(29.7)
    sec.left_margin = sec.right_margin = Cm(2.0)
    sec.top_margin, sec.bottom_margin = Cm(1.8), Cm(1.8)
    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), "Calibri")
    normal.font.size = Pt(10)
    doc.core_properties.title = f"SAHEL-SAT — Rapport {row.display_name} {start} → {end}"
    doc.core_properties.author = "SAHEL-SAT // MRT-OSINT"
    doc.core_properties.subject = "Surveillance satellitaire de la désertification en Mauritanie"

    hp = sec.header.paragraphs[0]
    _run(hp, f"SAHEL-SAT // MRT-OSINT   ·   {row.display_name}   ·   {start} → {end}   ·   {index}", size=7.5, color=DIM)
    _page_number_footer(sec, f"Rapport généré le {generated} · Copernicus Sentinel-2 / Google Earth Engine")

    # ---------------- Page 1: cover & situation summary ----------------
    _badge(doc, "SAHEL-SAT // MRT-OSINT — SURVEILLANCE SATELLITAIRE & DÉSERTIFICATION EN MAURITANIE", NAVY, 9.5)
    _para(doc, "", space_after=14)
    _para(doc, "RAPPORT EXÉCUTIF DE SITUATION", size=11, color=ACCENT, bold=True, space_after=2)
    _para(doc, f"Wilaya de {row.display_name}", size=26, color=NAVY, bold=True, space_after=4)
    _para(doc, "Végétation, humidité et pression de désertification par télédétection Sentinel-2",
          size=11.5, color=DIM, space_after=14)

    t = doc.add_table(rows=0, cols=2)
    _borders(t)
    _cell_margins(t, 0.12)
    cover_rows = [
        ("Période d'observation", f"{an['start_date']} → {an['end_date']}"),
        ("Indice spectral actif", INDEX_FR.get(index, index)),
        ("Niveau d'alerte", f"{level} — pression {ALERT_FR.get(level, level).lower()}"),
        ("Scènes Sentinel-2 retenues", f"{an['image_count']} (CLOUDY_PIXEL_PERCENTAGE < 15 %, masque QA60 + SCL)"),
        ("Superficie de la Wilaya", f"{_fr_num(an['area_km2'], 0)} km²"),
        ("Emprise (minLon, minLat, maxLon, maxLat)", ", ".join(f"{v:.4f}" for v in sat["bbox"])),
        ("Date de génération", generated),
    ]
    for k, v in cover_rows:
        cells = t.add_row().cells
        _shade(cells[0], ZEBRA)
        _run(cells[0].paragraphs[0], k, bold=True, size=9.5, color=NAVY)
        is_alert = k == "Niveau d'alerte"
        if is_alert:
            _shade(cells[1], ALERT_HEX.get(level, "64748B"))
        _run(cells[1].paragraphs[0], v, size=9.5, bold=is_alert, color="FFFFFF" if is_alert else INK)
    _fixed_widths(t, [6.0, 11.0])
    _para(doc, "", space_after=8)

    kp = doc.add_table(rows=2, cols=4)
    kp.alignment = WD_TABLE_ALIGNMENT.CENTER
    _borders(kp)
    _cell_margins(kp, 0.12)
    kpis = [("SAVI moyen", m["SAVI"]["mean"], "10B981"), ("NDVI moyen", m["NDVI"]["mean"], "10B981"),
            ("BSI moyen", m["BSI"]["mean"], "DC2626" if (m["BSI"]["mean"] or 0) > 0.24 else "D97706"),
            ("NDWI moyen", m["NDWI"]["mean"], "0284C7")]
    for i, (label, v, col) in enumerate(kpis):
        _shade(kp.rows[0].cells[i], ZEBRA)
        p0 = kp.rows[0].cells[i].paragraphs[0]
        _run(p0, label.upper(), bold=True, size=8, color=DIM)
        p0.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p1 = kp.rows[1].cells[i].paragraphs[0]
        _run(p1, _n(v, 4), bold=True, size=17, color=col, font="Consolas")
        p1.alignment = WD_ALIGN_PARAGRAPH.CENTER

    _heading(doc, "Synthèse de situation", 2)
    p = _para(doc, executive_summary(row, an, sat), size=10.5, space_after=6)
    p.paragraph_format.line_spacing = 1.2
    p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)

    # ---------------- Section 1: location & imagery ----------------
    _heading(doc, "1. Localisation géographique & cartographie satellitaire")
    _para(
        doc,
        f"La Wilaya de {row.display_name} s'étend entre {_dms(sat['bbox'][1], 'lat')} et "
        f"{_dms(sat['bbox'][3], 'lat')} de latitude, et entre {_dms(sat['bbox'][0], 'lon')} et "
        f"{_dms(sat['bbox'][2], 'lon')} de longitude, soit une emprise de {sat['bbox_km'][0]} × "
        f"{sat['bbox_km'][1]} km pour une superficie de {_fr_num(sat['area_km2'], 0)} km². Le relief SRTM varie "
        f"de {sat['elevation']['min']} à {sat['elevation']['max']} m.",
        size=10, space_after=8,
    ).alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    fig_no = 1
    if data["true_color"] is not None:
        _figure(doc, fig_true_color(row, sat, data["true_color"]),
                f"Figure {fig_no} — Composite médian Sentinel-2 en vraies couleurs (B4/B3/B2, 0–3000, γ 1,3), "
                f"découpé sur la limite de la Wilaya, {start} → {end}.", 14.5)
    else:
        _para(doc, "Image vraies couleurs indisponible (rendu Earth Engine expiré) — relancer l'export.",
              color="DC2626", italic=True)
    fig_no += 1
    _figure(doc, fig_location_map(row, sat),
            f"Figure {fig_no} — Carte de localisation : limite de la Wilaya, emprise, grille de coordonnées "
            f"et points d'échantillonnage P01–P{len(sat['sample_points']):02d} colorés par classe locale.", 14.5)
    fig_no += 1
    if data["overlay"] is not None:
        _figure(doc, fig_index_heatmap(row, sat, data["overlay"], index),
                f"Figure {fig_no} — Carte de l'indice {index} issue du même composite médian.", 14.5)
        fig_no += 1

    # ---------------- Section 2: science ----------------
    _heading(doc, "2. Démonstration scientifique & formules spectrales")
    _para(
        doc,
        "Les indices sont calculés sur la réflectance de surface (niveau 2A) divisée par 10 000, pixel par "
        "pixel, puis agrégés par médiane temporelle. Les bandes Sentinel-2 utilisées sont B2 (bleu, 490 nm), "
        "B3 (vert, 560 nm), B4 (rouge, 665 nm), B8 (proche infrarouge, 842 nm) et B11 (infrarouge à ondes "
        "courtes SWIR1, 1 610 nm).",
        space_after=6,
    ).alignment = WD_ALIGN_PARAGRAPH.JUSTIFY

    blocks = [
        (
            "SAVI — Soil-Adjusted Vegetation Index (Huete, 1988)",
            r"SAVI = \frac{NIR - Red}{NIR + Red + L} \times (1 + L) = \frac{B8 - B4}{B8 + B4 + 0.5} \times 1.5",
            "Avec L = 0,5, facteur de correction de la brillance du sol. En Mauritanie, les sables sahariens "
            "très réfléchissants dans le rouge et le proche infrarouge biaisent le NDVI : sur un couvert "
            "clairsemé, le signal du sol domine et la pente de la « droite des sols » fausse le rapport. Le "
            "terme L déplace l'origine des isolignes de végétation vers le point de convergence des sols, ce qui "
            "réduit la sensibilité au fond sableux. C'est l'indice de référence de ce rapport pour estimer la "
            "densité de végétation en milieu aride.",
        ),
        (
            "NDVI — Normalized Difference Vegetation Index (Rouse et al., 1974)",
            r"NDVI = \frac{NIR - Red}{NIR + Red} = \frac{B8 - B4}{B8 + B4}",
            "Mesure la vigueur photosynthétique : la chlorophylle absorbe le rouge et la structure foliaire "
            "réfléchit le proche infrarouge. Valeurs typiques : < 0,1 sol nu, 0,1–0,3 steppe, > 0,4 végétation "
            "dense. Il sature peu en milieu sahélien mais reste sensible à la couleur du sol.",
        ),
        (
            "NDWI — Normalized Difference Water Index (McFeeters, 1996)",
            r"NDWI = \frac{Green - NIR}{Green + NIR} = \frac{B3 - B8}{B3 + B8}",
            "Met en évidence l'eau libre et l'humidité de surface (mares, oueds, fleuve Sénégal, sebkhas en eau) : "
            "valeurs positives sur l'eau, négatives sur la végétation et le sol sec.",
        ),
        (
            "BSI — Bare Soil Index (Rikimaru et al., 2002)",
            r"BSI = \frac{(SWIR_1 + Red) - (NIR + Blue)}{(SWIR_1 + Red) + (NIR + Blue)} = "
            r"\frac{(B11 + B4) - (B8 + B2)}{(B11 + B4) + (B8 + B2)}",
            "Le SWIR et le rouge augmentent sur les sols nus et le sable, tandis que le proche infrarouge et le "
            "bleu caractérisent la végétation. Un BSI élevé traduit un sol découvert et une pression "
            "d'ensablement ; au-delà de 0,24 en moyenne zonale, la Wilaya est considérée en alerte élevée.",
        ),
    ]
    for title, tex, text in blocks:
        _heading(doc, title, 2)
        fp = doc.add_paragraph()
        fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        img = formula_png(tex)
        w_px = Image.open(img).size[0]
        img.seek(0)
        fp.add_run().add_picture(img, width=Cm(min(15.5, w_px / 300 * 2.54)))
        _para(doc, text, space_after=6).alignment = WD_ALIGN_PARAGRAPH.JUSTIFY

    _heading(doc, "Capteur et traitement", 2)
    meta = [
        ["Plateforme / capteur", "Sentinel-2A/B/C — MultiSpectral Instrument (MSI)"],
        ["Collection Earth Engine", gee_client.S2_COLLECTION],
        ["Résolution spatiale", "10 m (B2, B3, B4, B8) · 20 m (B11, rééchantillonnée à 10 m)"],
        ["Période", f"{start} → {end}"],
        ["Scènes retenues", str(an["image_count"])],
        ["Filtre nuages", "CLOUDY_PIXEL_PERCENTAGE < 15 %"],
        ["Masque pixel", "QA60 bits 10/11 (nuages opaques, cirrus) + SCL 3, 8, 9, 10, 11 (ombres, nuages, cirrus, neige)"],
        ["Composite", "Médiane temporelle des pixels valides"],
        ["Échelle des statistiques zonales", f"{an['scale_m']} m (reduceRegion, bestEffort)"],
        ["Relief", "SRTM USGS/SRTMGL1_003 (30 m)"],
        ["Seuils de classes (SAVI)", "désert < 0,10 ≤ aride < 0,20 ≤ modéré < 0,35 ≤ dense"],
    ]
    _table(doc, ["Paramètre", "Valeur"], meta, [5.0, 12.0], align_right_from=9)

    # ---------------- Section 3: zonal results ----------------
    _heading(doc, "3. Résultats zonaux & évolution temporelle (12 mois)")
    rows = []
    for b in ("SAVI", "NDVI", "BSI", "NDWI"):
        s = m[b]
        rows.append([b, _n(s["min"]), _n(s["mean"], 4), _n(s["max"]), _n(s["std"]) .replace("+", "")])
    _para(doc, "Tableau 1 — Statistiques zonales des indices (composite médian)", size=9, color=DIM, bold=True)
    _table(doc, ["Indice", "Min", "Moyenne", "Max", "Écart-type"], rows, [3.2, 3.4, 3.4, 3.4, 3.4])
    _para(doc, "", space_after=4)

    z = an["zonal"]
    crows, ccolors = [], {}
    hexes = {"CRITICAL_DESERT": "DC2626", "SPARSE_ARID": "D97706", "MODERATE_VEGETATION": "059669",
             "DENSE_VEGETATION": "0F766E"}
    for i, (k, label) in enumerate(CLASS_FR.items()):
        pct = z["class_breakdown_pct"].get(k)
        crows.append([
            label,
            "—" if pct is None else f"{_fr_num(pct, 2)} %",
            "—" if pct is None else _fr_num(pct / 100 * an["area_km2"], 0),
        ])
        ccolors[(i, 0)] = hexes[k]
    _para(doc, f"Tableau 2 — Répartition de l'occupation du sol (base {z['class_basis']}, seuils "
               f"{' / '.join(str(v) for v in z['class_thresholds'])})", size=9, color=DIM, bold=True)
    _table(doc, ["Classe", "Part (%)", "Superficie (km²)"], crows, [7.0, 4.5, 4.5], color_col=ccolors)
    _para(doc, "", space_after=4)
    _figure(doc, fig_trend(an),
            f"Figure {fig_no} — Moyennes zonales mensuelles du SAVI et du BSI sur les 12 mois se terminant le "
            f"{end} (barres : nombre de scènes valides par mois).", 16.5)

    # ---------------- Section 4: sample points ----------------
    _heading(doc, "4. Relevés GPS détaillés des points d'échantillonnage")
    _para(
        doc,
        "Chaque point correspond à un pixel Sentinel-2 de 10 m échantillonné sur une grille régulière inscrite "
        "dans la Wilaya. Les valeurs proviennent du composite médian de la période ; l'altitude provient du MNT "
        "SRTM ; la date est celle de la dernière acquisition sans nuage sur le pixel.",
        space_after=6,
    ).alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    prows, pcolors = [], {}
    for i, p in enumerate(sat["sample_points"]):
        prows.append([
            f"P{p['id']:02d}",
            f"{p['latitude']:.5f}\n{_dms(p['latitude'], 'lat')}",
            f"{p['longitude']:.5f}\n{_dms(p['longitude'], 'lon')}",
            "—" if p["elevation"] is None else f"{p['elevation']:.0f}",
            _n(p["savi"]), _n(p["ndvi"]), _n(p["bsi"]), _n(p["ndwi"]),
            p.get("acquisition_date") or "—",
            POINT_FR.get(p["status"], p["status"]),
        ])
        pcolors[(i, 9)] = POINT_COLOR.get(p["status"], "#64748B").lstrip("#")
    _table(
        doc,
        ["Point", "Latitude", "Longitude", "Alt. (m)", "SAVI", "NDVI", "BSI", "NDWI", "Date scène", "Statut"],
        prows,
        [1.0, 2.15, 2.15, 1.0, 1.25, 1.25, 1.25, 1.25, 1.85, 2.85],
        font_size=7.2,
        color_col=pcolors,
    )

    # ---------------- Section 5: recommendations ----------------
    _heading(doc, "5. Recommandations opérationnelles")
    _para(
        doc,
        f"Recommandations adaptées au niveau d'alerte {level} ({ALERT_FR.get(level, level).lower()}) et au "
        f"contexte géographique de la Wilaya de {row.display_name} :",
        space_after=6,
    )
    for i, (title, text) in enumerate(recommendations(row, an), 1):
        p = doc.add_paragraph(style="List Number")
        _run(p, f"{title}. ", bold=True, color=NAVY)
        _run(p, text)
        p.paragraph_format.space_after = Pt(4)
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY

    _para(doc, "", space_after=6)
    _para(
        doc,
        "Sources : Copernicus Sentinel-2 (ESA), traitement Google Earth Engine ; limites administratives GADM ; "
        "relief NASA SRTM. Les seuils de classes sont des heuristiques sahéliennes à valider par des relevés de "
        "terrain.",
        size=8, color=DIM, italic=True,
    )

    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def report_filename(row, start: str, end: str) -> str:
    return f"SAHEL-SAT_{row.display_name.replace(' ', '_')}_{start}_{end}.docx"
