"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import BootSequence from "./BootSequence";
import Header from "./Header";
import TelemetryPanel from "./TelemetryPanel";
import WilayaList from "./WilayaList";
import { API_BASE, api } from "@/lib/api";
import { INDICES, type Analysis, type Health, type IndexName, type LogLevel, type LogLine, type WilayasResponse } from "@/lib/types";

const Mauritania3D = dynamic(() => import("./Mauritania3D"), {
  ssr: false,
  loading: () => <div className="glow-amber blink p-4 text-[12px]">&gt; COMPILING 3D TERRAIN MESH…</div>,
});
const Trend3D = dynamic(() => import("./Trend3D"), { ssr: false });

const LEVEL_CLASS: Record<LogLevel, string> = {
  info: "text-phosphor-dim",
  ok: "glow",
  warn: "glow-amber",
  error: "glow-crimson",
  gee: "text-[#00C8FF]",
};

const TacticalMap = dynamic(() => import("./TacticalMap"), {
  ssr: false,
  loading: () => <div className="glow-amber blink p-4 text-[12px]">&gt; MOUNTING TACTICAL VIEWPORT…</div>,
});

const S2_EPOCH = "2017-03-28";
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const DEFAULT_WILAYA = "Trarza";
const MAX_LOG = 50;
const BOOT_KEY = "sahel-sat:boot-played";

