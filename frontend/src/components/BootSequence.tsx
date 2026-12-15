"use client";

import { useEffect, useRef } from "react";
import MauritaniaFlag from "./MauritaniaFlag";

/*
 * Cinematic ASCII boot: a nomad in a wide-brimmed hat walks across an ASCII
 * desert carrying a flagpole, plants it mid-screen, and the camera zooms onto
 * the flag as it unfurls into the Mauritanian flag + title.
 *
 * The scene lives in "world cells" (one monospace character each). A camera
 * {x, y, zoom} maps world cells to screen pixels, so the zoom re-renders crisp
 * glyphs at a larger font size instead of scaling a bitmap.
 */

// ---- Timeline (ms) --------------------------------------------------------
const T = {
  walkEnd: 5200,
  liftEnd: 5750,
  plantEnd: 6050,
  stepEnd: 6850,
  zoomStart: 6850,
  zoomEnd: 9500,
  unfurlStart: 7200,
  unfurlEnd: 9000,
  svgIn: 9100,
  titleIn: 9300,
  fadeOut: 11900,
  done: 12400,
};

const LOGS: [number, string][] = [
  [0, "> SAHEL-SAT BIOS v3.0 // MRT-OSINT TACTICAL NODE"],
  [450, "> GEE_UPLINK: COPERNICUS/S2_SR_HARMONIZED"],
  [1100, "> ee.ServiceAccountCredentials // HEADLESS HANDSHAKE"],
  [1800, "> LOADING MAURITANIA_WILAYAS.GEOJSON :: 13 ZONES"],
  [2500, "> MASK QA60+SCL // CLOUDY_PIXEL_PERCENTAGE < 15"],
  [3200, "> CALIBRATING SAVI (L = 0.5) ..."],
  [3900, "> SAMPLING USGS/SRTMGL1_003 RELIEF ..."],
  [4600, "> ARMING BSI SAND-ENCROACHMENT SENTINELS"],
  [5300, "> FIELD OPERATIVE AT WAYPOINT // NOUAKCHOTT"],
  [6100, "> GROUND MARKER DEPLOYED ............ [OK]"],
  [6900, "> OPTICAL LOCK // CAMERA ZOOM ENGAGED"],
  [9300, "> SYSTEM READY_"],
];

// ---- Sprite: nomad with wide-brimmed hat (13 cells wide) ------------------
const BODY = [
  "    .---.    ",
  "  _/#####\\_  ",
  " '=========' ",
  "    (@z@)    ",
  "    _\\S/_    ",
  "   /SSSSS\\   ",
  "  / SSSSS \\  ",
  "  + SSSSS +  ",
  "    SSSSS    ",
  "    #####    ",
];
const LEGS = [
  ["   /     \\   ", "  z       z  "],
  ["    /   \\    ", "   z     z   "],
  ["     | |     ", "     z z     "],
  ["    /   \\    ", "   z     z   "],
];
const IDLE_LEGS = ["     | |     ", "    z   z    "];
const SPRITE_H = BODY.length + 2;
const POLE_DX = 11; // pole column relative to sprite left edge (right hand)
const POLE_LEN = SPRITE_H + 5;

// ---- Flag (ASCII grid; same geometry as the SVG in MauritaniaFlag) --------
const FW = 31;
const FH = 10;
function flagCell(u: number, v: number): [string, string] {
  const X = u * 300;
  const Y = v * 200;
  if (Y < 40 || Y > 160) return ["#", "#D01C1F"];
  const inOuter = (X - 150) ** 2 + (Y - 108) ** 2 < 44 ** 2;
  const inInner = (X - 150) ** 2 + (Y - 92) ** 2 < 42 ** 2;
  const inStar = (X - 150) ** 2 + (Y - 86) ** 2 < 15 ** 2;
  if ((inOuter && !inInner) || inStar) return ["@", "#FFD700"];
  return ["+", "#00A95C"];
}

// ---- Helpers ---------------------------------------------------------------
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const prog = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
function hash(x: number, y: number) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  ch: string;
}

const NKC = { lat: 18.0735, lon: -15.9582 };

