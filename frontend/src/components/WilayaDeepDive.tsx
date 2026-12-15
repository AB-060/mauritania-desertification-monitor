"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ControlBar, OfflineOverlay, useGeeLog } from "./Hud";
import NoWebGL from "./NoWebGL";
import TelemetryHud from "./TelemetryHud";
import type { PillarMetric, TexState, TextureMode } from "./WilayaSlab3D";
import { ApiError, api } from "@/lib/api";
import { fmt } from "@/lib/format";
import { BlueprintShell, statusColor, useBlueprint } from "@/lib/theme";
import type { Analysis, Health, IndexName, PointStatus, SamplePoint, Satellite3D } from "@/lib/types";
import { hasWebGL } from "@/lib/webgl";
import { type AnalysisWindow, WILAYA_SLUGS, dms, windowFromParams, windowQuery } from "@/lib/wilaya";

const alnum = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const isKnownWilaya = (slug: string) => WILAYA_SLUGS.some((w) => alnum(w) === alnum(decodeURIComponent(slug)));

const WilayaSlab3D = dynamic(() => import("./WilayaSlab3D"), {
  ssr: false,
  loading: () => null,
});
const Trend3D = dynamic(() => import("./Trend3D"), { ssr: false });

const TEX_LABEL: Record<TexState, string> = { loading: "rendering…", ready: "loaded", error: "failed" };

const STATUS_LABEL: Record<PointStatus, string> = {
  CRITICAL_DESERT: "Critical desert",
  SPARSE_ARID: "Sparse arid",
  MODERATE_VEG: "Moderate vegetation",
  DENSE_VEG: "Dense vegetation",
  UNKNOWN: "Unknown",
};

const LINE = { borderColor: "var(--bp-line)" };

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[112px_1fr] text-[13px]">
      <div className="bp-label flex items-center border-b border-r px-2.5 py-1" style={LINE}>
        {k}
      </div>
      <div className="bp-num border-b px-2.5 py-1" style={LINE}>
        {children}
      </div>
    </div>
  );
}

function Intel({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[92px_1fr] gap-2 py-[3px] text-[13px]">
      <span className="bp-label pt-px">{k}</span>
      <span className="bp-num min-w-0 break-words">{children}</span>
    </div>
  );
}

/** Blueprint specification card for one sample pillar (one 10 m Sentinel-2 pixel). */
function SpecCard({
  p,
  data,
  pinned,
  onClose,
}: {
  p: SamplePoint;
  data: Satellite3D;
  pinned: boolean;
  onClose: () => void;
}) {
  const { palette: P } = useBlueprint();
  const color = statusColor(P, p.status);
  const line = LINE;
  const metric = (k: string, v: number | null, c: string) => (
    <div className="border-b border-r px-2.5 py-1 [&:nth-child(2n)]:border-r-0" style={line}>
      <div className="bp-label">{k}</div>
      <div className="bp-num font-data text-[18px] font-semibold leading-tight" style={{ color: c }}>
        {fmt(v)}
      </div>
    </div>
  );
  return (
    <div className="bp-panel bp-card-in w-[372px] max-w-full" style={{ borderColor: color }}>
      <div className="flex items-center justify-between gap-2 border-b px-2.5 py-2" style={line}>
        <div>
          <div className="bp-title">Pillar P{String(p.id).padStart(2, "0")} · Specification</div>
          <div className="mt-0.5 font-ui text-[13px] font-semibold" style={{ color }}>
            {STATUS_LABEL[p.status]}
          </div>
        </div>
        {pinned ? (
          <button className="bp-btn px-2" onClick={onClose} aria-label="Close specification card">
            ✕
          </button>
        ) : (
          <span className="text-[11.5px] text-bp-dim">click pillar to pin</span>
        )}
      </div>
      <Row k="Latitude">
        <span className="font-semibold">{p.latitude.toFixed(5)}°</span>{" "}
        <span className="text-bp-dim">{dms(p.latitude, "lat")}</span>
      </Row>
      <Row k="Longitude">
        <span className="font-semibold">{p.longitude.toFixed(5)}°</span>{" "}
        <span className="text-bp-dim">{dms(p.longitude, "lon")}</span>
      </Row>
      <div className="grid grid-cols-2">
        {metric("SAVI", p.savi, P.ok)}
        {metric("NDVI", p.ndvi, P.ok)}
        {metric("BSI", p.bsi, p.bsi != null && p.bsi > 0.24 ? P.alert : P.warn)}
        {metric("NDWI", p.ndwi, P.water)}
      </div>
      <Row k="Elevation">{p.elevation != null ? `${p.elevation} m ASL · SRTM 30 m` : "--"}</Row>
      <Row k="Scene date">
        <span className="font-semibold">{p.acquisition_date ?? "--"}</span>{" "}
        <span className="text-bp-dim">latest cloud-free</span>
      </Row>
      <Row k="Clear obs.">{p.valid_observations ?? "--"} in window</Row>
      <Row k="Sensor">Sentinel-2 MSI · 10 m · median of {data.image_count}</Row>
      <Row k="Cloud mask">QA60 + SCL · scene cloud &lt; 15%</Row>
      <div className="px-2.5 py-1 text-[11px] text-bp-dim">
        DWG SAHEL-SAT / {data.display_name.toUpperCase()} / P{String(p.id).padStart(2, "0")}
      </div>
    </div>
  );
}

