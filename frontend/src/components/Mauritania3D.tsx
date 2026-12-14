"use client";

import { Edges, Html, OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import type { Position } from "geojson";
import { useMemo, useState } from "react";
import * as THREE from "three";
import { ALERT_COLOR } from "@/lib/ascii";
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
  selected,
  onSelect,
}: {
  feature: WilayaFeature;
  height: number;
  value: number | null;
  index: IndexName;
  selected: boolean;
  onSelect: (name: string) => void;
}) {
  const [hover, setHover] = useState(false);
  const p = feature.properties;
  const geometry = useMemo(() => {
    const g = new THREE.ExtrudeGeometry(shapesOf(feature), { depth: 1, bevelEnabled: false });
    g.rotateX(-Math.PI / 2); // shape plane -> ground, extrusion -> +Y, north -> -Z
    return g;
  }, [feature]);
  const color = ALERT_COLOR[p.alert_level];
  const [lx, ly] = p.label_point ?? [LON0, LAT0];
  const label = project([lx, ly]);
  const h = selected ? height + 0.35 : height;

  return (
    <group>
      <mesh
        geometry={geometry}
        scale={[1, h, 1]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(p.NAME_1);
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
          color={selected ? "#00FF41" : color}
          emissive={selected ? "#00FF41" : color}
          emissiveIntensity={selected ? 0.5 : hover ? 0.4 : 0.12}
          roughness={0.7}
          metalness={0.1}
        />
        <Edges threshold={80} color={selected || hover ? "#CCFFDD" : "#00FF41"} />
      </mesh>
      <Html position={[label.x, h + 0.15, -label.y]} center zIndexRange={[50, 0]} style={{ pointerEvents: "none" }}>
        <div
          className={`whitespace-nowrap px-1 text-center text-[9px] leading-tight tracking-wider ${
            selected || hover ? "border border-phosphor bg-black/85 glow" : "text-phosphor/80"
          }`}
        >
          {p.display_name.toUpperCase()}
          {(selected || hover) && (
            <div style={{ color }}>
              {index} {value != null ? value.toFixed(3) : "--"} · {p.alert_level}
            </div>
          )}
        </div>
      </Html>
    </group>
  );
}

export default function Mauritania3D({
  wilayas,
  selected,
  index,
  onSelect,
}: {
  wilayas: WilayasResponse | null;
  selected: string | null;
  index: IndexName;
  onSelect: (name: string) => void;
}) {
  const [spin, setSpin] = useState(true);
  const key = METRIC_KEY[index];

  // Height = metric normalised across Wilayas (min -> MIN_H, max -> MAX_H).
  const heights = useMemo(() => {
    const vals = (wilayas?.features ?? []).map((f) => f.properties[key]);
    const nums = vals.filter((v): v is number => v != null);
    const lo = Math.min(...nums);
    const hi = Math.max(...nums);
    return vals.map((v) => (v == null || !nums.length ? MIN_H : MIN_H + ((v - lo) / (hi - lo || 1)) * (MAX_H - MIN_H)));
  }, [wilayas, key]);

  const range = useMemo(() => {
    const nums = (wilayas?.features ?? []).map((f) => f.properties[key]).filter((v): v is number => v != null);
    return nums.length ? [Math.min(...nums), Math.max(...nums)] : null;
  }, [wilayas, key]);

  return (
    <div className="relative h-full w-full bg-void">
      <Canvas camera={{ position: [0, 13, 10.5], fov: 45 }} dpr={[1, 2]}>
        <color attach="background" args={["#050505"]} />
        <fog attach="fog" args={["#050505", 18, 34]} />
        <ambientLight intensity={0.55} />
        <directionalLight position={[6, 12, 4]} intensity={1.2} />
        <pointLight position={[-6, 6, -6]} intensity={30} color="#00FF41" />
        <gridHelper args={[30, 30, "#00FF41", "#0b3d17"]} position={[0, -0.01, 0]} />
        {wilayas?.features.map((f, i) => (
          <Prism
            key={f.properties.NAME_1}
            feature={f}
            height={heights[i]}
            value={f.properties[key]}
            index={index}
            selected={f.properties.NAME_1 === selected}
            onSelect={onSelect}
          />
        ))}
        <OrbitControls
          autoRotate={spin}
          autoRotateSpeed={0.6}
          enableDamping
          maxPolarAngle={Math.PI / 2.1}
          minDistance={5}
          maxDistance={28}
        />
      </Canvas>

      <div className="pointer-events-none absolute left-2 top-2 text-[10px] leading-tight tracking-wider">
        <div className="glow">[VIEWPORT: MAURITANIA_3D // PRISM MAP]</div>
        <div className="text-phosphor-dim">
          HEIGHT = MEAN_{index} (90D) {range ? `· ${range[0].toFixed(3)} → ${range[1].toFixed(3)}` : ""}
        </div>
        <div className="text-phosphor-dim">COLOUR = ALERT LEVEL · DRAG = ORBIT · WHEEL = ZOOM</div>
      </div>
      <div className="absolute bottom-2 right-2 flex gap-1 text-[10px]">
        {(["LOW", "MODERATE", "HIGH", "CRITICAL"] as const).map((l) => (
          <span key={l} className="border border-phosphor/30 bg-black/80 px-1" style={{ color: ALERT_COLOR[l] }}>
            ■ {l}
          </span>
        ))}
        <button className="term-btn bg-black/80" data-active={spin} onClick={() => setSpin((s) => !s)}>
          AUTO_ROTATE {spin ? "ON" : "OFF"}
        </button>
      </div>
      {!wilayas?.summary_ready && (
        <div className="glow-amber blink absolute left-1/2 top-2 -translate-x-1/2 text-[11px]">
          &gt; NATIONAL SWEEP IN PROGRESS — HEIGHTS PENDING…
        </div>
      )}
    </div>
  );
}
