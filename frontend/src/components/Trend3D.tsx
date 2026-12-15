"use client";

import { OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { useMemo, useState } from "react";
import NoWebGL from "./NoWebGL";
import SceneLabel from "./SceneLabel";
import { type Palette, useBlueprint } from "@/lib/theme";
import type { Analysis } from "@/lib/types";
import { hasWebGL } from "@/lib/webgl";

interface Row {
  label: string;
  color: string;
  values: (number | null)[];
}

const BAR = 0.55;
const GAP = 0.8; // spacing between months (x)
const ROW_GAP = 1.3; // spacing between series (z)
const MAX_H = 2.6;

function Bars({ rows, months, palette }: { rows: Row[]; months: string[]; palette: Palette }) {
  const [hover, setHover] = useState<{ r: number; m: number } | null>(null);
  const x0 = -((months.length - 1) * GAP) / 2;
  const z0 = -((rows.length - 1) * ROW_GAP) / 2;

  return (
    <group>
      {rows.map((row, r) => {
        const nums = row.values.filter((v): v is number => v != null);
        const lo = Math.min(...nums);
        const hi = Math.max(...nums);
        return (
          <group key={row.label}>
            {row.values.map((v, m) => {
              if (v == null) return null;
              // Each series is scaled to its own 12-month range (labels show real values).
              const h = 0.15 + ((v - lo) / (hi - lo || 1)) * (MAX_H - 0.15);
              const active = hover?.r === r && hover?.m === m;
              return (
                <mesh
                  key={m}
                  position={[x0 + m * GAP, h / 2, z0 + r * ROW_GAP]}
                  onPointerOver={(e) => {
                    e.stopPropagation();
                    setHover({ r, m });
                  }}
                  onPointerOut={() => setHover(null)}
                >
                  <boxGeometry args={[BAR, h, BAR]} />
                  <meshStandardMaterial
                    color={row.color}
                    emissive={row.color}
                    emissiveIntensity={active ? 0.6 : 0.18}
                    transparent
                    opacity={active ? 1 : 0.88}
                  />
                  {active && (
                    <SceneLabel position={[0, h / 2 + 0.3, 0]} zIndex={20}>
                      <div
                        className="bp-num whitespace-nowrap px-1.5 py-0.5 font-data text-[12px] font-semibold"
                        style={{ background: palette.panel, border: `1px solid ${row.color}`, color: palette.ink }}
                      >
                        {row.label} {months[m]} · {v.toFixed(4)}
                      </div>
                    </SceneLabel>
                  )}
                </mesh>
              );
            })}
          </group>
        );
      })}
      {months.map((mo, m) =>
        m % 3 ? null : (
          <SceneLabel key={mo} position={[x0 + m * GAP, 0, z0 + rows.length * ROW_GAP - 0.3]}>
            <div className="bp-num font-data text-[11px] font-medium" style={{ color: palette.dim }}>
              {mo.slice(2).replace("-", "/")}
            </div>
          </SceneLabel>
        ),
      )}
    </group>
  );
}

export default function Trend3D({
  analysis,
  busy,
  className = "",
}: {
  analysis: Analysis | null;
  busy: boolean;
  className?: string;
}) {
  const { palette } = useBlueprint();
  const rows = useMemo<Row[]>(() => {
    if (!analysis) return [];
    const t = analysis.trend;
    const out: Row[] = [
      { label: "SAVI", color: palette.ok, values: t.map((p) => p.savi) },
      { label: "BSI", color: palette.alert, values: t.map((p) => p.bsi) },
    ];
    if (analysis.index !== "SAVI" && analysis.index !== "BSI")
      out.splice(1, 0, { label: analysis.index, color: palette.accent, values: t.map((p) => p.value) });
    return out.filter((r) => r.values.some((v) => v != null));
  }, [analysis, palette]);

  return (
    <section className={`bp-panel flex min-h-0 flex-col ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 pt-2.5">
        <span className="bp-title">Trend_3D · 12-month matrix</span>
        <span className="flex items-center gap-2.5 text-[12px]">
          {rows.map((r) => (
            <span key={r.label} className="flex items-center gap-1 font-ui font-semibold">
              <span className="inline-block h-2.5 w-2.5" style={{ background: r.color }} />
              {r.label}
            </span>
          ))}
        </span>
      </div>
      <div className={`relative min-h-0 flex-1 ${busy ? "opacity-60" : ""}`}>
        {rows.length && !hasWebGL() ? (
          <NoWebGL compact />
        ) : rows.length ? (
          <Canvas camera={{ position: [8.5, 8, 14], fov: 40 }} dpr={[1, 2]} gl={{ alpha: true }}>
            <ambientLight intensity={0.75} />
            <directionalLight position={[5, 8, 5]} intensity={1.1} />
            <gridHelper
              key={palette.floor}
              args={[14, 14, palette.floor, palette.floor]}
              material-transparent
              material-opacity={0.35}
            />
            <Bars rows={rows} months={analysis!.trend.map((p) => p.month)} palette={palette} />
            <OrbitControls
              target={[0, 0.9, 0]}
              autoRotate
              autoRotateSpeed={0.4}
              enableDamping
              enablePan={false}
              minDistance={7}
              maxDistance={24}
            />
          </Canvas>
        ) : (
          <div className="p-3 text-[13px] text-bp-dim">
            {busy ? <span className="text-bp-warn">Awaiting monthly composites…</span> : "Select a Wilaya."}
          </div>
        )}
        {rows.length > 0 && (
          <div className="pointer-events-none absolute bottom-1.5 left-3 text-[11.5px] text-bp-dim">
            Per-series scale · hover = value · drag = orbit
          </div>
        )}
      </div>
    </section>
  );
}
