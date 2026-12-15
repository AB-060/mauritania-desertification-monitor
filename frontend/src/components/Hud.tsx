"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { API_BASE } from "@/lib/api";
import { THEMES, useBlueprint } from "@/lib/theme";
import { INDICES, type Health, type IndexName, type LogLevel, type LogLine } from "@/lib/types";
import { S2_EPOCH, isoDay } from "@/lib/wilaya";

const MAX_LOG = 40;

/** Rolling GEE/API event log shared by the HUD ticker. */
export function useGeeLog() {
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [requests, setRequests] = useState(0);
  const id = useRef(0);
  const log = useCallback((level: LogLevel, msg: string) => {
    const t = new Date().toISOString().slice(11, 19);
    if (msg.startsWith("GET ")) setRequests((n) => n + 1);
    setLogs((prev) => {
      const next = [...prev, { id: ++id.current, t, level, msg }];
      return next.length > MAX_LOG ? next.slice(-MAX_LOG) : next;
    });
  }, []);
  return { logs, log, requests };
}

/** Live UTC clock (client-only). */
function useUtc() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const iv = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(iv);
  }, []);
  return now.toISOString().slice(11, 19);
}

/** `[ THEME: COBALT_BLUEPRINT | SLATE_DAYLIGHT | DARK_CAD ]` */
export function ThemeSwitcher() {
  const { theme, setTheme } = useBlueprint();
  return (
    <div className="flex items-center gap-1" role="radiogroup" aria-label="Colour theme">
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

/** Top strip: index switch, date window, execute — and the theme switcher on the right. */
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
}: {
  leading?: ReactNode;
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
      <div className="ml-auto">
        <ThemeSwitcher />
      </div>
    </div>
  );
}

/** Uplink status: GEE connection, request counter, UTC clock. */
export function StatusStrip({ health, requests }: { health: Health | null | "offline"; requests: number }) {
  const utc = useUtc();
  const gee =
    health === null
      ? ["text-bp-warn", "HANDSHAKE…"]
      : health === "offline"
        ? ["text-bp-alert", "OFFLINE"]
        : health.gee_connected
          ? ["text-bp-ok", "ONLINE"]
          : ["text-bp-alert", "DEGRADED"];
  return (
    <div className="bp-panel bp-num flex items-center gap-3 px-2.5 py-1 text-[12px]">
      <span>
        <span className="bp-label">GEE</span> <span className={`font-semibold ${gee[0]}`}>{gee[1]}</span>
      </span>
      <span>
        <span className="bp-label">REQ</span> {String(requests).padStart(3, "0")}
      </span>
      <span>
        <span className="bp-label">UTC</span> {utc}
      </span>
    </div>
  );
}

const LEVEL_CLASS: Record<LogLevel, string> = {
  info: "text-bp-dim",
  ok: "text-bp-ok",
  warn: "text-bp-warn",
  error: "text-bp-alert",
  gee: "text-bp-accent",
};

/** Latest GEE/API events, as a compact command-line stream. */
export function LogTicker({ logs, lines = 3 }: { logs: LogLine[]; lines?: number }) {
  const tail = logs.slice(-lines);
  if (!tail.length) return null;
  return (
    <div className="bp-panel pointer-events-none max-w-[min(70ch,100%)] px-2.5 py-1 text-[12px] leading-[1.5]">
      {tail.map((l) => (
        <div key={l.id} className={`break-all ${LEVEL_CLASS[l.level]}`}>
          <span className="text-bp-dim">{l.t}</span> {l.msg}
        </div>
      ))}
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
