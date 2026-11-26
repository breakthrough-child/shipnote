import type { CSSProperties, ReactNode } from "react";

/**
 * A gentle rise-and-fade as a block scrolls into view, done in CSS only (see `.reveal` in globals.css).
 * Content is fully visible by default: browsers without scroll-driven animations, with reduced motion, without
 * JavaScript, or when a screenshot tool captures the whole page simply show it. `delay` staggers siblings.
 */
export default function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <div className={`reveal ${className}`} style={{ "--i": Math.round(delay / 0.06) } as CSSProperties}>
      {children}
    </div>
  );
}
