"use client";

import Link from "next/link";
import Glyphs from "./Glyphs";
import { ALERT_CLASS, asciiBar } from "@/lib/ascii";
import type { WilayaFeature } from "@/lib/types";
import { wilayaSlug } from "@/lib/wilaya";

/**
 * Transparent Wilaya selector on the left edge. Clicking a row opens the
 * Wilaya deep-dive route; the [◎] button only re-targets the top telemetry.
 */
export default function WilayaList({
  wilayas,
  focused,
  onFocus,
  query,
  summaryReady,
  window,
  className = "",
}: {
  wilayas: WilayaFeature[];
  focused: string | null;
  onFocus: (name: string) => void;
  query: string;
  summaryReady: boolean;
  window: { start_date: string | null; end_date: string | null } | null;
  className?: string;
}) {
  return (
    <aside className={`glass flex min-h-0 flex-col ${className}`}>
      <div className="flex justify-between px-2 pt-1.5 font-display text-[11px] tracking-[0.18em]">
        <span>WILAYA_SELECTOR</span>
        <span className="text-phosphor-dim">[{String(wilayas.length).padStart(2, "0")} ZONES]</span>
      </div>
      <div className="px-2 pb-1 text-[9.5px] leading-tight text-phosphor-dim">
        VEG_DENSITY = MEAN_SAVI / 0.5 · 90D ·{" "}
        {summaryReady && window?.start_date ? (
          <>
            {window.start_date} → {window.end_date}
          </>
        ) : (
          <span className="glow-amber blink">NATIONAL SWEEP…</span>
        )}
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {wilayas.map((f) => {
          const p = f.properties;
          const active = p.NAME_1 === focused;
          return (
            <li key={p.NAME_1} className="group flex items-stretch border-t border-phosphor/10">
              <Link
                href={`/wilaya/${wilayaSlug(p.display_name)}${query}`}
                className={`glitch-hover block min-w-0 flex-1 px-2 py-1 text-left text-[12px] ${
                  active ? "bg-phosphor/10 shadow-[inset_2px_0_0_#00FF41]" : "hover:bg-phosphor/10"
                }`}
                title={`Open ${p.display_name} satellite deep-dive`}
              >
                <div className="flex justify-between gap-1">
                  <span className={`truncate ${active ? "glow" : ""}`}>
                    {active ? "»" : ">"} {String(p.id).padStart(2, "0")}. {p.display_name.toUpperCase()}
                  </span>
                  <span className={`text-[10px] ${ALERT_CLASS[p.alert_level]}`}>[{p.alert_level}]</span>
                </div>
                <div className="flex justify-between text-[11px] text-phosphor-dim">
                  <Glyphs text={asciiBar(p.vegetation_pct)} />
                  <span>BSI {p.mean_bsi != null ? p.mean_bsi.toFixed(3) : "--"}</span>
                </div>
              </Link>
              <button
                onClick={() => onFocus(p.NAME_1)}
                className={`w-7 shrink-0 text-[13px] ${active ? "glow bg-phosphor/10" : "text-phosphor-dim hover:text-phosphor"}`}
                title="Target the top telemetry on this Wilaya"
                aria-label={`Target telemetry on ${p.display_name}`}
              >
                ◎
              </button>
            </li>
          );
        })}
        {!wilayas.length && <li className="blink px-2 py-2 text-[12px]">&gt; AWAITING BOUNDARY UPLINK…</li>}
      </ul>
    </aside>
  );
}
