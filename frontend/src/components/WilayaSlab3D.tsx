"use client";

import { Line, OrbitControls } from "@react-three/drei";
import SceneLabel from "./SceneLabel";
import { Canvas, useFrame } from "@react-three/fiber";
import type { Position } from "geojson";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import GridFloor from "./GridFloor";
import type { SamplePoint, Satellite3D } from "@/lib/types";
import { type Palette, statusColor, useBlueprint } from "@/lib/theme";

export type TextureMode = "TRUE_COLOR" | "OVERLAY";
export type PillarMetric = "SAVI" | "BSI";
export type TexState = "loading" | "ready" | "error";

const EXTENT = 10; // world units spanned by the longest bbox side
const RELIEF = 0.9; // world units for the Wilaya's full SRTM elevation range
const THICK = 0.35; // slab thickness below the lowest terrain
const SEG = 180; // terrain mesh resolution along the longest side
const PILLAR_MAX = 3.2;

/** Lon/lat <-> world mapping + SRTM height sampler for one Wilaya. */
export function useFrame3D(data: Satellite3D) {
  return useMemo(() => {
    const [minx, miny, maxx, maxy] = data.bbox;
    const cLon = (minx + maxx) / 2;
    const cLat = (miny + maxy) / 2;
    const k = Math.cos((cLat * Math.PI) / 180);
    const wDeg = (maxx - minx) * k;
    const hDeg = maxy - miny;
    const S = EXTENT / Math.max(wDeg, hDeg);
    const toXZ = (lon: number, lat: number): [number, number] => [(lon - cLon) * k * S, -(lat - cLat) * S];

    const { rows, cols, values } = data.elevation;
    const eMin = data.elevation.min ?? 0;
    const eMax = data.elevation.max ?? 1;
    const span = eMax - eMin || 1;
    const at = (r: number, c: number) => {
      const v = values[Math.max(0, Math.min(rows - 1, r)) * cols + Math.max(0, Math.min(cols - 1, c))];
      return v ?? eMin;
    };
    const elevation = (lon: number, lat: number) => {
      const fx = ((lon - minx) / (maxx - minx)) * cols - 0.5;
      const fy = ((maxy - lat) / (maxy - miny)) * rows - 0.5;
      const c0 = Math.floor(fx);
      const r0 = Math.floor(fy);
      const tx = fx - c0;
      const ty = fy - r0;
      const top = at(r0, c0) * (1 - tx) + at(r0, c0 + 1) * tx;
      const bot = at(r0 + 1, c0) * (1 - tx) + at(r0 + 1, c0 + 1) * tx;
      return top * (1 - ty) + bot * ty;
    };
    const height = (lon: number, lat: number) => ((elevation(lon, lat) - eMin) / span) * RELIEF;
    // Vertical exaggeration relative to the horizontal scale (1 deg lat ≈ 110.57 km).
    const exaggeration = RELIEF / span / (S / 110570);
    return { minx, miny, maxx, maxy, wDeg, hDeg, S, toXZ, height, exaggeration, width: wDeg * S, depth: hDeg * S };
  }, [data]);
}

type Frame3D = ReturnType<typeof useFrame3D>;

function rings(geom: Satellite3D["geometry"]): Position[][] {
  return geom.type === "Polygon" ? geom.coordinates : geom.coordinates.flat();
}

