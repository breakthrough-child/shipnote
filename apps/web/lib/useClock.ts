"use client";
import { useEffect, useState } from "react";

/** The person's timezone and the current time, available after mount (null on the server, so nothing renders a mismatched time). */
export function useClock(): { tz: string; now: Date } | null {
  const [clock, setClock] = useState<{ tz: string; now: Date } | null>(null);
  useEffect(() => {
    let tz = "UTC";
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { /* keep UTC */ }
    const tick = () => setClock({ tz, now: new Date() });
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);
  return clock;
}
