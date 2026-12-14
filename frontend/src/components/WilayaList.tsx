"use client";

import Glyphs from "./Glyphs";
import { ALERT_CLASS, asciiBar } from "@/lib/ascii";
import type { WilayaFeature } from "@/lib/types";

export default function WilayaList({
  wilayas,
  selected,
  onSelect,
  summaryReady,
  window,
}: {
  wilayas: WilayaFeature[];
  selected: string | null;
  onSelect: (name: string) => void;
  summaryReady: boolean;
  window: { start_date: string | null; end_date: string | null } | null;
}) {
  return (
    <aside className="panel flex min-h-0 flex-col">
      <div className="panel-title flex justify-between">
        <span>WILAYA_SELECTOR</span>
        <span className="text-phosphor-dim">[{String(wilayas.length).padStart(2, "0")} ZONES]</span>
      </div>
      <div className="px-2 py-1 text-[10px] leading-tight text-phosphor-dim">
        VEG_DENSITY = MEAN_SAVI / 0.5 · 90D COMPOSITE
        <br />
        {summaryReady && window?.start_date ? (
          <>
            WINDOW {window.start_date} → {window.end_date}
          </>
        ) : (
          <span className="glow-amber blink">GEE NATIONAL SWEEP IN PROGRESS…</span>
        )}
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {wilayas.map((f) => {
          const p = f.properties;
          const active = p.NAME_1 === selected;
          return (
            <li key={p.NAME_1}>
              <button
                onClick={() => onSelect(p.NAME_1)}
                className={`glitch-hover block w-full border-b border-phosphor/10 px-2 py-1 text-left text-[12px] ${
                  active ? "bg-phosphor/15 shadow-[inset_2px_0_0_#00FF41]" : "hover:bg-phosphor/5"
                }`}
              >
                <div className="flex justify-between">
                  <span className={active ? "glow" : ""}>
                    {active ? "»" : ">"} {String(p.id).padStart(2, "0")}. {p.display_name.toUpperCase()}
                  </span>
                  <span className={`text-[10px] ${ALERT_CLASS[p.alert_level]}`}>[{p.alert_level}]</span>
                </div>
                <div className="flex justify-between text-[11px] text-phosphor-dim">
                  <Glyphs text={asciiBar(p.vegetation_pct)} />
                  <span>BSI {p.mean_bsi != null ? p.mean_bsi.toFixed(3) : "--"}</span>
                </div>
              </button>
            </li>
          );
        })}
        {!wilayas.length && <li className="blink px-2 py-2 text-[12px]">&gt; AWAITING BOUNDARY UPLINK…</li>}
      </ul>
    </aside>
  );
}
