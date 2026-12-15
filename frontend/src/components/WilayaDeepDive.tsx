"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ControlBar, LogTicker, OfflineOverlay, useGeeLog } from "./Hud";
import NoWebGL from "./NoWebGL";
import TelemetryHud from "./TelemetryHud";
import type { PillarMetric, TexState, TextureMode } from "./WilayaSlab3D";
import { ApiError, api } from "@/lib/api";
import { fmt } from "@/lib/ascii";
import type { Analysis, Health, IndexName, SamplePoint, Satellite3D } from "@/lib/types";
import { hasWebGL } from "@/lib/webgl";
import { type AnalysisWindow, STATUS_COLOR, WILAYA_SLUGS, dms, windowFromParams, windowQuery } from "@/lib/wilaya";

const alnum = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const isKnownWilaya = (slug: string) => WILAYA_SLUGS.some((w) => alnum(w) === alnum(decodeURIComponent(slug)));

const WilayaSlab3D = dynamic(() => import("./WilayaSlab3D"), {
  ssr: false,
  loading: () => <div className="glow-amber blink p-4 text-[12px]">&gt; COMPILING SATELLITE SLAB…</div>,
});
const Trend3D = dynamic(() => import("./Trend3D"), { ssr: false });

const TEX_LABEL: Record<TexState, string> = { loading: "RENDERING…", ready: "LOCKED", error: "FAILED" };

function InspectionCard({ p, data, pinned, onClose }: { p: SamplePoint; data: Satellite3D; pinned: boolean; onClose: () => void }) {
  const color = STATUS_COLOR[p.status];
  const row = (k: string, v: React.ReactNode, cls = "") => (
    <div className="flex justify-between gap-3">
      <span className="text-phosphor-dim">{k}</span>
      <span className={cls}>{v}</span>
    </div>
  );
  return (
    <div key={p.id} className="glass hud-pulse w-[300px] p-2 text-[11px]" style={{ boxShadow: `inset 2px 0 0 ${color}` }}>
      <div className="flex items-center justify-between font-display tracking-[0.18em]">
        <span className="glitch">PILLAR_P{String(p.id).padStart(2, "0")}{" // PIXEL_INSPECT"}</span>
        {pinned && (
          <button className="term-btn px-1 py-0 text-[10px]" onClick={onClose} aria-label="Unpin">
            ✕
          </button>
        )}
      </div>
      <div className="mt-1 font-display text-[13px]" style={{ color }}>
        [{p.status}]
      </div>

      <div className="mt-1.5 text-[9px] tracking-[0.2em] text-phosphor-dim">EXACT_COORDINATES // WGS84</div>
      {row("LAT", <span className="glow">{p.latitude.toFixed(5)}°</span>)}
      {row("", dms(p.latitude, "lat"), "text-phosphor-dim")}
      {row("LON", <span className="glow">{p.longitude.toFixed(5)}°</span>)}
      {row("", dms(p.longitude, "lon"), "text-phosphor-dim")}

      <div className="mt-1.5 text-[9px] tracking-[0.2em] text-phosphor-dim">EXTRACTED_METRICS // 10 M PIXEL</div>
      <div className="grid grid-cols-2 gap-x-3">
        {row("SAVI", fmt(p.savi), "glow")}
        {row("NDVI", fmt(p.ndvi), "glow")}
        {row("BSI", fmt(p.bsi), p.bsi != null && p.bsi > 0.24 ? "glow-crimson" : "glow-amber")}
        {row("NDWI", fmt(p.ndwi), "text-[#00C8FF]")}
      </div>
      {row("ELEVATION", p.elevation != null ? `${p.elevation} m ASL (SRTM)` : "--", "glow-amber")}

      <div className="mt-1.5 text-[9px] tracking-[0.2em] text-phosphor-dim">SENTINEL-2_SCENE_METADATA</div>
      {row("SENSOR", "S2 MSI · 10 m (B2/B3/B4/B8), B11 20 m")}
      {row("COMPOSITE", `MEDIAN · ${data.image_count} SCENES`)}
      {row("CLOUD_MASK", "QA60 + SCL · <15% SCENE CLOUD")}
      {row("CLEAR_OBS", p.valid_observations ?? "--")}
      {row("LATEST_CLEAR", p.acquisition_date ?? "--")}
      {row("LOCAL_CLASS", p.status.replace("_", " "), "")}
    </div>
  );
}