/** Binary mask of the Wilaya polygon in thumbnail (bbox) pixel space, used as alphaMap. */
function useBoundaryMask(data: Satellite3D, f: Frame3D) {
  return useMemo(() => {
    const W = 1024;
    const H = Math.max(16, Math.round((W * (f.maxy - f.miny)) / (f.maxx - f.minx)));
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#fff";
    const polys = data.geometry.type === "Polygon" ? [data.geometry.coordinates] : data.geometry.coordinates;
    for (const poly of polys) {
      ctx.beginPath();
      for (const ring of poly) {
        ring.forEach(([lon, lat], i) => {
          const x = ((lon - f.minx) / (f.maxx - f.minx)) * W;
          const y = ((f.maxy - lat) / (f.maxy - f.miny)) * H;
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        });
        ctx.closePath();
      }
      ctx.fill("evenodd");
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }, [data, f]);
}

function useRemoteTexture(url: string, onState: (s: TexState) => void) {
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  const cb = useRef(onState);
  useEffect(() => {
    cb.current = onState;
  }, [onState]);
  useEffect(() => {
    let alive = true;
    let loaded: THREE.Texture | null = null;
    cb.current("loading");
    new THREE.TextureLoader().setCrossOrigin("anonymous").load(
      url,
      (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        loaded = t;
        if (!alive) return t.dispose();
        setTex(t);
        cb.current("ready");
      },
      undefined,
      () => alive && cb.current("error"),
    );
    return () => {
      alive = false;
      loaded?.dispose();
      setTex(null);
    };
  }, [url]);
  return tex;
}

function Terrain({ f, map, mask, palette }: { f: Frame3D; map: THREE.Texture | null; mask: THREE.Texture; palette: Palette }) {
  const geometry = useMemo(() => {
    const segX = f.width >= f.depth ? SEG : Math.max(8, Math.round((SEG * f.width) / f.depth));
    const segY = f.depth >= f.width ? SEG : Math.max(8, Math.round((SEG * f.depth) / f.width));
    const g = new THREE.PlaneGeometry(f.width, f.depth, segX, segY);
    g.rotateX(-Math.PI / 2); // plane +Y (north) -> -Z; uv (0,0) = south-west corner
    const pos = g.attributes.position as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const lon = f.minx + uv.getX(i) * (f.maxx - f.minx);
      const lat = f.miny + uv.getY(i) * (f.maxy - f.miny);
      pos.setY(i, f.height(lon, lat));
    }
    g.computeVertexNormals();
    return g;
  }, [f]);
  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial
        key={map ? map.uuid : "none"}
        map={map}
        alphaMap={mask}
        alphaTest={0.5}
        color={map ? "#ffffff" : palette.wallTop}
        emissive={map ? "#000000" : palette.accent}
        emissiveIntensity={map ? 0 : 0.08}
        roughness={0.95}
        metalness={0}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

/** Cut-slab walls from the terrain edge down to the slab base, plus the base cap. */
function Walls({ data, f, palette }: { data: Satellite3D; f: Frame3D; palette: Palette }) {
  const { walls, base } = useMemo(() => {
    const pos: number[] = [];
    const col: number[] = [];
    const top = new THREE.Color(palette.wallTop);
    const bottom = new THREE.Color(palette.wallBottom);
    const shapes: THREE.Shape[] = [];
    const polys = data.geometry.type === "Polygon" ? [data.geometry.coordinates] : data.geometry.coordinates;
    for (const poly of polys) {
      poly.forEach((ring, ri) => {
        for (let i = 0; i < ring.length - 1; i++) {
          const [a, b] = [ring[i], ring[i + 1]];
          const [ax, az] = f.toXZ(a[0], a[1]);
          const [bx, bz] = f.toXZ(b[0], b[1]);
          const ah = f.height(a[0], a[1]);
          const bh = f.height(b[0], b[1]);
          pos.push(ax, -THICK, az, bx, -THICK, bz, bx, bh, bz, ax, -THICK, az, bx, bh, bz, ax, ah, az);
          [bottom, bottom, top, bottom, top, top].forEach((c) => col.push(c.r, c.g, c.b));
        }
        const pts = ring.map(([lon, lat]) => {
          const [x, z] = f.toXZ(lon, lat);
          return new THREE.Vector2(x, -z);
        });
        if (ri === 0) shapes.push(new THREE.Shape(pts));
        else shapes[shapes.length - 1].holes.push(new THREE.Path(pts));
      });
    }
    const w = new THREE.BufferGeometry();
    w.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    w.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    w.computeVertexNormals();
    const b = new THREE.ShapeGeometry(shapes);
    b.rotateX(-Math.PI / 2);
    b.translate(0, -THICK, 0);
    return { walls: w, base: b };
  }, [data, f, palette]);

  return (
    <group>
      <mesh geometry={walls}>
        <meshStandardMaterial vertexColors side={THREE.DoubleSide} roughness={1} emissive={palette.accent} emissiveIntensity={0.03} />
      </mesh>
      <mesh geometry={base}>
        <meshBasicMaterial color={palette.wallBottom} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

/** Accent perimeter traced on the terrain surface and along the slab base. */
function Perimeter({ data, f, palette }: { data: Satellite3D; f: Frame3D; palette: Palette }) {
  const lines = useMemo(
    () =>
      rings(data.geometry).map((ring) => ({
        top: ring.map(([lon, lat]) => {
          const [x, z] = f.toXZ(lon, lat);
          return new THREE.Vector3(x, f.height(lon, lat) + 0.02, z);
        }),
        bottom: ring.map(([lon, lat]) => {
          const [x, z] = f.toXZ(lon, lat);
          return new THREE.Vector3(x, -THICK, z);
        }),
      })),
    [data, f],
  );
  return (
    <group>
      {lines.map((l, i) => (
        <group key={i}>
          <Line points={l.top} color={palette.accent} lineWidth={5} transparent opacity={0.22} />
          <Line points={l.top} color={palette.accent} lineWidth={1.8} />
          <Line points={l.bottom} color={palette.accent} lineWidth={1} transparent opacity={0.45} />
        </group>
      ))}
    </group>
  );
}

export function pillarHeight(p: SamplePoint, metric: PillarMetric): number {
  const v = metric === "SAVI" ? p.savi : p.bsi;
  if (v == null) return 0.1;
  const k = metric === "SAVI" ? v / 0.4 : (v + 0.1) / 0.5;
  return 0.15 + Math.max(0, Math.min(1, k)) * PILLAR_MAX;
}

function Pillar({
  p,
  f,
  metric,
  active,
  onHover,
  onSelect,
  palette,
}: {
  palette: Palette;
  p: SamplePoint;
  f: Frame3D;
  metric: PillarMetric;
  active: boolean;
  onHover: (id: number | null) => void;
  onSelect: (id: number) => void;
}) {
  const [x, z] = f.toXZ(p.longitude, p.latitude);
  const y0 = f.height(p.longitude, p.latitude);
  const h = pillarHeight(p, metric);
  const color = statusColor(palette, p.status);
  const column = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const ring = useRef<THREE.Mesh>(null);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (ring.current) {
      const s = 1 + ((t * 0.8 + p.id * 0.13) % 1) * 1.6;
      ring.current.scale.setScalar(s);
      (ring.current.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - ((t * 0.8 + p.id * 0.13) % 1));
    }
    if (mat.current && column.current) {
      if (active) {
        // Highlight pulse on the inspected pillar.
        mat.current.emissiveIntensity = 1.1 + Math.sin(t * 7) * 0.35;
        column.current.scale.set(1.7, 1, 1.7);
      } else {
        mat.current.emissiveIntensity = 0.5;
        column.current.scale.set(1, 1, 1);
      }
    }
  });

  return (
    <group position={[x, y0, z]}>
      {/* target rings on the imagery */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <ringGeometry args={[0.1, 0.125, 32]} />
        <meshBasicMaterial color={color} transparent opacity={0.95} depthWrite={false} />
      </mesh>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.014, 0]}>
        <ringGeometry args={[0.12, 0.135, 32]} />
        <meshBasicMaterial color={color} transparent opacity={0.6} depthWrite={false} />
      </mesh>
      <mesh ref={column} position={[0, h / 2, 0]}>
        <cylinderGeometry args={[0.045, 0.045, h, 10]} />
        <meshStandardMaterial ref={mat} color={color} emissive={color} emissiveIntensity={0.6} transparent opacity={0.88} />
      </mesh>
      <mesh position={[0, h, 0]}>
        <sphereGeometry args={[active ? 0.09 : 0.06, 12, 12]} />
        <meshBasicMaterial color={active ? palette.ink : color} />
      </mesh>
      {/* generous invisible hit volume */}
      <mesh
        position={[0, h / 2, 0]}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHover(p.id);
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          onHover(null);
          document.body.style.cursor = "";
        }}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(p.id);
        }}
      >
        <cylinderGeometry args={[0.2, 0.2, h + 0.2, 8]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {/* Always mounted (drei Html roots warn when unmounted mid-render); shown when active. */}
      <SceneLabel position={[0, h + 0.25, 0]}>
        {active && (
          <div
            className="bp-num whitespace-nowrap px-1.5 py-0.5 font-data text-[12px] font-semibold"
            style={{ background: palette.panel, border: `1px solid ${color}`, color: palette.ink }}
          >
            P{String(p.id).padStart(2, "0")} :: {metric} {(metric === "SAVI" ? p.savi : p.bsi)?.toFixed(3) ?? "--"}
          </div>
        )}
      </SceneLabel>
    </group>
  );
}