export default function BootSequence({ onDone }: { onDone: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const logRef = useRef<HTMLPreElement>(null);
  const coordRef = useRef<HTMLSpanElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const zoomRef = useRef<HTMLSpanElement>(null);
  const fpsRef = useRef<HTMLSpanElement>(null);
  const flagRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef(onDone);

  useEffect(() => {
    doneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const root = rootRef.current!;
    const ctx = canvas.getContext("2d")!;
    let raf = 0;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      doneRef.current();
    };

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const family = getComputedStyle(document.body).fontFamily || "monospace";
    const FONT = 13;
    let W = 0;
    let H = 0;
    let cw = 8;
    let ch = 16;
    let cols = 0;
    let rows = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth;
      H = window.innerHeight;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = `${FONT}px ${family}`;
      cw = ctx.measureText("M").width;
      ch = FONT * 1.22;
      cols = Math.ceil(W / cw);
      rows = Math.ceil(H / ch);
    };
    resize();
    window.addEventListener("resize", resize);

    // World layout depends on the screen grid (zoom 1 = one world cell per screen cell).
    const plantX = () => Math.round(cols * 0.5);
    const groundBase = () => rows * 0.7;
    const groundNear = (c: number) => {
      const flat = 0.25 + 0.75 * clamp01(Math.abs(c - plantX()) / 34);
      return groundBase() + flat * (Math.sin(c * 0.045) * 3.2 + Math.sin(c * 0.13 + 1.3) * 1.2);
    };
    const groundMid = (c: number) => rows * 0.56 + Math.sin(c * 0.028 + 2) * 4 + Math.sin(c * 0.09) * 1.3;
    const groundFar = (c: number) => rows * 0.47 + Math.sin(c * 0.017 + 0.6) * 5 + Math.sin(c * 0.06 + 3) * 1.5;

    const SAND = ["#FFE08A", "#FFB000", "#C88A00", "#8A5E00", "#4D3500"];
    const cellAt = (c: number, r: number, t: number): [string, string | null] => {
      const gN = groundNear(c);
      if (r >= Math.floor(gN)) {
        const d = r - gN;
        const n = hash(c, r);
        if (d < 1) {
          const ripple = Math.sin(c * 0.9 - t * 0.004) > 0.2;
          return [ripple ? "~" : "-", SAND[0]];
        }
        const lit = groundNear(c + 1) > groundNear(c - 1); // slope facing the light
        if (d < 3) return [n < 0.5 ? "#" : "=", SAND[lit ? 0 : 1]];
        if (d < 6) return [n < 0.5 ? "=" : "+", SAND[lit ? 1 : 2]];
        if (d < 10) return [n < 0.55 ? ";" : "+", SAND[3]];
        return [n < 0.6 ? ":" : n < 0.85 ? "." : ";", SAND[4]];
      }
      if (r >= Math.floor(groundMid(c))) {
        const d = r - groundMid(c);
        const n = hash(c + 999, r);
        if (d < 1) return ["~", "#00C030"];
        return [d < 4 ? (n < 0.5 ? "+" : ";") : n < 0.5 ? ";" : ":", d < 4 ? "#00802A" : "#0B4A1C"];
      }
      if (r >= Math.floor(groundFar(c))) {
        const d = r - groundFar(c);
        const n = hash(c - 999, r);
        if (d < 1) return [":", "#0E6B28"];
        return [n < 0.4 ? ":" : n < 0.7 ? "." : " ", "#0A3A1A"];
      }
      // Sky: setting sun behind the dunes + sparse twinkling stars.
      const sx = (c - cols * 0.72) * (cw / ch);
      const sy = r - rows * 0.44;
      const sd = Math.sqrt(sx * sx + sy * sy);
      const sun = rows * 0.13;
      if (sd < sun) return [sd < sun * 0.75 ? (r % 2 ? "=" : "-") : "@", sd < sun * 0.75 ? "#5A3C00" : "#8A5E00"];
      const s = hash(c * 7, r * 13);
      if (s > 0.985) return [s > 0.996 && Math.sin(t * 0.005 + c) > 0 ? "*" : ".", "#1F7A3A"];
      return [" ", null];
    };

    // Sand-burst and wind particles (world cells).
    const particles: Particle[] = [];
    let burst = false;
    const wind: Particle[] = Array.from({ length: 50 }, () => ({
      x: Math.random() * 400,
      y: Math.random(),
      vx: 0.02 + Math.random() * 0.03,
      vy: 0,
      life: 1,
      ch: Math.random() > 0.5 ? "-" : "·",
    }));

    let logShown = -1;
    const t0 = performance.now() - (reduced ? T.titleIn : 0);
    let last = performance.now();
    let fps = 60;

    const frame = (now: number) => {
      const t = now - t0;
      const dt = Math.min(50, now - last);
      last = now;
      fps = lerp(fps, 1000 / Math.max(1, dt), 0.08);
      if (t >= T.done) {
        finish();
        return;
      }

      // ---- Actor state ----
      const px = plantX();
      const startX = -16;
      const targetSprite = px - POLE_DX;
      const walkK = prog(t, 0, T.walkEnd);
      let spriteX = Math.round(lerp(startX, targetSprite, walkK));
      const walking = t < T.walkEnd;
      const stepK = prog(t, T.plantEnd, T.stepEnd);
      if (t >= T.plantEnd) spriteX = targetSprite - Math.round(5 * stepK);
      const feet = Math.floor(groundNear(spriteX + 6));
      const spriteTop = feet - SPRITE_H;
      const legs = walking ? LEGS[Math.floor((spriteX - startX) / 2) % LEGS.length] : stepK > 0 && stepK < 1 ? LEGS[1] : IDLE_LEGS;

      // Pole: carried beside the body, lifted, then driven into the sand.
      const groundAtPole = Math.floor(groundNear(px));
      const carried = t < T.walkEnd;
      let poleX = carried ? spriteX + POLE_DX : px;
      let poleBottom = carried ? feet - 1 : groundAtPole + 2;
      if (!carried && t < T.plantEnd) {
        const lift = prog(t, T.walkEnd, T.liftEnd);
        const drive = prog(t, T.liftEnd, T.plantEnd);
        poleX = px;
        poleBottom = feet - 1 - Math.round(2 * ease(lift)) + Math.round(5 * drive * drive);
      }
      const poleTop = poleBottom - POLE_LEN;
      if (t >= T.plantEnd && !burst) {
        burst = true;
        for (let i = 0; i < 34; i++) {
          particles.push({
            x: px + (Math.random() - 0.5) * 2,
            y: groundAtPole - 0.5,
            vx: (Math.random() - 0.5) * 0.9,
            vy: -0.35 - Math.random() * 0.6,
            life: 1,
            ch: ".'`*,"[i % 5],
          });
        }
      }

      // ---- Camera ----
      const flagX = px + 1;
      const flagTop = groundAtPole + 2 - POLE_LEN; // final (planted) pole top
      const fcx = flagX + FW / 2;
      const fcy = flagTop + FH / 2;
      const zEnd = Math.max(1.2, Math.min((0.42 * W) / (FW * cw), (0.36 * H) / (FH * ch)));
      const zk = ease(prog(t, T.zoomStart, T.zoomEnd));
      const zoom = lerp(1, zEnd, zk);
      const camX = lerp(cols / 2, fcx, zk);
      const camY = lerp(rows / 2, fcy + (0.1 * H) / (ch * zEnd), zk);
      const cw2 = cw * zoom;
      const ch2 = ch * zoom;
      const shake = t > T.plantEnd && t < T.plantEnd + 180 ? 3 : 0;
      const ox = W / 2 - camX * cw2 + (shake ? (Math.random() - 0.5) * shake * 2 : 0);
      const oy = H / 2 - camY * ch2 + (shake ? (Math.random() - 0.5) * shake * 2 : 0);
      const sxOf = (wx: number) => ox + wx * cw2;
      const syOf = (wy: number) => oy + wy * ch2;

      // ---- Terrain pass (row runs of equal colour) ----
      ctx.fillStyle = "#050505";
      ctx.fillRect(0, 0, W, H);
      ctx.font = `${FONT * zoom}px ${family}`;
      ctx.textBaseline = "top";
      const c0 = Math.floor(-ox / cw2) - 1;
      const c1 = Math.ceil((W - ox) / cw2) + 1;
      const r0 = Math.floor(-oy / ch2) - 1;
      const r1 = Math.ceil((H - oy) / ch2) + 1;
      for (let r = r0; r <= r1; r++) {
        let runColor: string | null = null;
        let run = "";
        let runStart = c0;
        const flush = () => {
          if (runColor && run.trim()) {
            ctx.fillStyle = runColor;
            ctx.fillText(run, sxOf(runStart), syOf(r));
          }
        };
        for (let c = c0; c <= c1; c++) {
          const [g, color] = cellAt(c, r, t);
          if (color !== runColor) {
            flush();
            runColor = color;
            run = "";
            runStart = c;
          }
          run += g;
        }
        flush();
      }

      const put = (wx: number, wy: number, g: string, color: string, clear = true) => {
        if (g === " ") return;
        const x = sxOf(wx);
        const y = syOf(wy);
        if (x < -cw2 || x > W || y < -ch2 || y > H) return;
        if (clear) {
          ctx.fillStyle = "#050505";
          ctx.fillRect(x, y, cw2 + 0.5, ch2 + 0.5);
        }
        ctx.fillStyle = color;
        ctx.fillText(g, x, y);
      };

      // Wind-blown sand streaks.
      for (const p of wind) {
        p.x += p.vx * dt;
        if (p.x > cols + 20) p.x = -10;
        const wy = Math.floor(rows * 0.45 + p.y * rows * 0.4);
        put(Math.floor(p.x), wy, p.ch, "#7A5A1A", false);
      }

      // ---- Pole + flag ----
      const poleVisibleBottom = Math.min(poleBottom, t >= T.liftEnd ? groundAtPole - 1 : poleBottom);
      for (let y = poleTop; y <= poleVisibleBottom; y++) put(poleX, y, y === poleTop ? "o" : "|", "#D8FFD8");
      if (t >= T.plantEnd) {
        put(px - 1, groundAtPole - 1, "/", SAND[1]);
        put(px + 1, groundAtPole - 1, "\\", SAND[1]);
      }
      const unfurl = ease(prog(t, T.unfurlStart, T.unfurlEnd));
      if (unfurl <= 0) {
        // Furled flag wrapped at the top of the pole.
        ["\\", ">", "/", ">"].forEach((g, i) => put(poleX + 1, poleTop + 1 + i, g, i % 2 ? "#00A95C" : "#D01C1F"));
      } else {
        const visCols = Math.max(1, Math.round(FW * unfurl));
        for (let i = 0; i < visCols; i++) {
          const u = (i + 0.5) / FW;
          const wave = Math.sin(i * 0.38 - t * 0.006) * 0.45 * (i / FW) * 2;
          // While unfurling, columns past the leading edge are still bunched.
          for (let j = 0; j < FH; j++) {
            const [g, color] = flagCell(u, (j + 0.5) / FH);
            put(flagX + i, flagTop + 1 + j + wave, g, color);
          }
        }
      }

      // ---- Walker ----
      if (spriteX > -16 && spriteX < cols + 16) {
        const lines = [...BODY, ...legs];
        lines.forEach((line, j) => {
          for (let i = 0; i < line.length; i++) {
            const g = line[i];
            if (g === " ") continue;
            const color = j < 3 ? "#FFB000" : j === 3 ? "#FFD27A" : j < SPRITE_H - 2 ? "#00FF41" : "#00C030";
            put(spriteX + i, spriteTop + j, g, color);
          }
        });
      }

      // ---- Sand burst ----
      for (const p of particles) {
        if (p.life <= 0) continue;
        p.x += p.vx * dt * 0.05;
        p.y += p.vy * dt * 0.05;
        p.vy += 0.0016 * dt;
        p.life -= dt / 900;
        put(Math.round(p.x), Math.round(p.y), p.ch, SAND[p.life > 0.5 ? 0 : 1], false);
      }

      // ---- Targeting brackets on the flag during the zoom ----
      if (t > T.zoomStart && t < T.svgIn + 400) {
        const bx0 = sxOf(flagX - 1.5);
        const by0 = syOf(flagTop - 0.5);
        const bx1 = sxOf(flagX + FW + 1.5);
        const by1 = syOf(flagTop + FH + 2.5);
        const L = 18;
        ctx.strokeStyle = "rgba(0,255,65,0.85)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(bx0, by0 + L);
        ctx.lineTo(bx0, by0);
        ctx.lineTo(bx0 + L, by0);
        ctx.moveTo(bx1 - L, by0);
        ctx.lineTo(bx1, by0);
        ctx.lineTo(bx1, by0 + L);
        ctx.moveTo(bx1, by1 - L);
        ctx.lineTo(bx1, by1);
        ctx.lineTo(bx1 - L, by1);
        ctx.moveTo(bx0 + L, by1);
        ctx.lineTo(bx0, by1);
        ctx.lineTo(bx0, by1 - L);
        ctx.stroke();
      }

      // ---- DOM HUD (direct writes, no React re-render per frame) ----
      const phase =
        t >= T.fadeOut ? "out" : t >= T.titleIn ? "title" : t >= T.zoomStart ? "zoom" : t >= T.walkEnd ? "plant" : "walk";
      if (root.dataset.phase !== phase) root.dataset.phase = phase;

      const n = LOGS.filter(([at]) => at <= t).length;
      if (n !== logShown && logRef.current) {
        logShown = n;
        logRef.current.textContent = LOGS.slice(0, n)
          .map(([, l]) => l)
          .join("\n");
      }
      if (coordRef.current) {
        const k = ease(walkK);
        const lat = lerp(18.4012, NKC.lat, k);
        const lon = lerp(-16.8811, NKC.lon, k);
        coordRef.current.textContent = `${lat.toFixed(4)}° N, ${Math.abs(lon).toFixed(4)}° W // NOUAKCHOTT`;
      }
      if (clockRef.current) clockRef.current.textContent = `T+${(t / 1000).toFixed(2).padStart(5, "0")}s`;
      if (zoomRef.current) zoomRef.current.textContent = `ZOOM x${zoom.toFixed(2)}`;
      if (fpsRef.current) fpsRef.current.textContent = `${Math.round(fps)} FPS`;

      // Crisp SVG flag locked onto the ASCII flag's final screen rectangle.
      if (flagRef.current && t >= T.svgIn - 50) {
        const fx0 = sxOf(flagX);
        const fy0 = syOf(flagTop + 1);
        const el = flagRef.current;
        el.style.left = `${fx0}px`;
        el.style.top = `${fy0}px`;
        el.style.width = `${FW * cw2}px`;
        el.style.height = `${FH * ch2}px`;
        if (titleRef.current) titleRef.current.style.top = `${fy0 + FH * ch2 + 28}px`;
      }

      raf = requestAnimationFrame(frame);
    };

    let started = false;
    document.fonts.ready.then(() => {
      if (finished) return;
      started = true;
      resize();
      raf = requestAnimationFrame(frame);
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter") finish();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      finished = true;
      if (started) cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <div ref={rootRef} data-phase="walk" className="boot-root fixed inset-0 z-[8000] overflow-hidden bg-void">
      <canvas ref={canvasRef} className="boot-canvas absolute inset-0" aria-hidden />

      {/* Corner telemetry stream */}
      <pre
        ref={logRef}
        className="boot-hud pointer-events-none absolute left-4 top-4 max-w-[46ch] whitespace-pre-wrap text-[11px] leading-[1.45] text-phosphor-dim"
      />

      {/* HUD counters */}
      <div className="boot-hud pointer-events-none absolute right-4 top-4 text-right font-display text-[12px] leading-[1.5] tracking-[0.18em]">
        <div className="glow">[STATUS: UPLINK]</div>
        <div className="text-phosphor-dim">
          <span ref={clockRef}>T+00.00s</span> · <span ref={fpsRef}>-- FPS</span>
        </div>
        <span className="glow-amber block" ref={zoomRef}>
          ZOOM x1.00
        </span>
        <div className="text-phosphor-dim">S2 MSI // 10 M GSD</div>
      </div>
      <div className="boot-hud pointer-events-none absolute bottom-4 left-4 font-display text-[13px] tracking-[0.16em]">
        <div className="text-[10px] text-phosphor-dim">[GEOLOCK // WGS84]</div>
        <span ref={coordRef} className="glow">
          18.4012° N, 16.8811° W // NOUAKCHOTT
        </span>
      </div>

      {/* Unfurled flag (crisp SVG over the ASCII flag) + title */}
      <div ref={flagRef} className="boot-flag pointer-events-none absolute">
        <MauritaniaFlag className="h-full w-full" wave />
      </div>
      <div
        ref={titleRef}
        className="boot-title pointer-events-none absolute left-0 right-0 text-center"
        style={{ top: "70%" }}
      >
        <h1 className="glitch font-display text-[clamp(26px,4.4vw,60px)] tracking-[0.28em]">SAHEL-SAT // MRT-OSINT</h1>
        <div className="mt-2 text-[11px] tracking-[0.35em] text-phosphor-dim">
          MAURITANIA VEGETATION &amp; DESERTIFICATION MONITOR · SENTINEL-2 SR · GOOGLE EARTH ENGINE
        </div>
      </div>

      <button
        className="term-btn glitch-hover absolute bottom-4 right-4 z-10 bg-black/70"
        onClick={() => doneRef.current()}
      >
        [ SKIP_INTRO // ESC ]
      </button>
    </div>
  );
}
