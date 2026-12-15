/**
 * Flag of Mauritania (2017): green field, gold crescent and star, red bands
 * top and bottom. Geometry matches the ASCII flag in BootSequence (300 x 200).
 */
function starPoints(cx: number, cy: number, R: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 ? r : R;
    pts.push(`${(cx + rad * Math.cos(a)).toFixed(2)},${(cy + rad * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(" ");
}

export default function MauritaniaFlag({ className, wave = false }: { className?: string; wave?: boolean }) {
  return (
    <svg viewBox="0 0 300 200" preserveAspectRatio="none" className={className} aria-label="Flag of Mauritania">
      <defs>
        <mask id="mrt-crescent">
          <rect width="300" height="200" fill="black" />
          <circle cx="150" cy="108" r="44" fill="white" />
          <circle cx="150" cy="92" r="42" fill="black" />
        </mask>
        {wave && (
          <filter id="mrt-wave" x="-5%" y="-10%" width="110%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="0.012 0.03" numOctaves="1" seed="4">
              <animate attributeName="baseFrequency" dur="3s" values="0.012 0.03;0.016 0.026;0.012 0.03" repeatCount="indefinite" />
            </feTurbulence>
            <feDisplacementMap in="SourceGraphic" scale="9" />
          </filter>
        )}
        <linearGradient id="mrt-shade" x1="0" x2="1">
          <stop offset="0" stopColor="#000" stopOpacity="0" />
          <stop offset="0.35" stopColor="#000" stopOpacity="0.18" />
          <stop offset="0.6" stopColor="#fff" stopOpacity="0.08" />
          <stop offset="1" stopColor="#000" stopOpacity="0.22" />
        </linearGradient>
      </defs>
      <g filter={wave ? "url(#mrt-wave)" : undefined}>
        <rect width="300" height="200" fill="#00A95C" />
        <rect width="300" height="40" fill="#D01C1F" />
        <rect y="160" width="300" height="40" fill="#D01C1F" />
        <rect width="300" height="200" fill="#FFD700" mask="url(#mrt-crescent)" />
        <polygon points={starPoints(150, 86, 17, 7)} fill="#FFD700" />
        {wave && <rect width="300" height="200" fill="url(#mrt-shade)" />}
      </g>
    </svg>
  );
}
