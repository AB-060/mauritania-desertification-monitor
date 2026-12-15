import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";

export type IndexName = "SAVI" | "NDVI" | "NDWI" | "BSI";
export const INDICES: IndexName[] = ["SAVI", "NDVI", "NDWI", "BSI"];

export type AlertLevel = "LOW" | "MODERATE" | "HIGH" | "CRITICAL" | "PENDING" | "UNKNOWN";

export interface WilayaProps {
  id: number;
  NAME_1: string;
  display_name: string;
  area_km2: number;
  label_point: [number, number];
  mean_savi: number | null;
  mean_ndvi: number | null;
  mean_ndwi: number | null;
  mean_bsi: number | null;
  vegetation_pct: number | null;
  alert_level: AlertLevel;
}

export type WilayaFeature = Feature<Polygon | MultiPolygon, WilayaProps>;

export interface WilayasResponse extends FeatureCollection<Polygon | MultiPolygon, WilayaProps> {
  count: number;
  summary_ready: boolean;
  summary_window: { start_date: string | null; end_date: string | null };
}

export interface Health {
  status: "ONLINE" | "DEGRADED";
  gee_connected: boolean;
  gee_error: string | null;
  project_id: string | null;
  dataset: string;
  wilaya_count: number;
  summary_ready: boolean;
}

export interface BandStats {
  mean: number | null;
  min: number | null;
  max: number | null;
  std: number | null;
}

export type ClassName = "CRITICAL_DESERT" | "SPARSE_ARID" | "MODERATE_VEGETATION" | "DENSE_VEGETATION";

export interface TrendPoint {
  month: string;
  images: number;
  value: number | null;
  savi: number | null;
  bsi: number | null;
}

export interface Analysis {
  wilaya: string;
  display_name: string;
  index: IndexName;
  start_date: string;
  end_date: string;
  image_count: number;
  scale_m: number;
  area_km2: number;
  tile_url: string;
  vis: { min: number; max: number; palette: string[] };
  zonal: BandStats & {
    class_breakdown_pct: Record<ClassName, number | null>;
    class_basis: IndexName;
    class_thresholds: number[];
    class_higher_is_greener: boolean;
    pixel_count: number;
  };
  metrics: Record<IndexName, BandStats>;
  alert_level: AlertLevel;
  trend: TrendPoint[];
  compute_seconds: number;
  cached: boolean;
}

export type LogLevel = "info" | "ok" | "warn" | "error" | "gee";
export interface LogLine {
  id: number;
  t: string;
  level: LogLevel;
  msg: string;
}

// ---- /api/wilaya/{name}/satellite-3d ----
export type PointStatus = "CRITICAL_DESERT" | "SPARSE_ARID" | "MODERATE_VEG" | "DENSE_VEG" | "UNKNOWN";

export interface SamplePoint {
  id: number;
  latitude: number;
  longitude: number;
  savi: number | null;
  ndvi: number | null;
  ndwi: number | null;
  bsi: number | null;
  elevation: number | null;
  valid_observations: number | null;
  acquisition_date: string | null;
  status: PointStatus;
}

export interface ElevationGrid {
  rows: number;
  cols: number;
  values: (number | null)[];
  min: number | null;
  max: number | null;
  source: string;
}

export interface Satellite3D {
  wilaya: string;
  display_name: string;
  dataset: string;
  start_date: string;
  end_date: string;
  image_count: number;
  cloud_filter: string;
  area_km2: number;
  bbox: [number, number, number, number];
  bbox_km: [number, number];
  geometry: Polygon | MultiPolygon;
  texture: {
    true_color_url: string;
    overlay_url: string;
    overlay_index: IndexName;
    overlay_vis: { min: number; max: number; palette: string[] };
    dimensions: number;
  };
  elevation: ElevationGrid;
  sample_points: SamplePoint[];
  pixel_resolution_m: number;
  compute_seconds: number;
  cached: boolean;
}
