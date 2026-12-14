"use client";

import { useEffect, useState } from "react";
import AsciiMap from "./AsciiMap";
import { MAURITANIA_ASCII, MAURITANIA_ASCII_NKC, SAT_ASCII } from "@/lib/ascii";

const LINES = [
  "> BIOS SAHEL-SAT v2.6 // MRT-OSINT TACTICAL NODE",
  "> INITIALIZING SENTINEL-2 UPLINK...",
  "> HANDSHAKE COPERNICUS/S2_SR_HARMONIZED ......... [OK]",
  "> LOADING MAURITANIA_WILAYAS.GEOJSON...",
  "> APPLYING QA60 + SCL CLOUD/CIRRUS MASK (CLOUDY_PIXEL_PERCENTAGE < 15)",
  "> CALIBRATING SAVI SAND-CORRECTION (L = 0.5)...",
  "> ARMING BSI SAND-ENCROACHMENT SENTINELS...",
  "> SYSTEM READY_",
];

const DURATION_MS = 1500;

export default function BootSequence({ onDone }: { onDone: () => void }) {
  const [shown, setShown] = useState(1);

  useEffect(() => {
    const step = DURATION_MS / LINES.length;
    const iv = setInterval(() => setShown((n) => Math.min(LINES.length, n + 1)), step);
    const done = setTimeout(onDone, DURATION_MS + 250);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter") onDone();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearInterval(iv);
      clearTimeout(done);
      window.removeEventListener("keydown", onKey);
    };
  }, [onDone]);

  return (
    <div className="fixed inset-0 z-[8000] flex items-center justify-center bg-void">
      <div className="panel w-[min(760px,94vw)] p-5">
        <div className="flex gap-6">
          <AsciiMap
            art={MAURITANIA_ASCII}
            nkc={MAURITANIA_ASCII_NKC}
            fontSize={8}
            className="hidden shrink-0 text-phosphor sm:block"
          />
          <div className="flex-1">
            <h1 className="glitch font-display text-xl tracking-[0.3em]">SAHEL-SAT // MRT-OSINT</h1>
            <pre className="mt-1 text-[10px] leading-[1.15] text-amber">{SAT_ASCII}</pre>
            <div className="mt-2 space-y-0.5 text-[12px]">
              {LINES.slice(0, shown).map((l, i) => (
                <div key={l} className={i === shown - 1 ? "glow" : "text-phosphor-dim"}>
                  {l}
                  {i === shown - 1 && <span className="blink">█</span>}
                </div>
              ))}
            </div>
            <div className="mt-3 h-1 w-full border border-phosphor-dim">
              <div
                className="h-full bg-phosphor transition-[width] duration-150"
                style={{ width: `${(shown / LINES.length) * 100}%` }}
              />
            </div>
          </div>
        </div>
        <div className="mt-3 flex justify-end">
          <button className="term-btn glitch-hover" onClick={onDone}>
            [ SKIP BOOT // ESC ]
          </button>
        </div>
      </div>
    </div>
  );
}
