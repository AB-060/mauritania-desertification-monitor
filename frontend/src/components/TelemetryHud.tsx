"use client";

import { Meter, Sparkline } from "./Hud";
import { BSI_CRITICAL, fmt } from "@/lib/format";
import { alertColor, useBlueprint } from "@/lib/theme";
import type { Analysis, ClassName } from "@/lib/types";

const CLASS_LABEL: Record<ClassName, string> = {
  CRITICAL_DESERT: "Critical desert",
  SPARSE_ARID: "Sparse arid",
  MODERATE_VEGETATION: "Moderate veg.",
  DENSE_VEGETATION: "Dense veg.",
};

function Kpi({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="min-w-[128px] border-l-2 pl-2.5" style={{ borderColor: color ?? "var(--bp-accent)" }}>
      <div className="bp-label">{label}</div>
      <div className="bp-kpi" style={{ color: color ?? "var(--bp-ink)" }}>
        {value}
      </div>
    </div>
  );
}

/** ZONAL_TELEMETRY laid out horizontally for the top HUD bar. */
export default function TelemetryHud({
  analysis,
  busy,
  error,
  className = "",
}: {
  analysis: Analysis | null;
  busy: boolean;
  error: string | null;
  className?: string;
}) {
  const { palette: P } = useBlueprint();

  const header = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="bp-title">Zonal_Telemetry</span>
      {analysis && (
        <>
          <span className="font-ui text-[14px] font-semibold">{analysis.display_name}</span>
          <span className="bp-num text-[12.5px] text-bp-dim">
            {analysis.start_date} → {analysis.end_date}
          </span>
        </>
      )}
    </div>
  );

  if (!analysis) {
    return (
      <section className={`bp-panel p-3 ${className}`}>
        {header}
        <div className="mt-3 text-[13.5px]">
          {busy ? (
            <span className="text-bp-warn">Computing zonal statistics in Earth Engine (≈ 10–20 s)…</span>
          ) : error ? (
            <span className="text-bp-alert">Error: {error}</span>
          ) : (
            <span className="text-bp-dim">Awaiting target Wilaya…</span>
          )}
        </div>
      </section>
    );
  }

  const m = analysis.metrics;
  const bsi = m.BSI.mean;
  const critical = analysis.alert_level === "CRITICAL" || (bsi != null && bsi > BSI_CRITICAL);
  const z = analysis.zonal;
  const alert = alertColor(P, analysis.alert_level);
  const classColor: Record<ClassName, string> = {
    CRITICAL_DESERT: P.alert,
    SPARSE_ARID: P.warn,
    MODERATE_VEGETATION: P.ok,
    DENSE_VEGETATION: P.dense,
  };

  return (
    <section className={`bp-panel flex min-w-0 flex-col gap-2 p-3 ${busy ? "opacity-70" : ""} ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {header}
        <span className="bp-badge" style={{ color: alert }}>
          ALERT: {analysis.alert_level}
          {critical && bsi != null && bsi > BSI_CRITICAL ? ` · BSI > ${BSI_CRITICAL}` : ""}
        </span>
      </div>

      <div className="flex min-w-0 flex-wrap items-start gap-x-6 gap-y-3">
        <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
          <Kpi label="Mean SAVI" value={fmt(m.SAVI.mean)} color={P.ok} />
          <Kpi label="Mean NDVI" value={fmt(m.NDVI.mean)} color={P.ok} />
          <Kpi label="BSI sand index" value={fmt(m.BSI.mean)} color={critical ? P.alert : bsi != null && bsi > 0.2 ? P.warn : P.ok} />
          <Kpi label="NDWI moisture" value={fmt(m.NDWI.mean)} color={P.water} />
        </div>

        <div className="min-w-[300px]">
          <div className="bp-label mb-1">
            Land class · basis {z.class_basis} [{z.class_thresholds.join(" / ")}]
          </div>
          {(Object.keys(CLASS_LABEL) as ClassName[]).map((c) => (
            <div key={c} className="grid grid-cols-[118px_1fr_58px] items-center gap-2 text-[13px] leading-[1.7]">
              <span className="font-ui font-medium">{CLASS_LABEL[c]}</span>
              <Meter pct={z.class_breakdown_pct[c]} color={classColor[c]} width={120} />
              <span className="bp-num text-right">
                {z.class_breakdown_pct[c] != null ? `${z.class_breakdown_pct[c]!.toFixed(1)}%` : "--"}
              </span>
            </div>
          ))}
        </div>

        <div className="min-w-[220px] text-[13px]">
          <div className="bp-label mb-1">
            {analysis.index} zonal · {analysis.image_count} scenes · {analysis.scale_m} m/px
          </div>
          <div className="bp-num grid grid-cols-3 gap-2">
            <span>
              <span className="text-bp-dim">min </span>
              {fmt(z.min, 3)}
            </span>
            <span className="font-semibold">
              <span className="font-normal text-bp-dim">mean </span>
              {fmt(z.mean, 3)}
            </span>
            <span>
              <span className="text-bp-dim">max </span>
              {fmt(z.max, 3)}
            </span>
          </div>
          <div className="bp-label mb-0.5 mt-2">Monthly {analysis.index} (12 mo)</div>
          <Sparkline values={analysis.trend.map((t) => t.value)} color={P.accent} width={220} />
          <div className="bp-num flex justify-between text-[12px] text-bp-dim">
            <span>{analysis.trend[0]?.month}</span>
            <span>{analysis.trend[analysis.trend.length - 1]?.month}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
