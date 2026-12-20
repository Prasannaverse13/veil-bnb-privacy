// Signature graphics (see DESIGN.md): a luminous light stage and a contour wordmark.
// Original SVG geometry, deterministic so server and client render identically.

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** Gold/amber light streaks in the lower field, with a rising veil ribbon crossing the right half. */
export function LightStage({ className, seed = 11, ribbon = true }: { className?: string; seed?: number; ribbon?: boolean }) {
  const r = rng(seed);
  const W = 1440;
  const H = 820;
  const streaks = Array.from({ length: 22 }, (_, i) => {
    const warm = r() < 0.35;
    const w = 160 + r() * 720;
    const x = 200 + r() * (W - 200) - w / 2;
    const y = H * 0.56 + r() * H * 0.4;
    const h = 1 + r() * 4;
    return { x, y, w, h, warm, glow: 10 + r() * 26, o: 0.45 + r() * 0.5, key: i };
  });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax slice" className={className} aria-hidden role="presentation">
      <defs>
        <radialGradient id="haze" cx="72%" cy="88%" r="60%">
          <stop offset="0%" stopColor="#F0B90B" stopOpacity="0.32" />
          <stop offset="45%" stopColor="#F48252" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="fadeTopLeft" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#000" stopOpacity="1" />
          <stop offset="45%" stopColor="#000" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="fadeLeft" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0%" stopColor="#000" stopOpacity="0.92" />
          <stop offset="38%" stopColor="#000" stopOpacity="0.55" />
          <stop offset="58%" stopColor="#000" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="ribbonEdge" x1="0" x2="1">
          <stop offset="0%" stopColor="#F48252" stopOpacity="0" />
          <stop offset="40%" stopColor="#F48252" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#F0B90B" stopOpacity="1" />
        </linearGradient>
        <filter id="b1" x="-50%" y="-500%" width="200%" height="1100%"><feGaussianBlur stdDeviation="14" /></filter>
        <filter id="b2" x="-50%" y="-500%" width="200%" height="1100%"><feGaussianBlur stdDeviation="30" /></filter>
        <filter id="soft"><feGaussianBlur stdDeviation="2" /></filter>
      </defs>
      <rect width={W} height={H} fill="#000" />
      <rect width={W} height={H} fill="url(#haze)" />
      {streaks.map((s) => (
        <g key={s.key} opacity={s.o}>
          <ellipse cx={s.x + s.w / 2} cy={s.y} rx={s.w / 2} ry={s.h * 6} fill={s.warm ? "#F48252" : "#F0B90B"} filter={s.glow > 22 ? "url(#b2)" : "url(#b1)"} opacity="0.55" />
          <ellipse cx={s.x + s.w / 2} cy={s.y} rx={s.w / 2.4} ry={s.h / 2} fill="#FFF3C4" />
        </g>
      ))}
      {ribbon && (
        <g>
          {/* rising ribbon: dark core with thin warm highlight edges */}
          <path d="M560 760 C 760 690, 820 560, 1000 520 S 1260 430, 1480 250" stroke="#0b0a0d" strokeWidth="64" fill="none" strokeLinecap="round" />
          <path d="M560 728 C 760 658, 820 528, 1000 488 S 1260 398, 1480 218" stroke="url(#ribbonEdge)" strokeWidth="1.6" fill="none" />
          <path d="M560 792 C 760 722, 820 592, 1000 552 S 1260 462, 1480 282" stroke="url(#ribbonEdge)" strokeWidth="1" fill="none" opacity="0.6" />
          <path d="M560 728 C 760 658, 820 528, 1000 488 S 1260 398, 1480 218" stroke="#F0B90B" strokeWidth="6" fill="none" opacity="0.35" filter="url(#soft)" />
        </g>
      )}
      <rect width={W} height={H} fill="url(#fadeTopLeft)" />
      <rect width={W} height={H} fill="url(#fadeLeft)" />
    </svg>
  );
}

/** Huge outlined wordmark built from repeated hairline contours, clipped at the bottom. */
export function ContourWord({ word = "VEIL", className }: { word?: string; className?: string }) {
  const copies = Array.from({ length: 12 }, (_, i) => i);
  return (
    <svg viewBox="0 0 1440 300" preserveAspectRatio="xMidYMin slice" className={className} aria-hidden role="presentation">
      {copies.map((i) => (
        <text
          key={i}
          x={720 + i * 7}
          y={330 - i * 7}
          textAnchor="middle"
          fontSize="420"
          fontWeight="600"
          letterSpacing="40"
          fontFamily="var(--font-inter), sans-serif"
          fill="none"
          stroke={i === 3 ? "#F0B90B" : i === 8 ? "#F48252" : "#ffffff"}
          strokeOpacity={i === 3 || i === 8 ? 0.22 : 0.08}
          strokeWidth="1"
        >
          {word}
        </text>
      ))}
    </svg>
  );
}
