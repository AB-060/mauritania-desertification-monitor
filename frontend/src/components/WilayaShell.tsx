"use client";

import dynamic from "next/dynamic";
import { use } from "react";

// WebGL scene + live data: client-only, never prerendered.
const WilayaDeepDive = dynamic(() => import("./WilayaDeepDive"), {
  ssr: false,
  loading: () => <div className="glow blink p-4 font-mono text-sm">&gt; ACQUIRING WILAYA TARGET…</div>,
});

export default function WilayaShell({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return <WilayaDeepDive slug={slug} />;
}
