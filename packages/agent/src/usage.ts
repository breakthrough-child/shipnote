import fs from "node:fs";
import path from "node:path";
import { configDir, configFile } from "./env.js";

/** Running total of real (non-mock) model spend per local day, kept in ~/.config/shipnote/usage.json. */
type Days = Record<string, { costUsd: number; runs: number }>;

const file = () => configFile("usage.json");
const today = (d = new Date()): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function read(): Days {
  try { return JSON.parse(fs.readFileSync(file(), "utf8")) as Days; } catch { return {}; }
}

export function todayTotal(now = new Date()): { costUsd: number; runs: number } {
  return read()[today(now)] ?? { costUsd: 0, runs: 0 };
}

export function recordSpend(costUsd: number, now = new Date()): { costUsd: number; runs: number } {
  const days = read();
  const k = today(now);
  const cur = days[k] ?? { costUsd: 0, runs: 0 };
  days[k] = { costUsd: Number((cur.costUsd + costUsd).toFixed(6)), runs: cur.runs + 1 };
  // keep the last 30 days
  const keep = Object.keys(days).sort().slice(-30);
  const trimmed: Days = Object.fromEntries(keep.map((d) => [d, days[d]!]));
  fs.mkdirSync(configDir(), { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(configDir(), "usage.json"), JSON.stringify(trimmed, null, 2), { mode: 0o600 });
  return days[k]!;
}

export const formatToday = (t: { costUsd: number; runs: number }): string =>
  `$${t.costUsd.toFixed(t.costUsd < 0.1 ? 4 : 2)} across ${t.runs} paid run${t.runs === 1 ? "" : "s"} today`;
