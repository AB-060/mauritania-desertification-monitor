import Glyphs from "./Glyphs";

/**
 * Block-art silhouette of Mauritania (generated from the Wilaya GeoJSON) with
 * a blinking capital marker. Every glyph sits in a fixed 1ch × 1em cell so the
 * half-block pixels tile into a solid, unbroken shape.
 */
export default function AsciiMap({
  art,
  nkc,
  fontSize,
  label = true,
  marker = 1,
  className,
}: {
  art: string;
  nkc: { col: number; row: number };
  fontSize: number;
  label?: boolean;
  /** Size of the capital marker, in cells. */
  marker?: number;
  className?: string;
}) {
  const rows = art.replace(/^\n/, "").split("\n");
  return (
    <div
      className={`relative select-none ${className ?? ""}`}
      style={{ fontSize, lineHeight: 1, textShadow: "0 0 3px rgba(0,255,65,.55)" }}
      aria-label="Mauritania silhouette"
    >
      {rows.map((r, i) => (
        <div key={i} className="h-[1em] whitespace-pre">
          <Glyphs text={r || " "} />
        </div>
      ))}
      <span
        className="glow-crimson blink absolute"
        style={{
          left: `${nkc.col + 0.5 - marker / 2}ch`,
          top: `${nkc.row + 0.5 - marker / 2}em`,
          width: `${marker}ch`,
          height: `${marker}em`,
          background: "#FF003C",
          boxShadow: "0 0 4px 1px rgba(255,0,60,.9)",
        }}
      />
      {label && (
        <span className="absolute" style={{ right: `calc(100% - ${nkc.col - 0.4}ch)`, top: `${nkc.row - 0.3}em` }}>
          <span className="glow-amber whitespace-nowrap" style={{ fontSize: "1.6em", lineHeight: 1 }}>
            NKC►
          </span>
        </span>
      )}
    </div>
  );
}
