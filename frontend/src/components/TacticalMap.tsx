"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo, useRef } from "react";
import { GeoJSON, MapContainer, TileLayer, useMap } from "react-leaflet";
import { ALERT_COLOR } from "@/lib/ascii";
import type { Analysis, WilayaFeature, WilayasResponse } from "@/lib/types";

// CARTO Dark Matter needs a (free) key since 2026; without one, fall back to
// Esri's keyless Dark Gray Canvas so the console still has a dark basemap.
const CARTO_KEY = process.env.NEXT_PUBLIC_CARTO_API_KEY;

const MRT_BOUNDS: L.LatLngBoundsExpression = [
  [14.6, -17.2],
  [27.4, -4.7],
];

function FitSelection({ feature }: { feature: WilayaFeature | null }) {
  const map = useMap();
  useEffect(() => {
    if (feature) map.flyToBounds(L.geoJSON(feature).getBounds(), { padding: [30, 30], duration: 0.8 });
    else map.fitBounds(MRT_BOUNDS);
  }, [feature, map]);
  return null;
}

export default function TacticalMap({
  wilayas,
  selected,
  analysis,
  showOverlay,
  overlayOpacity,
  onSelect,
  onTile,
  onTileError,
}: {
  wilayas: WilayasResponse | null;
  selected: string | null;
  analysis: Analysis | null;
  showOverlay: boolean;
  overlayOpacity: number;
  onSelect: (name: string) => void;
  onTile: () => void;
  onTileError: () => void;
}) {
  const geoRef = useRef<L.GeoJSON | null>(null);
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  const selectedFeature = useMemo(
    () => wilayas?.features.find((f) => f.properties.NAME_1 === selected) ?? null,
    [wilayas, selected],
  );

  const styleFor = useMemo(
    () =>
      (f?: WilayaFeature): L.PathOptions => {
        if (!f) return {};
        const active = f.properties.NAME_1 === selected;
        const color = ALERT_COLOR[f.properties.alert_level];
        return {
          color: active ? "#00FF41" : color,
          weight: active ? 2.5 : 1,
          dashArray: active ? undefined : "3 3",
          fillColor: color,
          // Keep the selected zone transparent so the GEE raster reads through.
          fillOpacity: active ? 0 : 0.12,
        };
      },
    [selected],
  );

  useEffect(() => {
    geoRef.current?.setStyle((f) => styleFor(f as WilayaFeature));
  }, [styleFor]);

  const vis = analysis?.vis;

  return (
    <div className="relative h-full w-full">
      <MapContainer
        bounds={MRT_BOUNDS}
        className="h-full w-full"
        zoomSnap={0.25}
        preferCanvas={false}
        attributionControl
      >
        {CARTO_KEY ? (
          <TileLayer
            url={`https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}{r}.png?key=${CARTO_KEY}`}
            attribution="&copy; OpenStreetMap &copy; CARTO"
            maxZoom={19}
          />
        ) : (
          <TileLayer
            url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"
            attribution="Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap"
            className="basemap-dim"
            maxZoom={16}
          />
        )}
        {analysis && showOverlay && (
          <TileLayer
            key={analysis.tile_url}
            url={analysis.tile_url}
            opacity={overlayOpacity}
            zIndex={350}
            attribution="Sentinel-2 / Google Earth Engine"
            eventHandlers={{ tileload: onTile, tileerror: onTileError }}
          />
        )}
        {wilayas && (
          <GeoJSON
            // Remount when the national summary arrives so alert colours refresh.
            key={wilayas.summary_ready ? "ready" : "pending"}
            ref={geoRef}
            data={wilayas}
            style={(f) => styleFor(f as WilayaFeature)}
            onEachFeature={(f, layer) => {
              const p = (f as WilayaFeature).properties;
              layer.bindTooltip(
                `[WILAYA: ${p.display_name.toUpperCase()}]<br/>ALERT: ${p.alert_level}<br/>SAVI ${
                  p.mean_savi?.toFixed(3) ?? "--"
                } · BSI ${p.mean_bsi?.toFixed(3) ?? "--"}`,
                { sticky: true, className: "term-tooltip" },
              );
              layer.on("click", () => onSelectRef.current(p.NAME_1));
            }}
          />
        )}
        <FitSelection feature={selectedFeature} />
      </MapContainer>

      {/* HUD corners */}
      <div className="pointer-events-none absolute left-14 top-2 z-[500] text-[10px] leading-tight tracking-wider">
        <div className="glow">[VIEWPORT: {CARTO_KEY ? "CARTO_DARK_MATTER" : "ESRI_DARK_GRAY"}]</div>
        <div className={analysis && showOverlay ? "glow" : "text-phosphor-dim"}>
          [RASTER: {analysis ? `${analysis.index} :: ${analysis.display_name.toUpperCase()}` : "STANDBY"}]
        </div>
      </div>
      {vis && showOverlay && (
        <div className="panel pointer-events-none absolute bottom-6 right-2 z-[500] w-56 bg-black/80 p-2 text-[10px]">
          <div className="mb-1 tracking-widest">LEGEND :: {analysis?.index}</div>
          <div className="h-2.5 w-full" style={{ background: `linear-gradient(90deg, ${vis.palette.join(",")})` }} />
          <div className="mt-0.5 flex justify-between text-phosphor-dim">
            <span>{vis.min.toFixed(2)}</span>
            <span>{((vis.min + vis.max) / 2).toFixed(2)}</span>
            <span>{vis.max.toFixed(2)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
