"use client";

import dynamic from "next/dynamic";

// The dashboard relies on browser-only APIs (WebGL, sessionStorage, live UTC
// clock), so it is rendered only on the client and never prerendered.
const Dashboard = dynamic(() => import("./Dashboard"), {
  ssr: false,
  loading: () => <div className="glow blink p-4 font-mono text-sm">&gt; BOOTING SAHEL-SAT…</div>,
});

export default function ClientShell() {
  return <Dashboard />;
}
