"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { API_BASE } from "@/lib/api";
import { INDICES, type Health, type IndexName, type LogLevel, type LogLine } from "@/lib/types";
import { S2_EPOCH, isoDay } from "@/lib/wilaya";

const MAX_LOG = 40;

const LEVEL_CLASS: Record<LogLevel, string> = {
  info: "text-phosphor-dim",
  ok: "glow",
  warn: "glow-amber",
  error: "glow-crimson",
  gee: "text-[#00C8FF]",
};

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

/** Minimal top strip: index switch, date window, execute, status tags. */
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
  health,
  requests,
  trailing,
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
  health: Health | null | "offline";
  requests: number;
  trailing?: ReactNode;
}) {
  const utc = useUtc();
  const today = isoDay(new Date());
  const gee =
    health === null
      ? ["glow-amber blink", "HANDSHAKE"]
      : health === "offline"
        ? ["glow-crimson glitch-hard", "OFFLINE"]
        : health.gee_connected
          ? ["glow", "ONLINE"]
          : ["glow-crimson", "DEGRADED"];

  return (
    <div className="glass flex flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1 text-[11px]">
      {leading}
      <span className="flex items-center gap-1">
        {INDICES.map((i, k) => (
          <span key={i} className="flex items-center gap-1">
            {k > 0 && <span className="text-phosphor-dim">|</span>}
            <button
              className="term-btn glitch-hover"
              data-active={i === index}
              disabled={busy && i !== index}
              onClick={() => onIndex(i)}
            >
              {i}
            </button>
          </span>
        ))}
      </span>
      <span className="tracking-widest text-phosphor-dim">[START_DATE]</span>
      <input
        type="date"
        className="term-input"
        value={start}
        min={S2_EPOCH}
        max={end}
        onChange={(e) => onStart(e.target.value)}
      />
      <span className="tracking-widest text-phosphor-dim">[END_DATE]</span>
      <input type="date" className="term-input" value={end} min={start} max={today} onChange={(e) => onEnd(e.target.value)} />
      <button className="term-btn glitch-hover" disabled={!canExecute || busy} onClick={onExecute}>
        {busy ? "COMPUTING…" : "▶ EXECUTE"}
      </button>
      {trailing}
      <span className="ml-auto flex items-center gap-2 whitespace-nowrap text-[10.5px] tracking-wider">
        <span>
          [GEE: <span className={gee[0]}>{gee[1]}</span>]
        </span>
        <span className="text-phosphor-dim">[REQ: {String(requests).padStart(3, "0")}]</span>
        <span className="text-phosphor-dim">[UTC {utc}]</span>
      </span>
    </div>
  );
}

/** Faint bottom-left command-line stream of the latest GEE/API events. */
export function LogTicker({ logs, lines = 3, className = "" }: { logs: LogLine[]; lines?: number; className?: string }) {
  const tail = logs.slice(-lines);
  return (
    <div className={`pointer-events-none max-w-[60ch] text-[10px] leading-[1.45] ${className}`}>
      {tail.map((l, i) => (
        <div key={l.id} className={`truncate ${LEVEL_CLASS[l.level]}`} style={{ opacity: 0.45 + (0.55 * (i + 1)) / tail.length }}>
          <span className="text-phosphor-dim">{l.t}</span> {l.msg}
        </div>
      ))}
      <span className="blink">█</span>
    </div>
  );
}

export function OfflineOverlay() {
  return (
    <div className="absolute inset-0 z-[700] flex items-center justify-center bg-black/80">
      <div className="panel panel-crimson p-4 text-center text-[12px]">
        <div className="glitch-hard glow-crimson font-display text-lg tracking-[0.3em]">[UPLINK LOST]</div>
        <div className="mt-1">BACKEND UNREACHABLE AT {API_BASE}</div>
        <div className="text-phosphor-dim">RUN: uvicorn backend.main:app --port 8000</div>
      </div>
    </div>
  );
}
