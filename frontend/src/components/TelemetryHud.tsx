"use client";

import { Meter, Sparkline } from "./Hud";
import { BSI_CRITICAL, fmt } from "@/lib/format";
import { alertColor, useBlueprint } from "@/lib/theme";
import type { Analysis, ClassName } from "@/lib/types";

const CLASS_LABEL: Record<ClassName, string> = {
  CRITICAL_DESERT: "Critical",
  SPARSE_ARID: "Sparse arid",
  MODERATE_VEGETATION: "Moderate",
  DENSE_VEGETATION: "Dense",
};

function Kpi({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="border-l-2 pl-2" style={{ borderColor: color }}>
      <div className="bp-label leading-tight">{label}</div>
      <div className="bp-num font-data text-[18px] font-semibold leading-tight" style={{ color }}>
        {value}
      </div>
    </div>
  );
}

/** Compact ZONAL_TELEMETRY strip: KPIs, land-class bars and a slim monthly sparkline. */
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
    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
      <span className="bp-title">Zonal_Telemetry</span>
      {analysis && (
        <>
          <span className="font-ui text-[14px] font-semibold">{analysis.display_name}</span>
          <span className="bp-num text-[12.5px] text-bp-dim">
            {analysis.start_date} → {analysis.end_date} · {analysis.image_count} scenes · {analysis.scale_m} m/px
          </span>
        </>
      )}
    </div>
  );

  if (!analysis) {
    return (
      <section className={`bp-panel p-2.5 ${className}`}>
        {header}
        <div className="mt-1.5 text-[13px]">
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
    <section className={`bp-panel flex min-w-0 flex-col gap-2 p-2.5 ${busy ? "opacity-70" : ""} ${className}`}>
      <div className="flex items-center justify-between gap-2">
        {header}
        <span className="bp-badge shrink-0" style={{ color: alert }}>
          ALERT: {analysis.alert_level}
        </span>
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2">
        <div className="flex gap-3">
          <Kpi label="Mean SAVI" value={fmt(m.SAVI.mean, 3)} color={P.ok} />
          <Kpi label="Mean NDVI" value={fmt(m.NDVI.mean, 3)} color={P.ok} />
          <Kpi label="BSI sand" value={fmt(m.BSI.mean, 3)} color={critical ? P.alert : bsi != null && bsi > 0.2 ? P.warn : P.ok} />
          <Kpi label="NDWI" value={fmt(m.NDWI.mean, 3)} color={P.water} />
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5" title={`Land class · basis ${z.class_basis} [${z.class_thresholds.join(" / ")}]`}>
          {(Object.keys(CLASS_LABEL) as ClassName[]).map((c) => (
            <div key={c} className="grid grid-cols-[74px_56px_44px] items-center gap-1.5 text-[12.5px] leading-[1.45]">
              <span className="font-ui font-medium">{CLASS_LABEL[c]}</span>
              <Meter pct={z.class_breakdown_pct[c]} color={classColor[c]} width={56} />
              <span className="bp-num text-right">
                {z.class_breakdown_pct[c] != null ? `${z.class_breakdown_pct[c]!.toFixed(1)}%` : "--"}
              </span>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="text-[12.5px] leading-[1.45]">
            <div className="bp-label">Monthly {analysis.index}</div>
            <div className="bp-num text-bp-dim">
              {fmt(z.min, 2)} / <span className="font-semibold text-bp-ink">{fmt(z.mean, 3)}</span> / {fmt(z.max, 2)}
            </div>
          </div>
          <Sparkline values={analysis.trend.map((t) => t.value)} color={P.accent} width={128} height={24} />
        </div>
      </div>
    </section>
  );
}
