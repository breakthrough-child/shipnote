import type { LinkedInPost } from "@shipnote/shared";

/**
 * Scheduling maths, kept pure so it can be tested without a browser or a clock.
 * Times are stored as UTC instants; the person's IANA timezone (e.g. "Europe/London") decides what "9:00" means.
 */

/**
 * How often something calls /api/cron/publish-scheduled. Vercel's Hobby plan only allows a daily cron (vercel.json runs it
 * at 07:00 UTC), so the default is once a day. If you add a faster trigger (Vercel Pro, or the Supabase pg_cron job in
 * DEPLOY.md), set NEXT_PUBLIC_CRON_INTERVAL_MIN (e.g. 15) so the text in the app stays true.
 */
export const CRON_INTERVAL_MIN = Number(process.env.NEXT_PUBLIC_CRON_INTERVAL_MIN) > 0 ? Number(process.env.NEXT_PUBLIC_CRON_INTERVAL_MIN) : 1440;

/** "once a day" or "every 15 minutes". */
export const cadenceText = (min: number = CRON_INTERVAL_MIN): string => (min >= 1440 ? "once a day" : `every ${min} minutes`);
/** "within about 15 minutes after its time" or, for the daily default, "at the next daily run (07:00 UTC) after its time". */
export const lateText = (min: number = CRON_INTERVAL_MIN): string => (min >= 1440 ? "at the next daily run (about 07:00 UTC) after its time" : `within about ${min} minutes after its time`);
export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
/** Two posts closer together than this get a warning. */
export const MIN_GAP_MS = DAY_MS;
/** Suggested distance between posts. */
export const DEFAULT_GAP_DAYS = 3;
/** A scheduled time must be at least this far ahead when confirmed. */
export const MIN_LEAD_MS = 2 * 60_000;
export const MAX_AHEAD_MS = 366 * DAY_MS;
/** A post that missed its slot by more than this is not published late behind the person's back. */
export const MAX_LATE_MS = 48 * HOUR_MS;

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz.length > 0 && tz.length <= 64;
  } catch {
    return false;
  }
}

export interface Wall { y: number; m: number; d: number; h: number; mi: number; weekday: number }

/** The wall-clock reading of an instant in a timezone. weekday: 0 = Sunday. */
export function wallTime(at: Date, tz: string): Wall {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "short" }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { y: Number(get("year")), m: Number(get("month")), d: Number(get("day")), h: Number(get("hour")) % 24, mi: Number(get("minute")), weekday: wd };
}

/** The instant at which a timezone's wall clock reads y-m-d h:mi. Handles daylight saving (gaps resolve forward). */
export function zonedToUtc(y: number, m: number, d: number, h: number, mi: number, tz: string): Date {
  const asIfUtc = Date.UTC(y, m - 1, d, h, mi);
  let guess = asIfUtc;
  for (let i = 0; i < 3; i++) {
    const w = wallTime(new Date(guess), tz);
    const shown = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi);
    const diff = asIfUtc - shown;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Value for <input type="datetime-local"> showing `at` on the wall clock of `tz`. */
export function toLocalInput(at: Date, tz: string): string {
  const w = wallTime(at, tz);
  return `${w.y}-${pad(w.m)}-${pad(w.d)}T${pad(w.h)}:${pad(w.mi)}`;
}

/** Parse a datetime-local value as wall-clock time in `tz`. Returns null if it is not a valid date and time. */
export function fromLocalInput(value: string, tz: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const at = zonedToUtc(y, mo, d, h, mi, tz);
  // reject 31 February and the like: the wall clock must read back the same day
  const back = wallTime(at, tz);
  return back.y === y && back.m === mo && back.d === d ? at : null;
}

/** Other posts of the project that have a time: scheduled ones and ones already published. */
export function othersOf(all: Array<Pick<LinkedInPost, "id" | "style" | "status" | "scheduled_at" | "published_at">>, exceptId: string): Other[] {
  const out: Other[] = [];
  for (const p of all) {
    if (p.id === exceptId) continue;
    if (p.status === "scheduled" && p.scheduled_at) out.push({ style: p.style, at: new Date(p.scheduled_at), kind: "scheduled" });
    else if (p.status === "published" && p.published_at) out.push({ style: p.style, at: new Date(p.published_at), kind: "published" });
  }
  return out;
}

export interface Other { style: string; at: Date; kind: "scheduled" | "published" }

/**
 * The earliest sensible slot: 09:00 on a weekday in the person's timezone, at least `gapDays` away from every other
 * scheduled or published post, and not sooner than an hour from now. Gives a natural spread (about 3 to 5 days apart).
 */
export function suggestSlot(o: { now: Date; tz: string; others: Date[]; gapDays?: number; hour?: number }): Date {
  const gap = (o.gapDays ?? DEFAULT_GAP_DAYS) * DAY_MS;
  const hour = o.hour ?? 9;
  const earliest = o.now.getTime() + HOUR_MS;
  const start = wallTime(new Date(earliest), o.tz);
  let day = Date.UTC(start.y, start.m - 1, start.d);
  for (let i = 0; i < 400; i++, day += DAY_MS) {
    const dd = new Date(day);
    const dow = dd.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const at = zonedToUtc(dd.getUTCFullYear(), dd.getUTCMonth() + 1, dd.getUTCDate(), hour, 0, o.tz);
    if (at.getTime() < earliest) continue;
    // a little slack so a daylight-saving shift (23 or 25 hour day) does not push the slot a whole day later
    if (o.others.every((x) => Math.abs(at.getTime() - x.getTime()) >= gap - 2 * HOUR_MS)) return at;
  }
  return new Date(earliest + gap);
}

export interface Conflict { style: string; kind: "scheduled" | "published"; hours: number }

/** Posts (scheduled or published) that sit less than 24 hours from the candidate time. */
export function closeConflicts(candidate: Date, others: Other[]): Conflict[] {
  return others
    .filter((x) => Math.abs(candidate.getTime() - x.at.getTime()) < MIN_GAP_MS)
    .map((x) => ({ style: x.style, kind: x.kind, hours: Math.round((Math.abs(candidate.getTime() - x.at.getTime()) / HOUR_MS) * 10) / 10 }));
}

/** Why a chosen time cannot be used, or null when it is fine. */
export function scheduleProblem(at: Date | null, now: Date): string | null {
  if (!at) return "Choose a valid date and time.";
  if (at.getTime() < now.getTime() + MIN_LEAD_MS) return "Choose a time in the future.";
  if (at.getTime() > now.getTime() + MAX_AHEAD_MS) return "Choose a time within the next year.";
  return null;
}

export function formatWhen(at: Date, tz: string, withYear = false): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
}

/** "3 days later", "5 hours later". */
export function gapLabel(ms: number): string {
  const h = Math.round(ms / HOUR_MS);
  if (h < 48) return `${h} hour${h === 1 ? "" : "s"} later`;
  const d = Math.round(ms / DAY_MS);
  return `${d} days later`;
}

/** "in 3 days", "in 5 hours", "5 minutes ago". */
export function relativeTo(at: Date, now: Date): string {
  const ms = at.getTime() - now.getTime();
  const abs = Math.abs(ms);
  const unit = abs < HOUR_MS ? [Math.max(1, Math.round(abs / 60_000)), "minute"] as const : abs < 48 * HOUR_MS ? [Math.round(abs / HOUR_MS), "hour"] as const : [Math.round(abs / DAY_MS), "day"] as const;
  const text = `${unit[0]} ${unit[1]}${unit[0] === 1 ? "" : "s"}`;
  return ms >= 0 ? `in ${text}` : `${text} ago`;
}
