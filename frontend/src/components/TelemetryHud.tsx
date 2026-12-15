"use client";

import Glyphs from "./Glyphs";
import { ALERT_CLASS, BSI_CRITICAL, asciiBar, fmt, sparkline } from "@/lib/ascii";
import type { Analysis, ClassName } from "@/lib/types";

const CLASS_LABEL: Record<ClassName, string> = {
  CRITICAL_DESERT: "CRIT_DESERT",
  SPARSE_ARID: "SPARSE_ARID",
  MODERATE_VEGETATION: "MOD_VEG",
  DENSE_VEGETATION: "DENSE_VEG",
};
const CLASS_COLOR: Record<ClassName, string> = {
  CRITICAL_DESERT: "glow-crimson",
  SPARSE_ARID: "glow-amber",
  MODERATE_VEGETATION: "glow",
  DENSE_VEGETATION: "glow",
};

function Readout({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="min-w-[92px] border-l border-phosphor/30 pl-2">
      <div className="text-[9px] tracking-[0.18em] text-phosphor-dim">{label}</div>
      <div className={`font-display text-[19px] leading-none ${accent ?? "glow"}`}>{value}</div>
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
  const title = (
    <span className="font-display tracking-[0.2em]">
      ZONAL_TELEMETRY{" "}
      {analysis && (
        <span className="text-phosphor-dim">
          [WILAYA: <span className="glow">{analysis.display_name.toUpperCase()}</span>] {analysis.start_date} →{" "}
          {analysis.end_date}
        </span>
      )}
    </span>
  );

  if (!analysis) {
    return (
      <section className={`glass p-2 text-[11px] ${className}`}>
        <div>{title}</div>
        <div className="mt-2 text-phosphor-dim">
          {busy ? (
            <span className="glow-amber blink">&gt; GEE reduceRegion() IN FLIGHT… (~10–20 s)</span>
          ) : error ? (
            <span className="glow-crimson">&gt; ERR :: {error}</span>
          ) : (
            <>
              &gt; AWAITING TARGET_<span className="blink">█</span>
            </>
          )}
        </div>
      </section>
    );
  }

  const m = analysis.metrics;
  const bsi = m.BSI.mean;
  const critical = analysis.alert_level === "CRITICAL" || (bsi != null && bsi > BSI_CRITICAL);
  const trendVals = analysis.trend.map((t) => t.value);
  const z = analysis.zonal;

  return (
    <section className={`glass flex min-w-0 flex-col gap-1.5 p-2 text-[11px] ${busy ? "opacity-60" : ""} ${className}`}>
      <div className="flex items-center justify-between gap-2 whitespace-nowrap">
        {title}
        <span className={critical ? "glitch-hard glow-crimson" : ALERT_CLASS[analysis.alert_level]}>
          [ALERT: {analysis.alert_level}]{critical && bsi != null && bsi > BSI_CRITICAL ? ` BSI>${BSI_CRITICAL}` : ""}
        </span>
      </div>
      <div className="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-2">
        <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
          <Readout label="MEAN_SAVI" value={fmt(m.SAVI.mean)} />
          <Readout label="MEAN_NDVI" value={fmt(m.NDVI.mean)} />
          <Readout
            label="BSI_SAND_INDEX"
            value={fmt(m.BSI.mean)}
            accent={critical ? "glow-crimson" : bsi != null && bsi > 0.2 ? "glow-amber" : "glow"}
          />
          <Readout label="NDWI_MOISTURE" value={fmt(m.NDWI.mean)} accent="text-[#00C8FF]" />
        </div>

        <div className="min-w-0">
          <div className="mb-0.5 text-[9px] tracking-widest text-phosphor-dim">
            LAND_CLASS :: {z.class_basis} [{z.class_thresholds.join("/")}]
          </div>
          {(Object.keys(CLASS_LABEL) as ClassName[]).map((c) => (
            <div key={c} className="flex gap-2 whitespace-pre leading-[1.35]">
              <span className={CLASS_COLOR[c]}>{CLASS_LABEL[c].padEnd(11)}</span>
              <Glyphs text={asciiBar(z.class_breakdown_pct[c], 12)} />
            </div>
          ))}
        </div>

        <div className="min-w-0 text-phosphor-dim">
          <div className="text-[9px] tracking-widest">
            {analysis.index} :: {analysis.image_count} SCENES · {analysis.scale_m} m/px
          </div>
          <div className="whitespace-nowrap">
            MIN {fmt(z.min, 3)} · MEAN <span className="glow">{fmt(z.mean, 3)}</span> · MAX {fmt(z.max, 3)}
          </div>
          <div className="mt-1 text-[9px] tracking-widest">SEASONAL :: MONTHLY {analysis.index}</div>
          <div className="glow text-[15px] leading-none">
            <Glyphs text={sparkline(trendVals).split("").join(" ")} />
          </div>
          <div className="text-[9px]">
            {analysis.trend[0]?.month} → {analysis.trend[analysis.trend.length - 1]?.month}
          </div>
        </div>
      </div>
    </section>
  );
}
