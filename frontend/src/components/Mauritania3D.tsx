"use client";

import { Edges, OrbitControls } from "@react-three/drei";
import NoWebGL from "./NoWebGL";
import SceneLabel from "./SceneLabel";
import { hasWebGL } from "@/lib/webgl";
import { Canvas } from "@react-three/fiber";
import type { Position } from "geojson";
import { useMemo, useState } from "react";
import * as THREE from "three";
import GridFloor from "./GridFloor";
import { type Palette, alertColor, useBlueprint } from "@/lib/theme";
import type { IndexName, WilayaFeature, WilayasResponse } from "@/lib/types";

// Planar projection centred on Mauritania; longitude shrunk by cos(lat).
const LON0 = -10.9;
const LAT0 = 21.0;
const KX = Math.cos((LAT0 * Math.PI) / 180);
const project = ([lon, lat]: Position) => new THREE.Vector2((lon - LON0) * KX, lat - LAT0);

const METRIC_KEY: Record<IndexName, "mean_savi" | "mean_ndvi" | "mean_ndwi" | "mean_bsi"> = {
  SAVI: "mean_savi",
  NDVI: "mean_ndvi",
  NDWI: "mean_ndwi",
  BSI: "mean_bsi",
};

const MIN_H = 0.25;
const MAX_H = 3.2;

function shapesOf(f: WilayaFeature): THREE.Shape[] {
  const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  return polys.map(([outer, ...holes]) => {
    const shape = new THREE.Shape(outer.map(project));
    holes.forEach((h) => shape.holes.push(new THREE.Path(h.map(project))));
    return shape;
  });
}

function Prism({
  feature,
  height,
  value,
  index,
  focused,
  onOpen,
  palette,
}: {
  palette: Palette;
  feature: WilayaFeature;
  height: number;
  value: number | null;
  index: IndexName;
  focused: boolean;
  onOpen: (f: WilayaFeature) => void;
}) {
  const [hover, setHover] = useState(false);
  const p = feature.properties;
  const geometry = useMemo(() => {
    const g = new THREE.ExtrudeGeometry(shapesOf(feature), { depth: 1, bevelEnabled: false });
    g.rotateX(-Math.PI / 2); // shape plane -> ground, extrusion -> +Y, north -> -Z
    return g;
  }, [feature]);
  const color = alertColor(palette, p.alert_level);
  const [lx, ly] = p.label_point ?? [LON0, LAT0];
  const label = project([lx, ly]);
  const h = hover ? height + 0.35 : height;
  const lit = hover || focused;

  return (
    <group>
      <mesh
        geometry={geometry}
        scale={[1, h, 1]}
        onClick={(e) => {
          e.stopPropagation();
          onOpen(feature);
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHover(true);
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          setHover(false);
          document.body.style.cursor = "";
        }}
      >
        <meshStandardMaterial
          color={color}
          emissive={hover ? palette.accent : color}
          emissiveIntensity={hover ? 0.4 : focused ? 0.28 : 0.1}
          roughness={0.7}
          metalness={0.1}
        />
        <Edges threshold={80} color={lit ? palette.accent : palette.edge} />
      </mesh>
      <SceneLabel position={[label.x, h + 0.15, -label.y]}>
        <div
          className="whitespace-nowrap px-1.5 py-0.5 text-center font-ui leading-tight"
          style={
            hover
              ? { background: palette.panel, border: `1px solid ${palette.accent}`, color: palette.ink, fontSize: 12.5, fontWeight: 600 }
              : { color: palette.ink, fontSize: 11.5, fontWeight: focused ? 700 : 600, textShadow: `0 0 3px ${palette.bg}, 0 0 6px ${palette.bg}` }
          }
        >
          {p.display_name.toUpperCase()}
          {hover && (
            <div className="bp-num mt-0.5 font-data text-[12px] font-medium">
              <span style={{ color }}>{p.alert_level}</span> · {index} {value != null ? value.toFixed(3) : "--"}
              <div style={{ color: palette.accent }}>Click → satellite deep-dive</div>
            </div>
          )}
        </div>
      </SceneLabel>
    </group>
  );
}

/** Full-viewport 3D prism map of Mauritania over the ambient wireframe grid. */
export default function Mauritania3D({
  wilayas,
  focused,
  index,
  onOpen,
}: {
  wilayas: WilayasResponse | null;
  focused: string | null;
  index: IndexName;
  onOpen: (f: WilayaFeature) => void;
}) {
  const [spin, setSpin] = useState(true);
  const { palette } = useBlueprint();
  const key = METRIC_KEY[index];

  // Height = metric normalised across Wilayas (min -> MIN_H, max -> MAX_H).
  const heights = useMemo(() => {
    const vals = (wilayas?.features ?? []).map((f) => f.properties[key]);
    const nums = vals.filter((v): v is number => v != null);
    const lo = Math.min(...nums);
    const hi = Math.max(...nums);
    return vals.map((v) => (v == null || !nums.length ? MIN_H : MIN_H + ((v - lo) / (hi - lo || 1)) * (MAX_H - MIN_H)));
  }, [wilayas, key]);

  if (!hasWebGL()) return <NoWebGL />;

  return (
    <div className="absolute inset-0">
      <Canvas camera={{ position: [0, 19, 17.5], fov: 40 }} dpr={[1, 2]} gl={{ alpha: true }}>
        <GridFloor palette={palette} />
        <ambientLight intensity={0.55} />
        <directionalLight position={[6, 12, 4]} intensity={1.2} />
        <pointLight position={[-6, 6, -6]} intensity={18} color={palette.accent} />
        {wilayas?.features.map((f, i) => (
          <Prism
            key={f.properties.NAME_1}
            feature={f}
            height={heights[i]}
            value={f.properties[key]}
            index={index}
            focused={f.properties.NAME_1 === focused}
            onOpen={onOpen}
            palette={palette}
          />
        ))}
        <OrbitControls
          autoRotate={spin}
          autoRotateSpeed={0.5}
          enableDamping
          maxPolarAngle={Math.PI / 2.1}
          minDistance={6}
          maxDistance={40}
        />
      </Canvas>

      <div className="absolute bottom-2 right-2 z-10 flex flex-wrap items-center justify-end gap-1.5">
        <div className="bp-panel flex items-center gap-3 px-2.5 py-1 text-[12px]">
          <span className="bp-label">Alert</span>
          {(["LOW", "MODERATE", "HIGH", "CRITICAL"] as const).map((l) => (
            <span key={l} className="flex items-center gap-1 font-ui font-semibold">
              <span className="inline-block h-2.5 w-2.5" style={{ background: alertColor(palette, l) }} />
              {l}
            </span>
          ))}
          <span className="text-bp-dim">· height = mean {index}</span>
        </div>
        <button className="bp-btn bp-panel" data-active={spin} onClick={() => setSpin((s) => !s)}>
          Auto-rotate {spin ? "on" : "off"}
        </button>
      </div>
      {wilayas && !wilayas.summary_ready && (
        <div className="bp-panel pointer-events-none absolute bottom-12 left-1/2 -translate-x-1/2 px-3 py-1 text-[13px] text-bp-warn">
          National Earth Engine sweep in progress — prism heights pending…
        </div>
      )}
    </div>
  );
}
