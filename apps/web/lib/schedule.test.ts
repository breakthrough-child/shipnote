import { describe, expect, it } from "vitest";
import { DAY_MS, HOUR_MS, closeConflicts, formatWhen, fromLocalInput, gapLabel, isValidTimeZone, relativeTo, scheduleProblem, suggestSlot, toLocalInput, wallTime, zonedToUtc } from "./schedule";

const iso = (d: Date) => d.toISOString();

describe("timezones", () => {
  it("knows valid and invalid zones", () => {
    expect(isValidTimeZone("Europe/London")).toBe(true);
    expect(isValidTimeZone("Not/AZone")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
  });
  it("converts wall-clock time to a UTC instant, including daylight saving", () => {
    expect(iso(zonedToUtc(2026, 3, 28, 9, 0, "Europe/London"))).toBe("2026-03-28T09:00:00.000Z"); // GMT
    expect(iso(zonedToUtc(2026, 3, 30, 9, 0, "Europe/London"))).toBe("2026-03-30T08:00:00.000Z"); // BST
    expect(iso(zonedToUtc(2026, 11, 2, 9, 0, "America/New_York"))).toBe("2026-11-02T14:00:00.000Z"); // EST
    expect(iso(zonedToUtc(2026, 7, 1, 9, 0, "America/New_York"))).toBe("2026-07-01T13:00:00.000Z"); // EDT
    expect(iso(zonedToUtc(2026, 11, 25, 9, 0, "Asia/Kolkata"))).toBe("2026-11-25T03:30:00.000Z");
  });
  it("reads the wall clock back", () => {
    const w = wallTime(new Date("2026-11-25T03:30:00Z"), "Asia/Kolkata");
    expect(w).toMatchObject({ y: 2026, m: 11, d: 25, h: 9, mi: 0, weekday: 3 });
  });
  it("round-trips datetime-local values and rejects impossible ones", () => {
    const at = fromLocalInput("2026-12-03T09:00", "Europe/London")!;
    expect(iso(at)).toBe("2026-12-03T09:00:00.000Z");
    expect(toLocalInput(at, "Europe/London")).toBe("2026-12-03T09:00");
    expect(toLocalInput(at, "America/New_York")).toBe("2026-12-03T04:00");
    expect(fromLocalInput("2026-02-31T09:00", "Europe/London")).toBeNull();
    expect(fromLocalInput("tomorrow", "Europe/London")).toBeNull();
    expect(fromLocalInput("2026-13-01T09:00", "UTC")).toBeNull();
  });
});

describe("suggested spread", () => {
  const tz = "Europe/London";
  const now = new Date("2026-11-24T15:00:00Z"); // a Tuesday afternoon

  it("starts at 09:00 on the next weekday slot at least an hour away", () => {
    expect(iso(suggestSlot({ now, tz, others: [] }))).toBe("2026-11-25T09:00:00.000Z");
    // early morning: today's 09:00 is still more than an hour away
    expect(iso(suggestSlot({ now: new Date("2026-11-24T06:00:00Z"), tz, others: [] }))).toBe("2026-11-24T09:00:00.000Z");
    // 08:30 is under an hour before 09:00, so it moves to tomorrow
    expect(iso(suggestSlot({ now: new Date("2026-11-24T08:30:00Z"), tz, others: [] }))).toBe("2026-11-25T09:00:00.000Z");
  });
  it("never lands on a weekend", () => {
    for (let i = 0; i < 14; i++) {
      const at = suggestSlot({ now: new Date(now.getTime() + i * DAY_MS), tz, others: [] });
      expect([0, 6]).not.toContain(wallTime(at, tz).weekday);
    }
  });
  it("spreads three posts about 3 to 5 days apart, each at 09:00 local", () => {
    const story = suggestSlot({ now, tz, others: [] });
    const technical = suggestSlot({ now, tz, others: [story] });
    const short = suggestSlot({ now, tz, others: [story, technical] });
    for (const [a, b] of [[story, technical], [technical, short]] as const) {
      const days = (b.getTime() - a.getTime()) / DAY_MS;
      expect(days).toBeGreaterThanOrEqual(2.9);
      expect(days).toBeLessThanOrEqual(5.1);
    }
    for (const d of [story, technical, short]) expect(wallTime(d, tz)).toMatchObject({ h: 9, mi: 0 });
    expect(iso(story)).toBe("2026-11-25T09:00:00.000Z");
    expect(iso(technical)).toBe("2026-11-30T09:00:00.000Z"); // Wed + 3 days is a Saturday, so Monday
  });
  it("keeps the person's own timezone (09:00 in Kolkata is 03:30 UTC)", () => {
    expect(iso(suggestSlot({ now, tz: "Asia/Kolkata", others: [] }))).toBe("2026-11-25T03:30:00.000Z");
  });
  it("fills a gap between existing posts when there is room", () => {
    const early = new Date("2026-11-25T09:00:00Z");
    expect(iso(suggestSlot({ now, tz, others: [early, new Date("2026-12-14T09:00:00Z")] }))).toBe("2026-11-30T09:00:00.000Z");
  });
  it("goes after a later post when there is no room before it", () => {
    const others = [new Date("2026-11-25T09:00:00Z"), new Date("2026-12-02T09:00:00Z")];
    expect(iso(suggestSlot({ now, tz, others }))).toBe("2026-12-07T09:00:00.000Z");
  });
  it("counts an already published post when spreading", () => {
    const justPublished = new Date("2026-11-24T14:30:00Z");
    const next = suggestSlot({ now, tz, others: [justPublished] });
    expect((next.getTime() - justPublished.getTime()) / DAY_MS).toBeGreaterThanOrEqual(2.9);
  });
});

describe("24 hour warning", () => {
  const at = new Date("2026-12-01T09:00:00Z");
  const other = (hoursAway: number, kind: "scheduled" | "published" = "scheduled") => ({ style: "story", kind, at: new Date(at.getTime() + hoursAway * HOUR_MS) });
  it("warns when two posts are less than 24 hours apart, before or after", () => {
    expect(closeConflicts(at, [other(23)])).toEqual([{ style: "story", kind: "scheduled", hours: 23 }]);
    expect(closeConflicts(at, [other(-5)])).toHaveLength(1);
    expect(closeConflicts(at, [other(2, "published")])[0]).toMatchObject({ kind: "published" });
  });
  it("does not warn at 24 hours or more", () => {
    expect(closeConflicts(at, [other(24)])).toEqual([]);
    expect(closeConflicts(at, [other(-72)])).toEqual([]);
    expect(closeConflicts(at, [])).toEqual([]);
  });
});

describe("validating a chosen time", () => {
  const now = new Date("2026-11-24T12:00:00Z");
  it("accepts a sensible future time", () => expect(scheduleProblem(new Date("2026-11-26T09:00:00Z"), now)).toBeNull());
  it("rejects missing, past, too-soon and too-far times", () => {
    expect(scheduleProblem(null, now)).toMatch(/valid date/);
    expect(scheduleProblem(new Date("2026-11-24T11:00:00Z"), now)).toMatch(/future/);
    expect(scheduleProblem(new Date(now.getTime() + 60_000), now)).toMatch(/future/);
    expect(scheduleProblem(new Date(now.getTime() + 400 * DAY_MS), now)).toMatch(/next year/);
  });
});

describe("labels", () => {
  it("describes gaps and distances", () => {
    expect(gapLabel(3 * DAY_MS)).toBe("3 days later");
    expect(gapLabel(5 * HOUR_MS)).toBe("5 hours later");
    expect(gapLabel(HOUR_MS)).toBe("1 hour later");
    const now = new Date("2026-11-24T12:00:00Z");
    expect(relativeTo(new Date(now.getTime() + 3 * DAY_MS), now)).toBe("in 3 days");
    expect(relativeTo(new Date(now.getTime() - 5 * 60_000), now)).toBe("5 minutes ago");
    expect(relativeTo(new Date(now.getTime() + 5 * HOUR_MS), now)).toBe("in 5 hours");
  });
  it("formats a time in the given zone", () => {
    expect(formatWhen(new Date("2026-11-25T03:30:00Z"), "Asia/Kolkata")).toMatch(/09:00/);
    expect(formatWhen(new Date("2026-11-25T09:00:00Z"), "Europe/London", true)).toMatch(/2026/);
  });
});

describe("cron cadence wording (must match what actually runs)", () => {
  it("says daily for the Hobby-plan default, and minutes for a faster trigger", async () => {
    const { cadenceText, lateText } = await import("./schedule");
    expect(cadenceText(1440)).toBe("once a day");
    expect(lateText(1440)).toMatch(/next daily run/);
    expect(cadenceText(15)).toBe("every 15 minutes");
    expect(lateText(15)).toBe("within about 15 minutes after its time");
  });
  it("defaults to daily, the only cadence Vercel's Hobby plan allows", async () => {
    const { CRON_INTERVAL_MIN } = await import("./schedule");
    expect(CRON_INTERVAL_MIN).toBe(1440);
  });
});
