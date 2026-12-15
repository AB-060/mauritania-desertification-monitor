"use client";

import Link from "next/link";
import { Meter } from "./Hud";
import { alertColor, useBlueprint } from "@/lib/theme";
import type { WilayaFeature } from "@/lib/types";
import { wilayaSlug } from "@/lib/wilaya";

/**
 * Wilaya selector on the left edge. Clicking a row opens the Wilaya deep-dive
 * route; the ◎ button only re-targets the top telemetry.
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
  const { palette: P } = useBlueprint();
  return (
    <aside className={`bp-panel flex min-h-0 flex-col ${className}`}>
      <div className="flex items-baseline justify-between px-3 pt-2.5">
        <span className="bp-title">Wilaya_Selector</span>
        <span className="bp-label">{wilayas.length} zones</span>
      </div>
      <div className="px-3 pb-2 pt-0.5 text-[12px] text-bp-dim">
        Vegetation = mean SAVI / 0.5 · 90-day composite
        <br />
        {summaryReady && window?.start_date ? (
          <span className="bp-num">
            {window.start_date} → {window.end_date}
          </span>
        ) : (
          <span className="text-bp-warn">National Earth Engine sweep in progress…</span>
        )}
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto border-t" style={{ borderColor: "var(--bp-line)" }}>
        {wilayas.map((f) => {
          const p = f.properties;
          const active = p.NAME_1 === focused;
          const color = alertColor(P, p.alert_level);
          return (
            <li key={p.NAME_1} className="bp-row flex items-stretch border-b" data-active={active} style={{ borderColor: "var(--bp-line)" }}>
              <Link
                href={`/wilaya/${wilayaSlug(p.display_name)}${query}`}
                className="block min-w-0 flex-1 px-3 py-1.5"
                title={`Open the ${p.display_name} satellite deep-dive`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-ui text-[13.5px] font-semibold leading-snug">
                    <span className="bp-num mr-1.5 text-bp-dim">{String(p.id).padStart(2, "0")}</span>
                    {p.display_name}
                  </span>
                  <span className="bp-badge mt-0.5" style={{ color }}>
                    {p.alert_level}
                  </span>
                </div>
                <div className="bp-num mt-1 flex items-center gap-2 text-[12.5px]">
                  <Meter pct={p.vegetation_pct} color={P.ok} width={84} />
                  <span className="w-[46px] text-right">{p.vegetation_pct != null ? `${p.vegetation_pct.toFixed(1)}%` : "--"}</span>
                  <span className="ml-auto text-bp-dim">
                    BSI <span className="text-bp-ink">{p.mean_bsi != null ? p.mean_bsi.toFixed(3) : "--"}</span>
                  </span>
                </div>
              </Link>
              <button
                onClick={() => onFocus(p.NAME_1)}
                className={`w-9 shrink-0 border-l text-[15px] ${active ? "text-bp-accent" : "text-bp-dim hover:text-bp-accent"}`}
                style={{ borderColor: "var(--bp-line)" }}
                title="Show this Wilaya in the top telemetry"
                aria-label={`Target telemetry on ${p.display_name}`}
              >
                ◎
              </button>
            </li>
          );
        })}
        {!wilayas.length && <li className="px-3 py-2 text-bp-dim">Awaiting boundary uplink…</li>}
      </ul>
    </aside>
  );
}
