"use client";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import type { SceneCard } from "./SealScene";

// The three.js bundle is only fetched when the 3D scene will actually be used.
const SealScene = dynamic(() => import("./SealScene"), { ssr: false });

const CARDS: SceneCard[] = [
  { url: "/screens/shipnote-briefing.png", position: [-2.3, 1.55, -0.5], rotation: [0.05, 0.3, 0.06], scale: [1.7, 1.06] },
  { url: "/screens/shipnote-linkedin.png", position: [2.35, 1.0, -0.4], rotation: [-0.03, -0.3, -0.06], scale: [1.7, 1.06] },
  { url: "/screens/shipnote-projects.png", position: [-2.0, -1.65, 0.2], rotation: [0.04, 0.2, -0.04], scale: [1.7, 1.06] },
  { url: "/screens/shipnote-settings.png", position: [2.05, -1.55, 0.35], rotation: [0.03, -0.2, 0.05], scale: [1.7, 1.06] },
];

type Mode = "pending" | "3d" | "static";

function canUseWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/**
 * 3D hero. Falls back to a static render of the same seal on phones, with prefers-reduced-motion,
 * or without WebGL; pauses rendering when scrolled off-screen or the tab is hidden.
 */
export default function SealHero() {
  const [mode, setMode] = useState<Mode>("pending");
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(true);
  const [tabShown, setTabShown] = useState(true);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const small = window.matchMedia("(max-width: 767px)").matches;
    // Automated browsers (screenshots, crawlers, tests) get the static seal: software WebGL is slow and flaky there.
    const forced = new URLSearchParams(window.location.search).get("webgl") === "1"; // used by scripts/screenshots.mjs
    const automated = navigator.webdriver === true && !forced;
    if (reduce || small || automated || !canUseWebGL()) return setMode("static");
    // let the page paint first, then pull in the 3D chunk
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    const start = () => setMode("3d");
    if (w.requestIdleCallback) w.requestIdleCallback(start, { timeout: 1200 });
    else setTimeout(start, 300);
  }, []);

  // Stop rendering entirely while the tab is in the background.
  useEffect(() => {
    const on = () => setTabShown(!document.hidden);
    on();
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={box} className="relative mx-auto aspect-square w-full max-w-[640px] md:aspect-[5/4] md:max-w-[780px]" aria-hidden={mode === "3d"} role="img" aria-label="A gilded tyrian wax seal bearing the Shipnote mark, surrounded by screenshots of projects.">
      {/* Static render doubles as the poster while the 3D scene loads, and as the permanent view on phones. */}
      <img src="/seal-static.png" alt="" width={900} height={900} className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-700 ${mode === "3d" && ready ? "opacity-0" : "opacity-100"}`} fetchPriority="high" />
      {mode === "static" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center gap-3 px-2">
          <img src="/screens/shipnote-briefing.png" alt="" width={320} height={200} className="w-[44%] -rotate-3 rounded-lg border border-line shadow-[var(--shadow)]" loading="lazy" />
          <img src="/screens/shipnote-linkedin.png" alt="" width={320} height={200} className="w-[44%] rotate-3 rounded-lg border border-line shadow-[var(--shadow)]" loading="lazy" />
        </div>
      )}
      {mode === "3d" && (
        <div className={`absolute inset-0 transition-opacity duration-700 ${ready ? "opacity-100" : "opacity-0"}`}>
          <SealScene cards={CARDS} active={visible && tabShown} onReady={() => setReady(true)} />
        </div>
      )}
    </div>
  );
}