export default function Console() {
  // The intro plays once per browser session (not again when returning from a Wilaya page).
  const [booting, setBooting] = useState(() => !sessionStorage.getItem(BOOT_KEY));
  const [health, setHealth] = useState<Health | null | "offline">(null);
  const [wilayas, setWilayas] = useState<WilayasResponse | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [index, setIndex] = useState<IndexName>("SAVI");
  const [today] = useState(() => isoDay(new Date()));
  const [start, setStart] = useState(() => isoDay(new Date(Date.now() - 90 * 864e5)));
  const [end, setEnd] = useState(today);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showOverlay, setShowOverlay] = useState(true);
  const [view, setView] = useState<"2D" | "3D">("2D");
  const [opacity, setOpacity] = useState(0.85);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [requests, setRequests] = useState(0);
  const [tiles, setTiles] = useState(0);

  const logId = useRef(0);
  const tileBuf = useRef({ ok: 0, err: 0 });
  const abortRef = useRef<AbortController | null>(null);

  const log = useCallback((level: LogLevel, msg: string) => {
    const t = new Date().toISOString().slice(11, 19);
    if (msg.startsWith("GET ")) setRequests((n) => n + 1);
    setLogs((prev) => {
      const next = [...prev, { id: ++logId.current, t, level, msg }];
      return next.length > MAX_LOG ? next.slice(-MAX_LOG) : next;
    });
  }, []);

  // Flush tile counters a few times per second instead of on every tile.
  useEffect(() => {
    const iv = setInterval(() => {
      const { ok, err } = tileBuf.current;
      if (!ok && !err) return;
      tileBuf.current = { ok: 0, err: 0 };
      setTiles((n) => n + ok);
      if (err) log("warn", `TILE_FETCH :: ${err} raster tile(s) failed (GEE map id may have expired — re-execute)`);
    }, 700);
    return () => clearInterval(iv);
  }, [log]);

  const runAnalysis = useCallback(
    async (wilaya: string, idx: IndexName, s: string, e: string) => {
      if (s >= e) {
        log("error", "INVALID WINDOW :: START_DATE MUST PRECEDE END_DATE");
        return;
      }
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setBusy(true);
      setError(null);
      const W = wilaya.toUpperCase();
      log("gee", `ImageCollection('COPERNICUS/S2_SR_HARMONIZED').filterBounds(${W}).filterDate(${s}, ${e})`);
      log("gee", `  .filter(CLOUDY_PIXEL_PERCENTAGE < 15).map(maskQA60_SCL).map(addIndices).median().clip(${W})`);
      log("gee", `  .reduceRegion(mean+minMax+stdDev) · frequencyHistogram(${idx} classes) · getMapId(${idx})`);
      try {
        const res = await api.analyze(log, wilaya, { start: s, end: e, index: idx }, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setAnalysis(res);
        log(
          "gee",
          `${res.display_name.toUpperCase()} :: ${res.image_count} SCENES · ${res.scale_m}m/px · ${res.zonal.pixel_count.toLocaleString(
            "en-US",
          )} px · ${res.cached ? "CACHE HIT" : `${res.compute_seconds}s COMPUTE`}`,
        );
        log(
          "ok",
          `MEAN_${idx}=${res.zonal.mean?.toFixed(4)} · BSI=${res.metrics.BSI.mean?.toFixed(4)} · ALERT=${res.alert_level}`,
        );
        if (res.alert_level === "CRITICAL") log("error", `[CRITICAL ALERT] ${res.display_name.toUpperCase()} :: SEVERE DESERTIFICATION PRESSURE`);
        log("info", `XYZ RASTER ATTACHED :: ${res.tile_url.split("/maps/")[0]}/maps/…/tiles/{z}/{x}/{y}`);
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setError((err as Error).message);
      } finally {
        if (abortRef.current === ctrl) setBusy(false);
      }
    },
    [log],
  );

  const select = useCallback(
    (name: string) => {
      setSelected(name);
      log("info", `TARGET LOCK :: [WILAYA: ${name.toUpperCase()}]`);
      runAnalysis(name, index, start, end);
    },
    [index, start, end, log, runAnalysis],
  );

  // Latest `select`, so the async uplink flow can auto-task the default Wilaya.
  const selectRef = useRef(select);
  useEffect(() => {
    selectRef.current = select;
  }, [select]);

  // Initial uplink: health → boundaries (fast) → national GEE summary (slow).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      log("info", `UPLINK TARGET ${API_BASE}`);
      let h: Health;
      try {
        h = await api.health(log);
        if (cancelled) return;
        setHealth(h);
        log(
          h.gee_connected ? "gee" : "error",
          h.gee_connected
            ? `ee.Initialize(project=${h.project_id}) :: SERVICE ACCOUNT AUTH OK · ${h.wilaya_count} WILAYAS INDEXED`
            : `EARTH ENGINE DEGRADED :: ${h.gee_error}`,
        );
      } catch {
        if (!cancelled) setHealth("offline");
        return;
      }
      try {
        const fast = await api.wilayas(log, false);
        if (cancelled) return;
        setWilayas(fast);
        log("ok", `GEOJSON LOADED :: ${fast.count} WILAYA POLYGONS (NAME_1)`);
        if (h.gee_connected && fast.features.some((f) => f.properties.NAME_1 === DEFAULT_WILAYA)) {
          selectRef.current(DEFAULT_WILAYA);
        }
        if (!fast.summary_ready) {
          log("gee", "reduceRegions(S2 median 90d, Reducer.mean, scale=1000m) :: NATIONAL SWEEP…");
          const full = await api.wilayas(log, true);
          if (cancelled) return;
          setWilayas(full);
        }
        log("gee", "NATIONAL RISK MATRIX SYNCED :: SAVI/NDVI/NDWI/BSI PER WILAYA");
      } catch {
        /* logged by api */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [log]);

  const changeIndex = (idx: IndexName) => {
    setIndex(idx);
    log("info", `INDEX SWITCH :: ${idx}`);
    if (selected) runAnalysis(selected, idx, start, end);
  };

  const onTile = useCallback(() => {
    tileBuf.current.ok++;
  }, []);
  const onTileError = useCallback(() => {
    tileBuf.current.err++;
  }, []);
  const onBootDone = useCallback(() => {
    sessionStorage.setItem(BOOT_KEY, "1");
    setBooting(false);
  }, []);

  return (
    <div className="flex h-screen flex-col gap-1.5 p-1.5">
      {booting && <BootSequence onDone={onBootDone} />}
      <Header health={health} requests={requests} tiles={tiles} busy={busy} />

      <div className="grid min-h-0 flex-1 grid-cols-[290px_1fr_380px] gap-1.5">
        <WilayaList
          wilayas={wilayas?.features ?? []}
          selected={selected}
          onSelect={select}
          summaryReady={wilayas?.summary_ready ?? false}
          window={wilayas?.summary_window ?? null}
        />

        <main className="panel flex min-h-0 flex-col">
          <div className="flex flex-wrap items-center gap-2 border-b border-phosphor/35 px-2 py-1 text-[11px]">
            <span className="tracking-widest text-phosphor-dim">INDEX:</span>
            {INDICES.map((i) => (
              <button
                key={i}
                className="term-btn glitch-hover"
                data-active={i === index}
                disabled={busy && i !== index}
                onClick={() => changeIndex(i)}
              >
                {i}
              </button>
            ))}
            <span className="ml-2 tracking-widest text-phosphor-dim">[START_DATE]</span>
            <input
              type="date"
              className="term-input"
              value={start}
              min={S2_EPOCH}
              max={end}
              onChange={(e) => setStart(e.target.value)}
            />
            <span className="tracking-widest text-phosphor-dim">[END_DATE]</span>
            <input
              type="date"
              className="term-input"
              value={end}
              min={start}
              max={today}
              onChange={(e) => setEnd(e.target.value)}
            />
            <button
              className="term-btn glitch-hover"
              disabled={!selected || busy}
              onClick={() => selected && runAnalysis(selected, index, start, end)}
            >
              {busy ? "COMPUTING…" : "▶ EXECUTE"}
            </button>
            <span className="ml-auto flex items-center gap-2">
              <button className="term-btn glitch-hover" data-active={view === "2D"} onClick={() => setView("2D")}>
                2D MAP
              </button>
              <button className="term-btn glitch-hover" data-active={view === "3D"} onClick={() => setView("3D")}>
                3D MAURITANIE
              </button>
              <button className="term-btn" data-active={showOverlay} disabled={view === "3D"} onClick={() => setShowOverlay((v) => !v)}>
                GEE_RASTER {showOverlay ? "ON" : "OFF"}
              </button>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                value={opacity}
                onChange={(e) => setOpacity(Number(e.target.value))}
                className="w-20 accent-[#00FF41]"
                aria-label="Raster opacity"
              />
            </span>
          </div>
          <div className="relative min-h-0 flex-1">
            {view === "2D" ? (
              <TacticalMap
                wilayas={wilayas}
                selected={selected}
                analysis={analysis}
                showOverlay={showOverlay}
                overlayOpacity={opacity}
                onSelect={select}
                onTile={onTile}
                onTileError={onTileError}
              />
            ) : (
              <Mauritania3D wilayas={wilayas} selected={selected} index={index} onSelect={select} />
            )}
            {busy && (
              <div className="pointer-events-none absolute right-2 top-2 z-[600] border border-amber bg-black/85 px-2 py-1 text-[11px]">
                <span className="glow-amber blink">▮ GEE COMPUTE IN PROGRESS :: {selected?.toUpperCase()}</span>
              </div>
            )}
            {health === "offline" && (
              <div className="absolute inset-0 z-[700] flex items-center justify-center bg-black/80">
                <div className="panel panel-crimson p-4 text-center text-[12px]">
                  <div className="glitch-hard glow-crimson font-display text-lg tracking-[0.3em]">[UPLINK LOST]</div>
                  <div className="mt-1">BACKEND UNREACHABLE AT {API_BASE}</div>
                  <div className="text-phosphor-dim">RUN: uvicorn backend.main:app --port 8000</div>
                </div>
              </div>
            )}
          </div>
          {/* One-line status ticker (replaces the old scrolling console) */}
          <div className="flex gap-2 truncate border-t border-phosphor/35 px-2 py-0.5 text-[10.5px]">
            <span className="text-phosphor-dim">[LAST_EVENT]</span>
            {logs.length ? (
              <span className={`truncate ${LEVEL_CLASS[logs[logs.length - 1].level]}`}>
                {logs[logs.length - 1].t} {logs[logs.length - 1].msg}
              </span>
            ) : (
              <span className="blink">█</span>
            )}
          </div>
        </main>

        <div className="grid min-h-0 grid-rows-[minmax(0,1.25fr)_minmax(0,1fr)] gap-1.5">
          <TelemetryPanel analysis={analysis} busy={busy} error={error} />
          <Trend3D analysis={analysis} busy={busy} />
        </div>
      </div>
    </div>
  );
}
