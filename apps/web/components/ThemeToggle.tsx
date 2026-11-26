"use client";
import { useEffect, useState } from "react";

type Pref = "system" | "light" | "dark";
const KEY = "shipnote-theme";
const ORDER: Pref[] = ["system", "light", "dark"];

function apply(pref: Pref) {
  const dark = pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

const Icon = ({ pref }: { pref: Pref }) =>
  pref === "light" ? (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
  ) : pref === "dark" ? (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></svg>
  ) : (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></svg>
  );

/** Cycles system -> light -> dark. The choice is remembered; "system" follows the OS live. */
export default function ThemeToggle() {
  const [pref, setPref] = useState<Pref>("system");
  useEffect(() => {
    try { setPref((localStorage.getItem(KEY) as Pref) || "system"); } catch { /* storage unavailable */ }
  }, []);
  useEffect(() => {
    if (pref !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => apply("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [pref]);
  const next = () => {
    const n = ORDER[(ORDER.indexOf(pref) + 1) % ORDER.length]!;
    setPref(n);
    try {
      if (n === "system") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, n);
    } catch { /* ignore */ }
    apply(n);
  };
  const names: Record<Pref, string> = { system: "System theme", light: "Light theme", dark: "Dark theme" };
  return (
    <button type="button" onClick={next} aria-label={`${names[pref]}. Switch theme.`} title={names[pref]} className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line text-text transition hover:border-primary hover:text-primary">
      <Icon pref={pref} />
    </button>
  );
}
