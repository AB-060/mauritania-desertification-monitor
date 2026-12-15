import { INDICES, type IndexName, type PointStatus } from "./types";

/** URL slug for a Wilaya: "Hodh ech Chargui" -> "hodh-ech-chargui" (backend matches it by alphanumerics). */
export const wilayaSlug = (displayName: string) =>
  displayName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export const WILAYA_SLUGS = [
  "adrar",
  "assaba",
  "brakna",
  "dakhlet-nouadhibou",
  "gorgol",
  "guidimaka",
  "hodh-ech-chargui",
  "hodh-el-gharbi",
  "inchiri",
  "nouakchott",
  "tagant",
  "tiris-zemmour",
  "trarza",
];

/** Decimal degrees -> 18°04'24.6" N */
export function dms(value: number, axis: "lat" | "lon"): string {
  const hemi = axis === "lat" ? (value >= 0 ? "N" : "S") : value >= 0 ? "E" : "W";
  const a = Math.abs(value);
  const d = Math.floor(a);
  const mFloat = (a - d) * 60;
  const m = Math.floor(mFloat);
  const s = (mFloat - m) * 60;
  return `${d}°${String(m).padStart(2, "0")}'${s.toFixed(1).padStart(4, "0")}" ${hemi}`;
}

export const STATUS_COLOR: Record<PointStatus, string> = {
  CRITICAL_DESERT: "#FF003C",
  SPARSE_ARID: "#FFB000",
  MODERATE_VEG: "#00FF41",
  DENSE_VEG: "#00FFC8",
  UNKNOWN: "#5f7f66",
};

// ---- Shared analysis window, carried in the URL between routes ----
export const S2_EPOCH = "2017-03-28";
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export interface AnalysisWindow {
  index: IndexName;
  start: string;
  end: string;
}

export function windowFromParams(params: URLSearchParams | null): AnalysisWindow {
  const today = isoDay(new Date());
  const idx = params?.get("index")?.toUpperCase() as IndexName | undefined;
  const start = params?.get("start");
  const end = params?.get("end");
  const valid = (d: string | null | undefined) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= S2_EPOCH && d <= today;
  return {
    index: idx && INDICES.includes(idx) ? idx : "SAVI",
    start: valid(start) ? start! : isoDay(new Date(Date.now() - 90 * 864e5)),
    end: valid(end) ? end! : today,
  };
}

export const windowQuery = (w: AnalysisWindow) => `?index=${w.index}&start=${w.start}&end=${w.end}`;
