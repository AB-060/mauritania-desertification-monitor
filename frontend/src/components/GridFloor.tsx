"use client";

import type { Palette } from "@/lib/theme";

/**
 * Translucent drafting floor under the 3D models. The canvas is transparent,
 * so the CSS blueprint grid stays visible; fog fades the floor into the theme
 * background with distance.
 */
export default function GridFloor({ y = -0.02, palette }: { y?: number; palette: Palette }) {
  return (
    <group position={[0, y, 0]}>
      <fog attach="fog" args={[palette.bg, 24, 70]} />
      <gridHelper
        key={palette.floor}
        args={[200, 100, palette.floor, palette.floor]}
        material-transparent
        material-opacity={palette.light ? 0.16 : 0.22}
        material-depthWrite={false}
      />
    </group>
  );
}
