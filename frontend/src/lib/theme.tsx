"use client";

import { createContext, useCallback, useContext, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import type { AlertLevel, PointStatus } from "./types";

/**
 * Blueprint Grid themes for the dashboard and Wilaya pages (the ASCII boot
 * intro keeps its own CRT palette). DOM styling reads the CSS variables set
 * on the shell; WebGL scenes read the same palette as JS values.
 */
export const THEMES = ["COBALT_BLUEPRINT", "SLATE_DAYLIGHT", "DARK_CAD"] as const;
export type ThemeId = (typeof THEMES)[number];

export interface Palette {
  light: boolean;
  bg: string;
  panel: string;
  line: string;
  ink: string;
  dim: string;
  accent: string;
  onAccent: string;
  ok: string;
  moderate: string;
  warn: string;
  alert: string;
  water: string;
  dense: string;
  gridMinor: string;
  gridMajor: string;
  tick: string;
  /** 3D floor grid line colour (hex, drawn translucent) */
  floor: string;
  /** prism / perimeter edge colour (hex) */
  edge: string;
  wallTop: string;
  wallBottom: string;
}

export const PALETTES: Record<ThemeId, Palette> = {
  COBALT_BLUEPRINT: {
    light: false,
    bg: "#0A192F",
    panel: "rgba(11, 25, 44, 0.86)",
    line: "rgba(56, 189, 248, 0.30)",
    ink: "#F8FAFC",
    dim: "#A5B8CC",
    accent: "#38BDF8",
    onAccent: "#0A192F",
    ok: "#10B981",
    moderate: "#EAB308",
    warn: "#F59E0B",
    alert: "#EF4444",
    water: "#60A5FA",
    dense: "#2DD4BF",
    gridMinor: "rgba(56, 189, 248, 0.08)",
    gridMajor: "rgba(56, 189, 248, 0.16)",
    tick: "rgba(125, 211, 252, 0.55)",
    floor: "#38BDF8",
    edge: "#BAE6FD",
    wallTop: "#3A3424",
    wallBottom: "#081426",
  },
  SLATE_DAYLIGHT: {
    light: true,
    bg: "#F1F5F9",
    panel: "rgba(255, 255, 255, 0.90)",
    line: "rgba(15, 23, 42, 0.18)",
    ink: "#0F172A",
    dim: "#475569",
    accent: "#0284C7",
    onAccent: "#FFFFFF",
    ok: "#059669",
    moderate: "#CA8A04",
    warn: "#D97706",
    alert: "#DC2626",
    water: "#1D4ED8",
    dense: "#0D9488",
    gridMinor: "rgba(15, 23, 42, 0.06)",
    gridMajor: "rgba(15, 23, 42, 0.10)",
    tick: "rgba(15, 23, 42, 0.38)",
    floor: "#334155",
    edge: "#0F172A",
    wallTop: "#8A7650",
    wallBottom: "#CBD5E1",
  },
  DARK_CAD: {
    light: false,
    bg: "#0F172A",
    panel: "rgba(30, 41, 59, 0.86)",
    line: "rgba(148, 163, 184, 0.28)",
    ink: "#E2E8F0",
    dim: "#A3B1C6",
    accent: "#2DD4BF",
    onAccent: "#0F172A",
    ok: "#34D399",
    moderate: "#FACC15",
    warn: "#FBBF24",
    alert: "#F87171",
    water: "#7DD3FC",
    dense: "#5EEAD4",
    gridMinor: "rgba(45, 212, 191, 0.06)",
    gridMajor: "rgba(45, 212, 191, 0.12)",
    tick: "rgba(94, 234, 212, 0.45)",
    floor: "#2DD4BF",
    edge: "#99F6E4",
    wallTop: "#3B3423",
    wallBottom: "#0B1220",
  },
};

export function alertColor(p: Palette, level: AlertLevel): string {
  switch (level) {
    case "LOW":
      return p.ok;
    case "MODERATE":
      return p.moderate;
    case "HIGH":
      return p.warn;
    case "CRITICAL":
      return p.alert;
    default:
      return p.dim;
  }
}

export function statusColor(p: Palette, status: PointStatus): string {
  switch (status) {
    case "CRITICAL_DESERT":
      return p.alert;
    case "SPARSE_ARID":
      return p.warn;
    case "MODERATE_VEG":
      return p.ok;
    case "DENSE_VEG":
      return p.dense;
    default:
      return p.dim;
  }
}

const KEY = "sahel-sat:theme";

interface ThemeCtx {
  theme: ThemeId;
  palette: Palette;
  setTheme: (t: ThemeId) => void;
}

const Ctx = createContext<ThemeCtx>({ theme: "COBALT_BLUEPRINT", palette: PALETTES.COBALT_BLUEPRINT, setTheme: () => {} });

export const useBlueprint = () => useContext(Ctx);

function initialTheme(): ThemeId {
  try {
    const t = localStorage.getItem(KEY) as ThemeId | null;
    if (t && (THEMES as readonly string[]).includes(t)) return t;
  } catch {
    /* storage unavailable */
  }
  return "COBALT_BLUEPRINT";
}

/** Full-viewport Blueprint Grid shell: theme context, CSS variables, CAD grid + crosshair ticks. */
export function BlueprintShell({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>(initialTheme);
  const setTheme = useCallback((t: ThemeId) => {
    try {
      localStorage.setItem(KEY, t);
    } catch {
      /* storage unavailable */
    }
    setThemeState(t);
  }, []);
  const palette = PALETTES[theme];
  const value = useMemo(() => ({ theme, palette, setTheme }), [theme, palette, setTheme]);
  const vars = {
    "--bp-bg": palette.bg,
    "--bp-panel": palette.panel,
    "--bp-line": palette.line,
    "--bp-ink": palette.ink,
    "--bp-dim": palette.dim,
    "--bp-accent": palette.accent,
    "--bp-on-accent": palette.onAccent,
    "--bp-ok": palette.ok,
    "--bp-warn": palette.warn,
    "--bp-alert": palette.alert,
    "--bp-water": palette.water,
    "--bp-grid-minor": palette.gridMinor,
    "--bp-grid-major": palette.gridMajor,
    "--bp-tick": palette.tick,
    colorScheme: palette.light ? "light" : "dark",
  } as CSSProperties;

  return (
    <Ctx.Provider value={value}>
      <div data-theme={theme} className="bp bp-grid relative h-screen w-screen overflow-hidden" style={vars}>
        {children}
      </div>
    </Ctx.Provider>
  );
}