export default function WilayaSlab3D({
  data,
  mode,
  metric,
  activeId,
  onHover,
  onSelect,
  onTexState,
  spin,
}: {
  data: Satellite3D;
  mode: TextureMode;
  metric: PillarMetric;
  activeId: number | null;
  onHover: (id: number | null) => void;
  onSelect: (id: number) => void;
  onTexState: (which: TextureMode, s: TexState) => void;
  spin: boolean;
}) {
  const { palette } = useBlueprint();
  return (
    <Canvas camera={{ position: [0, 8.5, 11], fov: 42 }} dpr={[1, 2]} gl={{ alpha: true }} onPointerMissed={() => onHover(null)}>
      <GridFloor y={-THICK - 0.9} palette={palette} />
      <hemisphereLight args={["#ffffff", "#203020", 1.6]} />
      <directionalLight position={[-6, 10, 5]} intensity={1.3} />
      <pointLight position={[0, 6, 0]} intensity={8} color={palette.accent} />
      <Scene data={data} mode={mode} metric={metric} activeId={activeId} onHover={onHover} onSelect={onSelect} onTexState={onTexState} palette={palette} />
      <OrbitControls
        target={[0, 0.4, 0]}
        autoRotate={spin}
        autoRotateSpeed={0.35}
        enableDamping
        maxPolarAngle={Math.PI / 2.05}
        minDistance={3}
        maxDistance={30}
      />
    </Canvas>
  );
}

