"use client";

/**
 * Full-viewport ambient wireframe floor: a large glowing grid that fades into
 * the void with fog, shared by the national prism view and the Wilaya slab.
 */
export default function GridFloor({ y = -0.02 }: { y?: number }) {
  return (
    <group position={[0, y, 0]}>
      <color attach="background" args={["#050505"]} />
      <fog attach="fog" args={["#050505", 22, 75]} />
      <gridHelper args={[240, 120, "#00FF41", "#0f5a24"]} />
      <gridHelper args={[240, 24, "#00FF41", "#00FF41"]} position={[0, 0.005, 0]} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
        <circleGeometry args={[14, 64]} />
        <meshBasicMaterial color="#00FF41" transparent opacity={0.04} depthWrite={false} />
      </mesh>
    </group>
  );
}
