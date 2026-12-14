"use client";

import Glyphs from "./Glyphs";
import { ALERT_CLASS, BSI_CRITICAL, asciiBar, asciiColumns, fmt, sparkline } from "@/lib/ascii";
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
    <div className="border border-phosphor/25 px-2 py-1">
      <div className="text-[9px] tracking-[0.18em] text-phosphor-dim">{label}</div>
      <div className={`font-display text-lg leading-none ${accent ?? "glow"}`}>{value}</div>
    </div>
  );
}

export default function TelemetryPanel({
  analysis,
  busy,
  error,
}: {
  analysis: Analysis | null;
  busy: boolean;
  error: string | null;
}) {
  if (!analysis) {
    return (
      <section className="panel flex flex-col">
        <div className="panel-title">ZONAL_TELEMETRY</div>
        <div className="p-3 text-[12px] text-phosphor-dim">
          {busy ? (
            <span className="glow-amber blink">&gt; GEE reduceRegion() IN FLIGHT… (~10–20 s)</span>
          ) : error ? (
            <span className="glow-crimson">&gt; ERR :: {error}</span>
          ) : (
            <>&gt; SELECT A WILAYA TO TASK THE SATELLITE_<span className="blink">█</span></>
          )}
        </div>
      </section>
    );
  }

  const m = analysis.metrics;
  const bsi = m.BSI.mean;
  const critical = analysis.alert_level === "CRITICAL" || (bsi != null && bsi > BSI_CRITICAL);
  const trendVals = analysis.trend.map((t) => t.value);
  const cols = asciiColumns(trendVals, 6, 3);
  const valid = trendVals.filter((v): v is number => v != null);
  const z = analysis.zonal;

  return (
    <section className={`panel flex min-h-0 flex-col ${busy ? "opacity-60" : ""}`}>
      <div className="panel-title flex justify-between">
        <span>ZONAL_TELEMETRY</span>
        <span className={ALERT_CLASS[analysis.alert_level]}>[ALERT: {analysis.alert_level}]</span>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2 text-[11px]">
        <div className="flex justify-between text-phosphor-dim">
          <span>
            [WILAYA: <span className="glow">{analysis.display_name.toUpperCase()}</span>]
          </span>
          <span>
            {analysis.start_date} → {analysis.end_date}
          </span>
        </div>

        {critical && (
          <div className="panel panel-crimson p-2">
            <div className="glitch-hard glow-crimson font-display text-base tracking-[0.25em]">[CRITICAL ALERT]</div>
            <div className="glow-crimson mt-0.5">
              SEVERE SAND ENCROACHMENT // BSI {fmt(bsi, 3)} {bsi != null && bsi > BSI_CRITICAL ? ">" : "≤"} THRESHOLD{" "}
              {BSI_CRITICAL.toFixed(2)} · SAVI {fmt(m.SAVI.mean, 3)}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-1.5">
          <Readout label="MEAN_SAVI" value={fmt(m.SAVI.mean)} />
          <Readout label="MEAN_NDVI" value={fmt(m.NDVI.mean)} />
          <Readout
            label="BSI_SAND_INDEX"
            value={fmt(m.BSI.mean)}
            accent={critical ? "glow-crimson" : bsi != null && bsi > 0.2 ? "glow-amber" : "glow"}
          />
          <Readout label="NDWI_MOISTURE" value={fmt(m.NDWI.mean)} accent="text-[#00C8FF]" />
        </div>

        <div className="border border-phosphor/25 p-1.5">
          <div className="mb-0.5 tracking-widest text-phosphor-dim">
            {analysis.index} ZONAL :: {analysis.image_count} SCENES · {analysis.scale_m} m/px ·{" "}
            {z.pixel_count.toLocaleString("en-US")} px
          </div>
          <div className="grid grid-cols-3 gap-1">
            <span>MIN {fmt(z.min, 3)}</span>
            <span>MEAN {fmt(z.mean, 3)}</span>
            <span>MAX {fmt(z.max, 3)}</span>
          </div>
        </div>

        <div className="border border-phosphor/25 p-1.5">
          <div className="mb-0.5 tracking-widest text-phosphor-dim">
            LAND_CLASS_BREAKDOWN :: BASIS {z.class_basis} [{z.class_thresholds.join(" / ")}]
          </div>
          {(Object.keys(CLASS_LABEL) as ClassName[]).map((c) => (
            <div key={c} className="flex justify-between whitespace-pre">
              <span className={CLASS_COLOR[c]}>{CLASS_LABEL[c].padEnd(12)}</span>
              <Glyphs text={asciiBar(z.class_breakdown_pct[c], 14)} />
            </div>
          ))}
        </div>

        <div className="border border-phosphor/25 p-1.5">
          <div className="mb-0.5 tracking-widest text-phosphor-dim">
            SEASONAL_TREND :: MONTHLY MEAN {analysis.index} (12 MO)
          </div>
          <div className="glow text-[16px] leading-none">
            <Glyphs text={sparkline(trendVals).split("").join(" ")} />
          </div>
          <div className="mt-1 text-[10px] leading-[1.1]">
            {cols.map((r, i) => (
              <div key={i}>
                <Glyphs
                  text={`${i === 0 && valid.length ? Math.max(...valid).toFixed(3).padStart(6) : "      "}│${r}`}
                />
              </div>
            ))}
            <div>
              <Glyphs text={`${valid.length ? Math.min(...valid).toFixed(3).padStart(6) : "      "}└${"───".repeat(trendVals.length)}`} />
            </div>
            <div className="text-phosphor-dim">
              <Glyphs text={`       ${analysis.trend.map((t) => t.month.slice(5)).join(" ")}`} />
            </div>
          </div>
          <div className="text-[10px] text-phosphor-dim">
            SCENES/MO: {analysis.trend.map((t) => t.images).join(" ")}
          </div>
        </div>
      </div>
    </section>
  );
}
