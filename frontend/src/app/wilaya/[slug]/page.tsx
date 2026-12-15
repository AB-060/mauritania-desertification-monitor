import type { Metadata } from "next";
import { Suspense } from "react";
import WilayaShell from "@/components/WilayaShell";
import { WILAYA_SLUGS } from "@/lib/wilaya";

export function generateStaticParams() {
  return WILAYA_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata(props: PageProps<"/wilaya/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  return { title: `${slug.replace(/-/g, " ").toUpperCase()} // SAHEL-SAT` };
}

export default function WilayaPage(props: PageProps<"/wilaya/[slug]">) {
  return (
    <Suspense fallback={<div className="flex h-screen items-center justify-center bg-[#0A192F] font-[family-name:var(--font-inter)] text-[14px] font-semibold tracking-wide text-[#F8FAFC]">Loading Wilaya…</div>}>
      <WilayaShell params={props.params} />
    </Suspense>
  );
}
