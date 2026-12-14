"use client";

import dynamic from "next/dynamic";

// The console relies on browser-only APIs (Leaflet, live UTC clock), so it is
// rendered only on the client and never prerendered.
const Console = dynamic(() => import("./Console"), {
  ssr: false,
  loading: () => <div className="glow blink p-4 font-mono text-sm">&gt; BOOTING SAHEL-SAT…</div>,
});

export default function ClientShell() {
  return <Console />;
}
