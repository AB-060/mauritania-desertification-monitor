"use client";

import { useCallback, type ReactNode } from "react";
import { API_BASE } from "@/lib/api";
import { THEMES, useBlueprint } from "@/lib/theme";
import { INDICES, type IndexName, type LogLevel } from "@/lib/types";
import { S2_EPOCH, isoDay } from "@/lib/wilaya";

/**
 * GEE/API event logger handed to the API client. The on-screen log box was removed,
 * so events only reach the browser console's verbose level for debugging.
 */
export function useGeeLog() {
  const log = useCallback((level: LogLevel, msg: string) => {
    console.debug(`[sahel-sat:${level}] ${msg}`);
  }, []);
  return { log };
}

/** `[ THEME: COBALT_BLUEPRINT | SLATE_DAYLIGHT | DARK_CAD ]` */
export function ThemeSwitcher() {
  const { theme, setTheme } = useBlueprint();
  return (
    <div className="flex items-center gap-1 whitespace-nowrap" role="radiogroup" aria-label="Colour theme">
      <span className="bp-label">[ THEME:</span>
      {THEMES.map((t, i) => (
        <span key={t} className="flex items-center gap-1">
          {i > 0 && <span className="text-bp-dim">|</span>}
          <button
            className="bp-btn px-2"
            role="radio"
            aria-checked={t === theme}
            data-active={t === theme}
            onClick={() => setTheme(t)}
          >
            {t}
          </button>
        </span>
      ))}
      <span className="bp-label">]</span>
    </div>
  );
}

/** Top strip: index switch, date window, execute, plus optional trailing actions. */
export function ControlBar({
  leading,
  index,
  onIndex,
  start,
  end,
  onStart,
  onEnd,
  onExecute,
  busy,
  canExecute = true,
  trailing,
}: {
  leading?: ReactNode;
  trailing?: ReactNode;
  index: IndexName;
  onIndex: (i: IndexName) => void;
  start: string;
  end: string;
  onStart: (d: string) => void;
  onEnd: (d: string) => void;
  onExecute: () => void;
  busy: boolean;
  canExecute?: boolean;
}) {
  const today = isoDay(new Date());
  return (
    <div className="bp-panel flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-1.5">
      {leading}
      <div className="flex items-center gap-1" role="radiogroup" aria-label="Spectral index">
        <span className="bp-label mr-1">Index</span>
        {INDICES.map((i) => (
          <button
            key={i}
            className="bp-btn"
            role="radio"
            aria-checked={i === index}
            data-active={i === index}
            disabled={busy && i !== index}
            onClick={() => onIndex(i)}
          >
            {i}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-1.5">
        <span className="bp-label">Start</span>
        <input type="date" className="bp-input" value={start} min={S2_EPOCH} max={end} onChange={(e) => onStart(e.target.value)} />
      </label>
      <label className="flex items-center gap-1.5">
        <span className="bp-label">End</span>
        <input type="date" className="bp-input" value={end} min={start} max={today} onChange={(e) => onEnd(e.target.value)} />
      </label>
      <button className="bp-btn" data-active={!busy && canExecute} disabled={!canExecute || busy} onClick={onExecute}>
        {busy ? "Computing…" : "▶ Execute"}
      </button>
      {trailing}
    </div>
  );
}

/** Horizontal percentage meter. */
export function Meter({ pct, color, width = 96 }: { pct: number | null | undefined; color: string; width?: number }) {
  const p = pct == null || Number.isNaN(pct) ? 0 : Math.max(0, Math.min(100, pct));
  return (
    <span className="relative inline-block h-[7px] shrink-0 align-middle" style={{ width, background: "var(--bp-line)" }}>
      <span className="absolute inset-y-0 left-0" style={{ width: `${p}%`, background: color }} />
    </span>
  );
}

/** Crisp SVG sparkline normalised to the series' own range. */
export function Sparkline({ values, color, width = 168, height = 30 }: { values: (number | null)[]; color: string; width?: number; height?: number }) {
  const nums = values.filter((v): v is number => v != null);
  if (nums.length < 2) return <span className="text-bp-dim">--</span>;
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  const span = hi - lo || 1;
  const step = width / (values.length - 1);
  const pts = values
    .map((v, i) => (v == null ? null : `${(i * step).toFixed(1)},${(height - 3 - ((v - lo) / span) * (height - 6)).toFixed(1)}`))
    .filter(Boolean);
  return (
    <svg width={width} height={height} className="block" aria-hidden>
      <polyline points={pts.join(" ")} fill="none" stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
      {values.map((v, i) =>
        v == null ? null : (
          <circle key={i} cx={i * step} cy={height - 3 - ((v - lo) / span) * (height - 6)} r="2" fill={color} />
        ),
      )}
    </svg>
  );
}

export function OfflineOverlay() {
  return (
    <div className="absolute inset-0 z-[700] flex items-center justify-center" style={{ background: "color-mix(in srgb, var(--bp-bg) 80%, transparent)" }}>
      <div className="bp-panel max-w-md p-5 text-center" style={{ borderColor: "var(--bp-alert)" }}>
        <div className="bp-title" style={{ color: "var(--bp-alert)" }}>
          Uplink lost
        </div>
        <div className="mt-2 text-[14px]">Backend unreachable at {API_BASE}</div>
        <div className="mt-1 text-bp-dim">Run: uvicorn backend.main:app --port 8000</div>
      </div>
    </div>
  );
}
