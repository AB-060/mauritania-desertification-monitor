"use client";

import { OrbitControls } from "@react-three/drei";
import NoWebGL from "./NoWebGL";
import SceneLabel from "./SceneLabel";
import { hasWebGL } from "@/lib/webgl";
import { Canvas } from "@react-three/fiber";
import { useMemo, useState } from "react";
import type { Analysis } from "@/lib/types";

interface Row {
  label: string;
  color: string;
  values: (number | null)[];
}

const BAR = 0.55;
const GAP = 0.8; // spacing between months (x)
const ROW_GAP = 1.3; // spacing between series (z)
const MAX_H = 2.6;

function Bars({ rows, months }: { rows: Row[]; months: string[] }) {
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
                    emissiveIntensity={active ? 0.9 : 0.3}
                    transparent
                    opacity={active ? 1 : 0.82}
                  />
                  {active && (
                    <SceneLabel position={[0, h / 2 + 0.3, 0]}>
                      <div className="whitespace-nowrap border border-phosphor bg-black/90 px-1 text-[10px] glow">
                        {row.label} {months[m]} :: {v.toFixed(4)}
                      </div>
                    </SceneLabel>
                  )}
                </mesh>
              );
            })}
            <SceneLabel position={[x0 - 1.1, 0.1, z0 + r * ROW_GAP]}>
              <div className="whitespace-nowrap text-[10px] tracking-wider" style={{ color: row.color }}>
                {row.label}
              </div>
            </SceneLabel>
          </group>
        );
      })}
      {months.map((mo, m) => (
        <SceneLabel key={mo} position={[x0 + m * GAP, 0, z0 + rows.length * ROW_GAP - 0.4]}>
          <div className="text-[9px] text-phosphor-dim">{mo.slice(5)}</div>
        </SceneLabel>
      ))}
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
  const rows = useMemo<Row[]>(() => {
    if (!analysis) return [];
    const t = analysis.trend;
    const out: Row[] = [
      { label: "SAVI", color: "#00FF41", values: t.map((p) => p.savi) },
      { label: "BSI", color: "#FF003C", values: t.map((p) => p.bsi) },
    ];
    if (analysis.index !== "SAVI" && analysis.index !== "BSI")
      out.splice(1, 0, { label: analysis.index, color: "#00C8FF", values: t.map((p) => p.value) });
    return out.filter((r) => r.values.some((v) => v != null));
  }, [analysis]);

  return (
    <section className={`glass flex min-h-0 flex-col ${className}`}>
      <div className="flex justify-between px-2 pt-1 font-display text-[11px] tracking-[0.18em]">
        <span>TREND_3D :: 12-MONTH SPECTRAL MATRIX</span>
        <span className="text-phosphor-dim">{analysis ? `[${analysis.display_name.toUpperCase()}]` : "[STANDBY]"}</span>
      </div>
      <div className={`relative min-h-0 flex-1 ${busy ? "opacity-50" : ""}`}>
        {rows.length && !hasWebGL() ? (
          <NoWebGL compact />
        ) : rows.length ? (
          <Canvas camera={{ position: [8.5, 8, 14], fov: 40 }} dpr={[1, 2]} gl={{ alpha: true }}>
            <ambientLight intensity={0.6} />
            <directionalLight position={[5, 8, 5]} intensity={1.1} />
            <gridHelper args={[14, 14, "#00FF41", "#0b3d17"]} />
            <Bars rows={rows} months={analysis!.trend.map((p) => p.month)} />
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
          <div className="p-3 text-[12px] text-phosphor-dim">
            {busy ? <span className="glow-amber blink">&gt; AWAITING MONTHLY COMPOSITES…</span> : "> SELECT A WILAYA_"}
          </div>
        )}
        {rows.length > 0 && (
          <div className="pointer-events-none absolute bottom-1 left-2 text-[9px] text-phosphor-dim">
            EACH SERIES SCALED TO ITS OWN 12-MO RANGE · HOVER = VALUE · DRAG = ORBIT
          </div>
        )}
      </div>
    </section>
  );
}
