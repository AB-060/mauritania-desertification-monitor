/**
 * Renders text whose block/box-drawing glyphs (█ ░ ▁ │ └ ─ …) are locked to a
 * 1ch cell. Web-font subsets omit these glyphs, so the browser falls back to a
 * font with different advance widths, which would skew ASCII bars and charts.
 */
export default function Glyphs({ text, className }: { text: string; className?: string }) {
  const parts: React.ReactNode[] = [];
  let run = "";
  [...text].forEach((ch, i) => {
    if (ch.charCodeAt(0) >= 0x2500 && ch.charCodeAt(0) <= 0x259f) {
      if (run) parts.push(run);
      run = "";
      parts.push(
        <span key={i} className="glyph">
          {ch}
        </span>,
      );
    } else {
      run += ch;
    }
  });
  if (run) parts.push(run);
  return <span className={`whitespace-pre ${className ?? ""}`}>{parts}</span>;
}
