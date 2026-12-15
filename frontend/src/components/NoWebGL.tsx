/** Shown instead of a 3D canvas when the browser cannot create a WebGL context. */
export default function NoWebGL({ compact = false }: { compact?: boolean }) {
  if (compact) return <div className="p-3 text-[13px] text-bp-warn">WebGL unavailable — 3D matrix offline.</div>;
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <div className="bp-panel mt-40 max-w-md p-5 text-center">
        <div className="bp-title" style={{ color: "var(--bp-warn)" }}>
          WebGL unavailable
        </div>
        <div className="mt-2 text-[14px]">This browser cannot create a WebGL context. Enable hardware acceleration to see the 3D views.</div>
        <div className="mt-1 text-bp-dim">Telemetry and Wilaya data remain available in the panels.</div>
      </div>
    </div>
  );
}