function DeepDiveView({ slug }: { slug: string }) {
  const { palette: P } = useBlueprint();
  const params = useSearchParams();
  const [win, setWin] = useState<AnalysisWindow>(() => windowFromParams(params));
  const [health, setHealth] = useState<Health | null | "offline">(null);
  const [data, setData] = useState<Satellite3D | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [busy, setBusy] = useState(false);
  const [aBusy, setABusy] = useState(false);
  const [fetchError, setError] = useState<string | null>(null);
  const [aFetchError, setAError] = useState<string | null>(null);
  const slugError = isKnownWilaya(slug) ? null : `Unknown wilaya '${slug}' — valid: ${WILAYA_SLUGS.join(", ")}`;
  const error = slugError ?? fetchError;
  const aError = slugError ?? aFetchError;
  const [mode, setMode] = useState<TextureMode>("TRUE_COLOR");
  const [metric, setMetric] = useState<PillarMetric>("SAVI");
  const [hover, setHover] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const [spin, setSpin] = useState(false);
  const [tex, setTex] = useState<Record<TextureMode, TexState>>({ TRUE_COLOR: "loading", OVERLAY: "loading" });
  const { log } = useGeeLog();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const titleGuess = slug.replace(/-/g, " ").toUpperCase();
  const name = data?.display_name.toUpperCase() ?? titleGuess;

  useEffect(() => {
    window.history.replaceState(null, "", `/wilaya/${slug}${windowQuery(win)}`);
  }, [win, slug]);

  const load = useCallback(
    (w: AnalysisWindow) => {
      if (w.start >= w.end) {
        log("error", "INVALID WINDOW :: START_DATE MUST PRECEDE END_DATE");
        return;
      }
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setBusy(true);
      setABusy(true);
      setError(null);
      setAError(null);
      setPinned(null);
      setHover(null);
      const W = slug.toUpperCase();
      log("gee", `S2_SR_HARMONIZED.filterBounds(${W}).filterDate(${w.start}, ${w.end}).map(maskQA60_SCL).median()`);
      log("gee", `  .visualize(B4/B3/B2, 0-3000, γ1.3).clip(${W}).getThumbURL(1024 px, png) + ${w.index} overlay`);
      log("gee", `  USGS/SRTMGL1_003.reduceRegions(grid) · S2 indices.reduceRegions(sample_points, 10 m)`);

      api
        .satellite3d(log, slug, { start: w.start, end: w.end, overlay: w.index }, ctrl.signal)
        .then((res) => {
          if (ctrl.signal.aborted) return;
          setData(res);
          log(
            "ok",
            `${res.display_name.toUpperCase()} :: ${res.image_count} SCENES · ${res.sample_points.length} PILLARS · SRTM ${res.elevation.min}–${res.elevation.max} m · ${res.cached ? "CACHE HIT" : `${res.compute_seconds}s`}`,
          );
          log("gee", "TEXTURE getPixels() IN FLIGHT :: EE RENDERS THE COMPOSITE ON FIRST FETCH (≤ ~1 MIN)");
        })
        .catch((err) => {
          if ((err as Error).name === "AbortError") return;
          setError(err instanceof ApiError && err.status === 404 ? `${(err as Error).message}` : (err as Error).message);
        })
        .finally(() => abortRef.current === ctrl && setBusy(false));

      api
        .analyze(log, slug, { start: w.start, end: w.end, index: w.index }, ctrl.signal)
        .then((res) => !ctrl.signal.aborted && setAnalysis(res))
        .catch((err) => (err as Error).name !== "AbortError" && setAError((err as Error).message))
        .finally(() => abortRef.current === ctrl && setABusy(false));
    },
    [slug, log],
  );

  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    api
      .health(log)
      .then((h) => {
        if (cancelled) return;
        setHealth(h);
        // Unknown slug: answered locally (see slugError) instead of firing requests that 404.
        if (isKnownWilaya(slug)) loadRef.current(windowFromParams(new URLSearchParams(window.location.search)));
      })
      .catch(() => !cancelled && setHealth("offline"));
    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, [log, slug]);

  const onTexState = useCallback(
    (which: TextureMode, s: TexState) => {
      setTex((prev) => (prev[which] === s ? prev : { ...prev, [which]: s }));
      if (s === "ready") log("ok", `TEXTURE ${which === "TRUE_COLOR" ? "TRUE_COLOR_SAT" : "SPECTRAL_HEATMAP"} :: 1024 px PNG BOUND TO SLAB`);
      if (s === "error") log("error", `TEXTURE ${which} :: getPixels FAILED (URL may have expired — re-execute)`);
    },
    [log],
  );

  const changeIndex = (idx: IndexName) => {
    const next = { ...win, index: idx };
    setWin(next);
    log("info", `INDEX SWITCH :: ${idx}`);
    load(next);
  };

  /** Download the Word report for exactly the Wilaya, index and dates currently selected. */
  const exportDocx = async () => {
    if (slugError || exporting) return;
    if (win.start >= win.end) {
      setExportError("Start date must precede end date");
      return;
    }
    setExporting(true);
    setExportError(null);
    try {
      const blob = await api.reportDocx(log, slug, { start: win.start, end: win.end, index: win.index });
      const wilayaName = (data?.display_name ?? titleGuess).replace(/\s+/g, "_");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `SAHEL-SAT_${wilayaName}_${win.start}_${win.end}.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      setExportError((err as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const activeId = hover ?? pinned;
  const active = useMemo(() => data?.sample_points.find((p) => p.id === activeId) ?? null, [data, activeId]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    data?.sample_points.forEach((p) => (c[p.status] = (c[p.status] ?? 0) + 1));
    return c;
  }, [data]);
  const overlayLabel = `${data?.texture.overlay_index ?? win.index}_HEATMAP`;

  const texClass = (t: TexState) => (t === "ready" ? "text-bp-ok" : t === "error" ? "text-bp-alert" : "text-bp-warn");

  return (
    <>
      <div className="absolute inset-0">
        {data && !hasWebGL() ? (
          <NoWebGL />
        ) : data ? (
          <WilayaSlab3D
            data={data}
            mode={mode}
            metric={metric}
            activeId={activeId}
            onHover={setHover}
            onSelect={(id) => setPinned((p) => (p === id ? null : id))}
            onTexState={onTexState}
            spin={spin}
          />
        ) : null}
      </div>

      <div className="pointer-events-none absolute inset-2 z-10 flex flex-col gap-2">
        <div className="pointer-events-auto">
          <ControlBar
            leading={
              <div className="flex items-center gap-3">
                <Link href={`/${windowQuery(win)}`} className="bp-btn">
                  [ &lt; RETURN_TO_NATIONAL_GRID ]
                </Link>
                <span className="font-ui text-[15px] font-bold tracking-wide">{name}</span>
              </div>
            }
            index={win.index}
            onIndex={changeIndex}
            start={win.start}
            end={win.end}
            onStart={(d) => setWin((w) => ({ ...w, start: d }))}
            onEnd={(d) => setWin((w) => ({ ...w, end: d }))}
            onExecute={() => load(win)}
            canExecute={!slugError}
            busy={busy}
            trailing={
              <>
                <button
                  className="bp-btn"
                  onClick={exportDocx}
                  disabled={!!slugError || exporting}
                  aria-busy={exporting}
                  title={`Word report · ${win.index} · ${win.start} → ${win.end}`}
                >
                  {exporting ? "[ GENERATING_DOCX... ]" : "[ EXPORT_REPORT.DOCX ]"}
                </button>
                {exportError && <span className="text-[12.5px] text-bp-alert">Export failed: {exportError}</span>}
              </>
            }
          />
        </div>
        <div className="flex shrink-0 items-start gap-2">
          <TelemetryHud analysis={analysis} busy={aBusy} error={aError} className="pointer-events-auto min-w-0 flex-1" />
          <Trend3D analysis={analysis} busy={aBusy} className="pointer-events-auto h-[150px] w-[min(420px,34vw)] shrink-0" />
        </div>

        <div className="flex min-h-0 flex-1 gap-2">
          <div className="pointer-events-auto flex w-[352px] shrink-0 flex-col gap-2">
            <section className="bp-panel shrink-0 px-3 py-2.5">
              <div className="bp-title mb-1.5">Scene_Intel</div>
              {data ? (
                <>
                  <Intel k="Dataset">{data.dataset}</Intel>
                  <Intel k="Window">
                    {data.start_date} → {data.end_date} · <span className="font-semibold">{data.image_count}</span> scenes
                  </Intel>
                  <Intel k="Clouds">{data.cloud_filter}</Intel>
                  <Intel k="Bbox">{data.bbox.map((v) => v.toFixed(3)).join(", ")}</Intel>
                  <Intel k="Extent">
                    {data.bbox_km[0]} × {data.bbox_km[1]} km · {data.area_km2.toLocaleString("en-US")} km²
                  </Intel>
                  <Intel k="Relief">
                    SRTM {data.elevation.min} → {data.elevation.max} m · {data.elevation.rows}×{data.elevation.cols} grid
                  </Intel>
                  <Intel k="Textures">
                    true colour <span className={texClass(tex.TRUE_COLOR)}>{TEX_LABEL[tex.TRUE_COLOR]}</span> ·{" "}
                    {data.texture.overlay_index} <span className={texClass(tex.OVERLAY)}>{TEX_LABEL[tex.OVERLAY]}</span>
                  </Intel>
                </>
              ) : error ? (
                <div className="text-[13px] text-bp-alert">Error: {error}</div>
              ) : (
                <div className="text-[13px] text-bp-warn">Tasking Sentinel-2 over {name}… (≈ 20–40 s)</div>
              )}
            </section>

            <section className="bp-panel flex min-h-0 flex-1 flex-col">
              <div className="flex items-baseline justify-between px-3 pb-1.5 pt-2.5">
                <span className="bp-title">Sample_Pillars</span>
                <span className="bp-label">{data?.sample_points.length ?? "--"} points · {metric}</span>
              </div>
              <ul className="min-h-0 flex-1 overflow-y-auto border-t" style={{ borderColor: "var(--bp-line)" }}>
                {data?.sample_points.map((p) => (
                  <li key={p.id}>
                    <button
                      onMouseEnter={() => setHover(p.id)}
                      onMouseLeave={() => setHover(null)}
                      onClick={() => setPinned((x) => (x === p.id ? null : p.id))}
                      data-active={p.id === activeId}
                      className="bp-row bp-num grid w-full grid-cols-[14px_34px_1fr_auto] items-center gap-2 border-b px-3 py-1 text-left text-[13px]"
                      style={{ borderColor: "var(--bp-line)" }}
                    >
                      <span className="inline-block h-2.5 w-2.5" style={{ background: statusColor(P, p.status) }} />
                      <span className="font-semibold">P{String(p.id).padStart(2, "0")}</span>
                      <span className="text-bp-dim">
                        {p.latitude.toFixed(2)}°N {Math.abs(p.longitude).toFixed(2)}°W
                      </span>
                      <span>{fmt(metric === "SAVI" ? p.savi : p.bsi, 3)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
            <div className="flex min-h-0 justify-end">
              {active && data && (
                <div className="pointer-events-auto max-h-full overflow-y-auto">
                  <SpecCard p={active} data={data} pinned={pinned === active.id} onClose={() => setPinned(null)} />
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-end justify-end gap-2">
              {data && (
                <div className="pointer-events-auto flex flex-col items-end gap-1.5">
                  <div className="bp-panel flex flex-wrap items-center justify-end gap-3 px-2.5 py-1 text-[12px]">
                    {(["CRITICAL_DESERT", "SPARSE_ARID", "MODERATE_VEG", "DENSE_VEG"] as const).map((st) => (
                      <span key={st} className="flex items-center gap-1 font-ui font-semibold">
                        <span className="inline-block h-2.5 w-2.5" style={{ background: statusColor(P, st) }} />
                        {STATUS_LABEL[st]} <span className="bp-num font-data font-normal text-bp-dim">{counts[st] ?? 0}</span>
                      </span>
                    ))}
                  </div>
                  <div className="bp-panel flex flex-wrap items-center justify-end gap-1.5 px-2 py-1">
                    <span className="bp-label">[ Texture:</span>
                    <button className="bp-btn" data-active={mode === "TRUE_COLOR"} onClick={() => setMode("TRUE_COLOR")}>
                      TRUE_COLOR_SAT
                    </button>
                    <span className="text-bp-dim">|</span>
                    <button className="bp-btn" data-active={mode === "OVERLAY"} onClick={() => setMode("OVERLAY")}>
                      {overlayLabel}
                    </button>
                    <span className="bp-label">]</span>
                    <span className="bp-label ml-2">[ Pillar:</span>
                    {(["SAVI", "BSI"] as const).map((m) => (
                      <button key={m} className="bp-btn" data-active={metric === m} onClick={() => setMetric(m)}>
                        {m}
                      </button>
                    ))}
                    <span className="bp-label">]</span>
                    <button className="bp-btn ml-2" data-active={spin} onClick={() => setSpin((s) => !s)}>
                      Orbit {spin ? "on" : "off"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {!data && !error && health !== "offline" && (
        <div className="bp-panel pointer-events-none absolute left-1/2 top-[60%] z-0 -translate-x-1/2 -translate-y-1/2 px-5 py-3 text-center">
          <div className="font-ui text-[20px] font-bold tracking-[0.12em]">{name}</div>
          <div className="mt-1 text-[13px] text-bp-warn">Building the photorealistic satellite slab…</div>
        </div>
      )}
      {health === "offline" && <OfflineOverlay />}
    </>
  );
}

export default function WilayaDeepDive({ slug }: { slug: string }) {
  return (
    <BlueprintShell>
      <DeepDiveView slug={slug} />
    </BlueprintShell>
  );
}
