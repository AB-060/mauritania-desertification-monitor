"use client";

import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import BootSequence from "./BootSequence";
import { OfflineOverlay, ThemeSwitcher, useGeeLog } from "./Hud";
import TelemetryHud from "./TelemetryHud";
import WilayaList from "./WilayaList";
import { API_BASE, api } from "@/lib/api";
import { BlueprintShell } from "@/lib/theme";
import type { Analysis, Health, WilayaFeature, WilayasResponse } from "@/lib/types";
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
  // The analysis window comes from the URL (set on the Wilaya page); this page has no date controls.
  const [win] = useState<AnalysisWindow>(() => windowFromParams(params));
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { log } = useGeeLog();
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

        {/* HUD layer: telemetry + selector on the left, theme + trend on the right; the centre stays open */}
        <div className="pointer-events-none absolute inset-2 z-10 grid grid-cols-[minmax(0,1fr)_max-content] grid-rows-[auto_minmax(0,1fr)] gap-2">
          <TelemetryHud analysis={analysis} busy={busy} error={error} className="pointer-events-auto self-start" />
          <div className="row-span-2 flex flex-col items-stretch gap-2 self-start">
            <div className="bp-panel pointer-events-auto px-2 py-1">
              <ThemeSwitcher />
            </div>
            <Trend3D analysis={analysis} busy={busy} className="pointer-events-auto h-[176px] w-full" />
          </div>
          <WilayaList
            wilayas={wilayas?.features ?? []}
            focused={focused}
            onFocus={focus}
            query={windowQuery(win)}
            summaryReady={wilayas?.summary_ready ?? false}
            window={wilayas?.summary_window ?? null}
            className="pointer-events-auto min-h-0 w-[352px]"
          />
        </div>

        {health === "offline" && <OfflineOverlay />}
      </BlueprintShell>
      {/* The ASCII boot intro sits outside the Blueprint shell and keeps its own CRT styling. */}
      {booting && <BootSequence onDone={onBootDone} />}
    </>
  );
}
