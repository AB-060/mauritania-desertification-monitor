"use client";

import { useEffect, useRef } from "react";
import type { LogLevel, LogLine } from "@/lib/types";

const LEVEL_CLASS: Record<LogLevel, string> = {
  info: "text-phosphor-dim",
  ok: "glow",
  warn: "glow-amber",
  error: "glow-crimson",
  gee: "text-[#00C8FF]",
};
const LEVEL_TAG: Record<LogLevel, string> = {
  info: "API",
  ok: " OK",
  warn: "WRN",
  error: "ERR",
  gee: "GEE",
};

export default function LogStream({ lines }: { lines: LogLine[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [lines]);

  return (
    <section className="panel flex min-h-0 flex-col">
      <div className="panel-title flex justify-between">
        <span>SYSTEM_CONSOLE</span>
        <span className="text-phosphor-dim">[{lines.length} EVENTS]</span>
      </div>
      <div ref={ref} className="min-h-0 flex-1 overflow-y-auto px-2 py-1 text-[10.5px] leading-snug">
        {lines.map((l) => (
          <div key={l.id} className={`break-all ${LEVEL_CLASS[l.level]}`}>
            <span className="text-phosphor-dim">{l.t}</span> [{LEVEL_TAG[l.level]}] {l.msg}
          </div>
        ))}
        <div className="glow">
          root@sahel-sat:~$ <span className="blink">█</span>
        </div>
      </div>
    </section>
  );
}
