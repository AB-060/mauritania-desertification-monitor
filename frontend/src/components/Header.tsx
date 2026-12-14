"use client";

import { useEffect, useState } from "react";
import { MAURITANIA_ASCII } from "@/lib/ascii";
import type { Health } from "@/lib/types";

function utcNow() {
  return new Date().toISOString().replace("T", " ").slice(0, 19) + "Z";
}

export default function Header({
  health,
  requests,
  tiles,
  busy,
}: {
  health: Health | null | "offline";
  requests: number;
  tiles: number;
  busy: boolean;
}) {
  const [clock, setClock] = useState(utcNow);
  const [uptime, setUptime] = useState(0);

  useEffect(() => {
    const t0 = performance.now();
    const iv = setInterval(() => {
      setClock(utcNow());
      setUptime(Math.floor((performance.now() - t0) / 1000));
    }, 1000);
    return () => clearInterval(iv);
  }, []);

  const link =
    health === null
      ? { label: "SYNC", cls: "glow-amber blink" }
      : health === "offline"
        ? { label: "OFFLINE", cls: "glow-crimson glitch-hard" }
        : health.gee_connected
          ? { label: "ACTIVE", cls: "glow" }
          : { label: "DEGRADED", cls: "glow-crimson glitch-hard" };

  const hh = String(Math.floor(uptime / 3600)).padStart(2, "0");
  const mm = String(Math.floor((uptime % 3600) / 60)).padStart(2, "0");
  const ss = String(uptime % 60).padStart(2, "0");

  return (
    <header className="panel flex items-stretch gap-4 px-3 py-1">
      <pre className="hidden text-[6.5px] leading-[1.05] text-phosphor-dim xl:block" aria-hidden>
        {MAURITANIA_ASCII}
      </pre>
      <div className="flex min-w-0 flex-1 flex-col justify-center">
        <h1 className="glitch font-display text-2xl tracking-[0.35em]">SAHEL-SAT // MRT-OSINT</h1>
        <div className="text-[11px] tracking-[0.15em] text-phosphor-dim">
          [SAHEL-SAT // MRT-OSINT v2.6] :: MAURITANIA VEGETATION & DESERTIFICATION SURVEILLANCE :: SENTINEL-2 MSI L2A
        </div>
      </div>
      <div className="grid shrink-0 grid-cols-2 content-center gap-x-5 gap-y-0.5 text-[11px] tracking-wider">
        <span>
          [UTC: <span className="glow">{clock}</span>]
        </span>
        <span>
          [GEE_LINK: <span className={link.cls}>{link.label}</span>]
        </span>
        <span>
          [UPTIME: {hh}:{mm}:{ss}]
        </span>
        <span>
          [PROJECT: <span className="text-amber">{health && health !== "offline" ? health.project_id : "--"}</span>]
        </span>
        <span>
          [REQ: {String(requests).padStart(4, "0")} {"//"} TILES: {String(tiles).padStart(5, "0")}]
        </span>
        <span>
          [STATUS: {busy ? <span className="glow-amber blink">COMPUTING</span> : <span className="glow">ONLINE</span>}]
        </span>
      </div>
    </header>
  );
}
