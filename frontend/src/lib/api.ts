import type { Analysis, Health, IndexName, LogLevel, Satellite3D, WilayasResponse } from "./types";

export const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "");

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
};
