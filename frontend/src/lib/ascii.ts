import type { AlertLevel } from "./types";

/** `[████░░░░░░] 42.1%` style bar. */
export function asciiBar(pct: number | null | undefined, width = 10): string {
  if (pct == null || Number.isNaN(pct)) return `[${"·".repeat(width)}]  --.-%`;
  const p = Math.max(0, Math.min(100, pct));
  const filled = Math.round((p / 100) * width);
  return `[${"█".repeat(filled)}${"░".repeat(width - filled)}] ${p.toFixed(1).padStart(5)}%`;
}

const SPARK = "▁▂▃▄▅▆▇█";

/** Unicode sparkline, normalised to the series' own range. */
export function sparkline(values: (number | null)[]): string {
  const nums = values.filter((v): v is number => v != null);
  if (!nums.length) return "";
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  const span = hi - lo || 1;
  return values
    .map((v) => (v == null ? " " : SPARK[Math.round(((v - lo) / span) * (SPARK.length - 1))]))
    .join("");
}

/** Vertical ASCII histogram: rows of `█`/` ` columns, top row first. */
export function asciiColumns(values: (number | null)[], height = 7, colWidth = 2): string[] {
  const nums = values.filter((v): v is number => v != null);
  if (!nums.length) return [];
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  const span = hi - lo || 1;
  const levels = values.map((v) => (v == null ? -1 : 1 + Math.round(((v - lo) / span) * (height - 1))));
  const rows: string[] = [];
  for (let r = height; r >= 1; r--) {
    rows.push(
      levels
        .map((l) =>
          l < 0
            ? " ".repeat(colWidth)
            : l >= r
              ? "█".repeat(colWidth - 1) + " "
              : (r === 1 ? "_" : " ").repeat(colWidth - 1) + " ",
        )
        .join(""),
    );
  }
  return rows;
}

export function fmt(v: number | null | undefined, digits = 4): string {
  if (v == null || Number.isNaN(v)) return "--";
  return (v >= 0 ? "+" : "") + v.toFixed(digits);
}

export const ALERT_COLOR: Record<AlertLevel, string> = {
  LOW: "#00FF41",
  MODERATE: "#C8FF00",
  HIGH: "#FFB000",
  CRITICAL: "#FF003C",
  PENDING: "#2E6B3A",
  UNKNOWN: "#2E6B3A",
};

export const ALERT_CLASS: Record<AlertLevel, string> = {
  LOW: "glow",
  MODERATE: "glow",
  HIGH: "glow-amber",
  CRITICAL: "glow-crimson glitch",
  PENDING: "opacity-50",
  UNKNOWN: "opacity-50",
};

/** BSI mean above this marks severe sand encroachment (see backend alert calibration). */
export const BSI_CRITICAL = 0.24;

// Silhouettes rasterised from data/boundaries/mauritania_wilayas.geojson
// (half-block pixels, aspect-corrected for monospace cells).
export const MAURITANIA_ASCII = `
                           █▄
                           ███▄▄
                ▄▄▄▄▄▄▄▄▄▄▄██████▄
                ███████████████████▄▄
                ██████████████████▀▀▀▀▄
                ██████████████████
                ██████████████████
                ██████████████████
             █████████████████████
            ▀█████████████████████
             █████████████████████▄
             ██████████████████████
▄▄▄▄▄▄▄▄▄▄▄▄▄██████████████████████
 ▀█████████████████████████████████
  ▀████████████████████████████████
  █████████████████████████████████
  ██████████████████████████████████
   █████████████████████████████████
   █████████████████████████████████
   █████████████████████████████████
   █████████████████████████████████
  ██████████████████████████████████
  ▀▀▀    ▀███████████████████████████
           ▀█████████████████████████
            ▀████▀▀█▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀
              ▀██`;
export const MAURITANIA_ASCII_NKC = { col: 3, row: 19 };

export const MAURITANIA_ASCII_SMALL = `
                   ▄▄
                  ▄███▄
           ██████████████▄
           ████████████▀▀▀▀
           ████████████
         ▄▄█████████████
         ███████████████
         ███████████████
▄▄▄▄▄▄▄▄▄███████████████
 ███████████████████████
 ▄██████████████████████▄
 ▀███████████████████████
  ███████████████████████
  ███████████████████████
  ███████████████████████
 ▀▀▀▀▀▀██████████████████▄
        ▀█████████████████
         ▀██ ▀`;
export const MAURITANIA_ASCII_SMALL_NKC = { col: 2, row: 13 };

export const SAT_ASCII = String.raw`
        .---.        ____
   ____/ S2 \______/ ___|
  |====|  ()  |====| [==]
       \_____/   ~~~ ~~~ >> 10m MSI
`;
