"use client";

import dynamic from "next/dynamic";
import { use } from "react";

// WebGL scene + live data: client-only, never prerendered.
const WilayaDeepDive = dynamic(() => import("./WilayaDeepDive"), {
  ssr: false,
  loading: () => <div className="flex h-screen items-center justify-center bg-[#0A192F] font-[family-name:var(--font-inter)] text-[14px] font-semibold tracking-wide text-[#F8FAFC]">Loading Wilaya…</div>,
});

export default function WilayaShell({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return <WilayaDeepDive slug={slug} />;
}
