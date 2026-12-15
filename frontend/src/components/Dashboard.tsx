"use client";

import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import BootSequence from "./BootSequence";
import { ControlBar, LogTicker, OfflineOverlay, StatusStrip, useGeeLog } from "./Hud";
import TelemetryHud from "./TelemetryHud";
import WilayaList from "./WilayaList";
import { API_BASE, api } from "@/lib/api";
import { BlueprintShell } from "@/lib/theme";
import type { Analysis, Health, IndexName, WilayaFeature, WilayasResponse } from "@/lib/types";
import { type AnalysisWindow, wilayaSlug, windowFromParams, windowQuery } from "@/lib/wilaya";

const Mauritania3D = dynamic(() => import("./Mauritania3D"), {
  ssr: false,
  loading: () => null,
});
const Trend3D = dynamic(() => import("./Trend3D"), { ssr: false });

const DEFAULT_WILAYA = "Trarza";
const BOOT_KEY = "sahel-sat:boot-played";

export default function Dashboard() {
  const router = useRouter();
  const params = useSearchParams();
  // The intro plays once per browser session (not again when returning from a Wilaya page).
  const [booting, setBooting] = useState(() => !sessionStorage.getItem(BOOT_KEY));
  const [health, setHealth] = useState<Health | null | "offline">(null);
  const [wilayas, setWilayas] = useState<WilayasResponse | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [win, setWin] = useState<AnalysisWindow>(() => windowFromParams(params));
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { logs, log, requests } = useGeeLog();
  const abortRef = useRef<AbortController | null>(null);

  // Keep the analysis window in the URL so it survives the Wilaya round-trip.
  useEffect(() => {
    window.history.replaceState(null, "", `/${windowQuery(win)}`);
  }, [win]);

  const runAnalysis = useCallback(
    async (wilaya: string, w: AnalysisWindow) => {
      if (w.start >= w.end) {
        log("error", "INVALID WINDOW :: START_DATE MUST PRECEDE END_DATE");
        return;
      }
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setBusy(true);
      setError(null);
      const W = wilaya.toUpperCase();
      log("gee", `ImageCollection('COPERNICUS/S2_SR_HARMONIZED').filterBounds(${W}).filterDate(${w.start}, ${w.end})`);
      log("gee", `  .filter(CLOUDY_PIXEL_PERCENTAGE < 15).map(maskQA60_SCL).median().reduceRegion(${w.index})`);
      try {
        const res = await api.analyze(log, wilaya, { start: w.start, end: w.end, index: w.index }, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setAnalysis(res);
        log(
          "ok",
          `${res.display_name.toUpperCase()} :: ${res.image_count} SCENES · MEAN_${w.index}=${res.zonal.mean?.toFixed(4)} · ALERT=${res.alert_level}`,
        );
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setError((err as Error).message);
      } finally {
        if (abortRef.current === ctrl) setBusy(false);
      }
    },
    [log],
  );

  const focus = useCallback(
    (name: string) => {
      setFocused(name);
      log("info", `TELEMETRY TARGET :: [WILAYA: ${name.toUpperCase()}]`);
      runAnalysis(name, win);
    },
    [win, log, runAnalysis],
  );

  const focusRef = useRef(focus);
  useEffect(() => {
    focusRef.current = focus;
  }, [focus]);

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
            ? `ee.Initialize(project=${h.project_id}) :: SERVICE ACCOUNT AUTH OK · ${h.wilaya_count} WILAYAS`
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
        if (h.gee_connected && fast.features.some((f) => f.properties.NAME_1 === DEFAULT_WILAYA)) {
          focusRef.current(DEFAULT_WILAYA);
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
    const next = { ...win, index: idx };
    setWin(next);
    log("info", `INDEX SWITCH :: ${idx}`);
    if (focused) runAnalysis(focused, next);
  };

  const openWilaya = useCallback(
    (f: WilayaFeature) => {
      log("info", `DEEP-DIVE :: [WILAYA: ${f.properties.display_name.toUpperCase()}]`);
      router.push(`/wilaya/${wilayaSlug(f.properties.display_name)}${windowQuery(win)}`);
    },
    [router, win, log],
  );

  const onBootDone = useCallback(() => {
    sessionStorage.setItem(BOOT_KEY, "1");
    setBooting(false);
  }, []);

  return (
    <>
      <BlueprintShell>
        {/* Blueprint grid background + centred 3D prism model */}
        <Mauritania3D wilayas={wilayas} focused={focused} index={win.index} onOpen={openWilaya} />

        {/* HUD layer: top bar + left selector; the centre stays open for the model */}
        <div className="pointer-events-none absolute inset-2 z-10 flex flex-col gap-2">
          <div className="pointer-events-auto">
            <ControlBar
              index={win.index}
              onIndex={changeIndex}
              start={win.start}
              end={win.end}
              onStart={(d) => setWin((w) => ({ ...w, start: d }))}
              onEnd={(d) => setWin((w) => ({ ...w, end: d }))}
              onExecute={() => focused && runAnalysis(focused, win)}
              canExecute={!!focused}
              busy={busy}
            />
          </div>
          <div className="pointer-events-auto flex h-[232px] shrink-0 gap-2">
            <TelemetryHud analysis={analysis} busy={busy} error={error} className="min-w-0 flex-1 overflow-y-auto" />
            <Trend3D analysis={analysis} busy={busy} className="w-[min(420px,34vw)] shrink-0" />
          </div>
          <div className="flex min-h-0 flex-1 gap-2">
            <WilayaList
              wilayas={wilayas?.features ?? []}
              focused={focused}
              onFocus={focus}
              query={windowQuery(win)}
              summaryReady={wilayas?.summary_ready ?? false}
              window={wilayas?.summary_window ?? null}
              className="pointer-events-auto w-[352px] shrink-0"
            />
            <div className="flex min-w-0 flex-1 flex-col items-start justify-end gap-2 pb-11">
              <LogTicker logs={logs} />
              <StatusStrip health={health} requests={requests} />
            </div>
          </div>
        </div>

        {health === "offline" && <OfflineOverlay />}
      </BlueprintShell>
      {/* The ASCII boot intro sits outside the Blueprint shell and keeps its own CRT styling. */}
      {booting && <BootSequence onDone={onBootDone} />}
    </>
  );
}
