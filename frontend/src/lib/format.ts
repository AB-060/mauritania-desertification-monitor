/** Signed fixed-precision formatting for index values (`+0.1190`, `--` when missing). */
export function fmt(v: number | null | undefined, digits = 4): string {
  if (v == null || Number.isNaN(v)) return "--";
  return (v >= 0 ? "+" : "") + v.toFixed(digits);
}

/** BSI mean above this marks severe sand encroachment (see backend alert calibration). */
export const BSI_CRITICAL = 0.24;
