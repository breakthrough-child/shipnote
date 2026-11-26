import type { SVGProps } from "react";

/** Scalloped wax edge: radius r with n gentle lobes. Deterministic so server and client render the same path. */
function waxPath(cx: number, cy: number, r: number, lobes: number, amp: number): string {
  const pts: string[] = [];
  const steps = 120;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const rr = r + amp * Math.sin(lobes * t) + amp * 0.5 * Math.sin((lobes + 5) * t + 1.3);
    pts.push(`${i === 0 ? "M" : "L"}${(cx + rr * Math.cos(t)).toFixed(2)} ${(cy + rr * Math.sin(t)).toFixed(2)}`);
  }
  return pts.join(" ") + "Z";
}

const WAX = waxPath(32, 32, 28.5, 9, 0.9);

/**
 * The Shipnote mark: a wax seal (tyrian) with a gilt ring bearing a sail-and-hull glyph.
 * `fixed` uses literal colours (for favicons / export); otherwise it follows the theme tokens.
 */
export function SealMark({ fixed = false, ...props }: SVGProps<SVGSVGElement> & { fixed?: boolean }) {
  const wax = fixed ? "#5B1A48" : "var(--seal-wax)";
  const gold = fixed ? "#D4A955" : "var(--gold)";
  const sheen = fixed ? "#7A2A63" : "color-mix(in srgb, var(--seal-wax) 70%, white)";
  return (
    <svg viewBox="0 0 64 64" role="img" aria-label="Shipnote" {...props}>
      <path d={WAX} fill={wax} />
      <path d={WAX} fill="none" stroke={sheen} strokeWidth="0.8" opacity="0.55" transform="translate(0 -0.6)" />
      <circle cx="32" cy="32" r="21.5" fill="none" stroke={gold} strokeWidth="1.6" />
      <circle cx="32" cy="32" r="18.6" fill="none" stroke={gold} strokeWidth="0.5" opacity="0.7" />
      {/* sails */}
      <path d="M31 16 L31 38.5 L19.5 38.5 Z" fill={gold} />
      <path d="M34 20 L34 38.5 L44.5 38.5 Z" fill={gold} opacity="0.9" />
      {/* hull and wave */}
      <path d="M17.5 41.5 H46.5 L42.5 47 H21.5 Z" fill={gold} />
      <path d="M23 50.5 q3 -2 6 0 t6 0 t6 0" fill="none" stroke={gold} strokeWidth="1.2" strokeLinecap="round" opacity="0.8" />
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-3 ${className}`}>
      <SealMark className="h-11 w-11 shrink-0 sm:h-12 sm:w-12" />
      <span className="font-display text-[1.6rem] leading-none tracking-tight text-text sm:text-[1.75rem]">Shipnote</span>
    </span>
  );
}