function Scene({
  data,
  mode,
  metric,
  activeId,
  onHover,
  onSelect,
  onTexState,
  palette,
}: {
  data: Satellite3D;
  mode: TextureMode;
  metric: PillarMetric;
  activeId: number | null;
  onHover: (id: number | null) => void;
  onSelect: (id: number) => void;
  onTexState: (which: TextureMode, s: TexState) => void;
  palette: Palette;
}) {
  const f = useFrame3D(data);
  const mask = useBoundaryMask(data, f);
  const trueColor = useRemoteTexture(data.texture.true_color_url, (s) => onTexState("TRUE_COLOR", s));
  const overlay = useRemoteTexture(data.texture.overlay_url, (s) => onTexState("OVERLAY", s));
  const map = mode === "TRUE_COLOR" ? trueColor : overlay;

  return (
    <group>
      <Terrain f={f} map={map} mask={mask} palette={palette} />
      <Walls data={data} f={f} palette={palette} />
      <Perimeter data={data} f={f} palette={palette} />
      {data.sample_points.map((p) => (
        <Pillar
          key={p.id}
          p={p}
          f={f}
          metric={metric}
          active={p.id === activeId}
          onHover={onHover}
          onSelect={onSelect}
          palette={palette}
        />
      ))}
    </group>
  );
}
