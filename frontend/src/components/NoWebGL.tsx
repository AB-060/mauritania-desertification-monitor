/** Shown instead of a 3D canvas when the browser cannot create a WebGL context. */
export default function NoWebGL({ compact = false }: { compact?: boolean }) {
  if (compact) return <div className="p-3 text-[11px] glow-amber">&gt; WEBGL UNAVAILABLE :: 3D MATRIX OFFLINE</div>;
  return (
    <div className="absolute inset-0">
      <div className="grid-fallback absolute inset-0" />
      <div className="absolute left-1/2 top-[58%] -translate-x-1/2 -translate-y-1/2 text-center text-[12px]">
        <div className="glitch-hard glow-amber font-display text-lg tracking-[0.3em]">[WEBGL UNAVAILABLE]</div>
        <div className="mt-1 text-phosphor-dim">THIS BROWSER CANNOT CREATE A WEBGL CONTEXT — ENABLE HARDWARE ACCELERATION</div>
        <div className="text-phosphor-dim">TELEMETRY AND WILAYA DATA REMAIN AVAILABLE IN THE HUD</div>
      </div>
    </div>
  );
}