export default function WilayaDeepDive({ slug }: { slug: string }) {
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
  const { logs, log, requests } = useGeeLog();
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

  const activeId = hover ?? pinned;
  const active = useMemo(() => data?.sample_points.find((p) => p.id === activeId) ?? null, [data, activeId]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    data?.sample_points.forEach((p) => (c[p.status] = (c[p.status] ?? 0) + 1));
    return c;
  }, [data]);
  const overlayLabel = `${data?.texture.overlay_index ?? win.index}_HEATMAP`;

  return (
    <div className="relative h-screen w-screen overflow-hidden">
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
        ) : (
          <div className="grid-fallback absolute inset-0" />
        )}
      </div>

      <div className="pointer-events-none absolute inset-2 z-10 flex flex-col gap-1.5">
        <div className="pointer-events-auto">
          <ControlBar
            leading={
              <>
                <Link href={`/${windowQuery(win)}`} className="term-btn glitch-hover">
                  [ &lt; RETURN_TO_NATIONAL_GRID ]
                </Link>
                <span className="glitch font-display tracking-[0.2em]">[WILAYA: {name}]</span>
              </>
            }
            index={win.index}
            onIndex={changeIndex}
            start={win.start}
            end={win.end}
            onStart={(d) => setWin((w) => ({ ...w, start: d }))}
            onEnd={(d) => setWin((w) => ({ ...w, end: d }))}
            onExecute={() => load(win)}
            busy={busy}
            health={health}
            requests={requests}
          />
        </div>
        <div className="pointer-events-auto flex h-[196px] shrink-0 gap-1.5">
          <TelemetryHud analysis={analysis} busy={aBusy} error={aError} className="min-w-0 flex-1 overflow-y-auto" />
          <Trend3D analysis={analysis} busy={aBusy} className="w-[min(430px,38vw)] shrink-0" />
        </div>

        <div className="flex min-h-0 flex-1 gap-1.5">
          {/* Scene intel + sample point index */}
          <aside className="glass pointer-events-auto flex w-[282px] shrink-0 flex-col text-[11px]">
            <div className="px-2 pt-1.5 font-display tracking-[0.18em]">SCENE_INTEL</div>
            {data ? (
              <div className="space-y-0.5 px-2 pb-1.5 text-phosphor-dim">
                <div>
                  DATASET <span className="text-phosphor">{data.dataset}</span>
                </div>
                <div>
                  WINDOW {data.start_date} → {data.end_date} · <span className="glow">{data.image_count}</span> SCENES
                </div>
                <div>{data.cloud_filter}</div>
                <div>
                  BBOX [{data.bbox.map((v) => v.toFixed(3)).join(", ")}]
                </div>
                <div>
                  EXTENT {data.bbox_km[0]} × {data.bbox_km[1]} KM · AREA {data.area_km2.toLocaleString("en-US")} KM²
                </div>
                <div>
                  SRTM <span className="glow-amber">{data.elevation.min} → {data.elevation.max} M</span> · {data.elevation.rows}×
                  {data.elevation.cols} GRID
                </div>
                <div>
                  TEX TRUE_COLOR <span className={tex.TRUE_COLOR === "ready" ? "glow" : tex.TRUE_COLOR === "error" ? "glow-crimson" : "glow-amber blink"}>{TEX_LABEL[tex.TRUE_COLOR]}</span>{" "}
                  · {data.texture.overlay_index}{" "}
                  <span className={tex.OVERLAY === "ready" ? "glow" : tex.OVERLAY === "error" ? "glow-crimson" : "glow-amber blink"}>{TEX_LABEL[tex.OVERLAY]}</span>
                </div>
              </div>
            ) : (
              <div className="px-2 pb-2 text-phosphor-dim">
                {error ? (
                  <span className="glow-crimson">&gt; ERR :: {error}</span>
                ) : (
                  <span className="glow-amber blink">&gt; TASKING SENTINEL-2 OVER {name}… (~20–40 s)</span>
                )}
              </div>
            )}
            <div className="border-t border-phosphor/15 px-2 pt-1 font-display tracking-[0.18em]">
              SAMPLE_PILLARS <span className="text-phosphor-dim">[{data?.sample_points.length ?? "--"}]</span>
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto pb-1">
              {data?.sample_points.map((p) => (
                <li key={p.id}>
                  <button
                    onMouseEnter={() => setHover(p.id)}
                    onMouseLeave={() => setHover(null)}
                    onClick={() => setPinned((x) => (x === p.id ? null : p.id))}
                    className={`glitch-hover flex w-full justify-between px-2 text-left ${
                      p.id === activeId ? "bg-phosphor/15" : "hover:bg-phosphor/5"
                    }`}
                  >
                    <span>
                      <span style={{ color: STATUS_COLOR[p.status] }}>■</span> P{String(p.id).padStart(2, "0")}{" "}
                      <span className="text-phosphor-dim">
                        {p.latitude.toFixed(2)},{p.longitude.toFixed(2)}
                      </span>
                    </span>
                    <span className="text-phosphor-dim">
                      {metric} {fmt(metric === "SAVI" ? p.savi : p.bsi, 3)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col justify-between">
            <div className="flex justify-end">
              {active && data && (
                <div className="pointer-events-auto">
                  <InspectionCard p={active} data={data} pinned={pinned === active.id} onClose={() => setPinned(null)} />
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-end justify-between gap-2">
              <LogTicker logs={logs} />
              {data && (
                <div className="pointer-events-auto flex flex-col items-end gap-1 text-[10.5px]">
                  <div className="flex flex-wrap justify-end gap-1">
                    {(Object.keys(STATUS_COLOR) as (keyof typeof STATUS_COLOR)[])
                      .filter((s) => s !== "UNKNOWN")
                      .map((s) => (
                        <span key={s} className="glass px-1" style={{ color: STATUS_COLOR[s] }}>
                          ■ {s} {counts[s] ?? 0}
                        </span>
                      ))}
                  </div>
                  <div className="glass flex items-center gap-1 px-1 py-0.5">
                    <span className="text-phosphor-dim">[ TEXTURE:</span>
                    <button className="term-btn" data-active={mode === "TRUE_COLOR"} onClick={() => setMode("TRUE_COLOR")}>
                      TRUE_COLOR_SAT
                    </button>
                    <span className="text-phosphor-dim">|</span>
                    <button className="term-btn" data-active={mode === "OVERLAY"} onClick={() => setMode("OVERLAY")}>
                      {overlayLabel}
                    </button>
                    <span className="text-phosphor-dim">]</span>
                    <span className="ml-2 text-phosphor-dim">[ PILLAR:</span>
                    {(["SAVI", "BSI"] as const).map((m) => (
                      <button key={m} className="term-btn" data-active={metric === m} onClick={() => setMetric(m)}>
                        {m}
                      </button>
                    ))}
                    <span className="text-phosphor-dim">]</span>
                    <button className="term-btn ml-2" data-active={spin} onClick={() => setSpin((s) => !s)}>
                      ORBIT {spin ? "ON" : "OFF"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {!data && !error && health !== "offline" && (
        <div className="pointer-events-none absolute left-1/2 top-[58%] z-0 -translate-x-1/2 -translate-y-1/2 text-center">
          <div className="glitch font-display text-2xl tracking-[0.3em]">{name}</div>
          <div className="glow-amber blink mt-1 text-[12px]">&gt; BUILDING PHOTOREALISTIC SATELLITE SLAB…</div>
        </div>
      )}
      {health === "offline" && <OfflineOverlay />}
    </div>
  );
}
