import type { Analysis, Health, IndexName, LogLevel, Satellite3D, WilayasResponse } from "./types";

const PROD_API = "https://sahel-sat-api.vercel.app";

/**
 * Backend base URL. NEXT_PUBLIC_API_URL (inlined at build time) wins; without
 * it, local hosts use the dev server and any deployed host uses the
 * production API, so a missing variable never points a live site at localhost.
 */
function resolveApiBase(): string {
  const fromEnv = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  if (typeof window === "undefined") return "http://localhost:8000";
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
  return local ? "http://localhost:8000" : PROD_API;
}

export const API_BASE = resolveApiBase();

type Logger = (level: LogLevel, msg: string) => void;

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function getJSON<T>(path: string, log: Logger, signal?: AbortSignal): Promise<T> {
  const t0 = performance.now();
  log("info", `GET ${path}`);
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { signal });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    log("error", `NET_FAIL ${path} :: uplink unreachable (${API_BASE})`);
    throw new ApiError(0, "Backend unreachable");
  }
  const ms = Math.round(performance.now() - t0);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = typeof body?.detail === "string" ? body.detail : JSON.stringify(body?.detail ?? body);
    log("error", `${res.status} ${path} (${ms}ms) :: ${detail}`);
    throw new ApiError(res.status, detail);
  }
  log("ok", `${res.status} OK ${path} (${ms}ms)`);
  return body as T;
}

export const api = {
  health: (log: Logger) => getJSON<Health>("/api/health", log),
  wilayas: (log: Logger, wait: boolean) => getJSON<WilayasResponse>(`/api/wilayas?wait=${wait}`, log),
  analyze: (
    log: Logger,
    wilaya: string,
    p: { start: string; end: string; index: IndexName },
    signal?: AbortSignal,
  ) =>
    getJSON<Analysis>(
      `/api/analyze/${encodeURIComponent(wilaya)}?start_date=${p.start}&end_date=${p.end}&index=${p.index}`,
      log,
      signal,
    ),
  satellite3d: (
    log: Logger,
    wilaya: string,
    p: { start: string; end: string; overlay: IndexName },
    signal?: AbortSignal,
  ) =>
    getJSON<Satellite3D>(
      `/api/wilaya/${encodeURIComponent(wilaya)}/satellite-3d?start_date=${p.start}&end_date=${p.end}&overlay=${p.overlay}`,
      log,
      signal,
    ),
  /** Executive Word report for one Wilaya and window (binary .docx). */
  reportDocx: async (
    log: Logger,
    wilaya: string,
    p: { start: string; end: string; index: IndexName },
    signal?: AbortSignal,
  ): Promise<Blob> => {
    const path = `/api/wilaya/${encodeURIComponent(wilaya)}/report.docx?start_date=${p.start}&end_date=${p.end}&index=${p.index}`;
    log("info", `GET ${path}`);
    let res: Response;
    try {
      res = await fetch(`${API_BASE}${path}`, { signal });
    } catch (err) {
      if ((err as Error).name === "AbortError") throw err;
      throw new ApiError(0, "Backend unreachable");
    }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const detail = typeof body?.detail === "string" ? body.detail : `HTTP ${res.status}`;
      log("error", `${res.status} ${path} :: ${detail}`);
      throw new ApiError(res.status, detail);
    }
    log("ok", `${res.status} OK ${path}`);
    return res.blob();
  },
};
