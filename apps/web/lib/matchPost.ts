import type { LinkedInStyle } from "@shipnote/shared";

/**
 * Which of a project's variants is the text that was actually posted? Compared by CONTENT, never by position and never by
 * the old `selected` field (that only recorded which tab was highlighted when the draft was last saved, not what was sent).
 *
 * The posted text is not identical to the stored one even when it is the same post: LinkedIn rewrites links to lnkd.in
 * short links and the person may add hashtags. So links and hashtags are ignored, and the comparison is a Dice
 * coefficient over word 3-grams, which tolerates additions at either end and small edits but not a different post.
 */
export const MATCH_MIN = 0.6;
/** The best match must beat the runner-up by this much, or the answer is "ambiguous" and nothing is chosen. */
export const MATCH_MARGIN = 0.25;

export type MatchVerdict = "match" | "ambiguous" | "no_match" | "no_text";
export interface MatchResult {
  style: LinkedInStyle | null;
  verdict: MatchVerdict;
  best: number;
  second: number;
  scores: Partial<Record<LinkedInStyle, number>>;
}

const URL_RE = /(?:https?:\/\/|www\.)\S+|\b(?:lnkd\.in|bit\.ly|t\.co)\/\S+/gi;
const HASHTAG_RE = /#[\p{L}\p{N}_]+/gu;

/** Lower-case words only: no links, no hashtags, no punctuation. */
export function words(text: string): string[] {
  return text.replace(URL_RE, " ").replace(HASHTAG_RE, " ").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);
}

function shingles(w: string[], n: number): Map<string, number> {
  const m = new Map<string, number>();
  if (w.length < n) { if (w.length) m.set(w.join(" "), 1); return m; }
  for (let i = 0; i + n <= w.length; i++) { const k = w.slice(i, i + n).join(" "); m.set(k, (m.get(k) ?? 0) + 1); }
  return m;
}

/** 0 (nothing in common) to 1 (same words in the same order, ignoring links and hashtags). */
export function similarity(a: string, b: string): number {
  const wa = words(a), wb = words(b);
  if (!wa.length || !wb.length) return 0;
  const n = Math.min(3, Math.min(wa.length, wb.length));
  const sa = shingles(wa, n), sb = shingles(wb, n);
  let inter = 0, ta = 0, tb = 0;
  for (const c of sa.values()) ta += c;
  for (const c of sb.values()) tb += c;
  for (const [k, c] of sa) inter += Math.min(c, sb.get(k) ?? 0);
  return (2 * inter) / (ta + tb);
}

/** Pick the variant whose text is the posted one. Ambiguous or weak evidence selects nothing. */
export function matchPostedVariant(posted: string | null | undefined, variants: Array<{ style: LinkedInStyle; text: string }>): MatchResult {
  if (!posted || !words(posted).length) return { style: null, verdict: "no_text", best: 0, second: 0, scores: {} };
  const scores: Partial<Record<LinkedInStyle, number>> = {};
  for (const v of variants) scores[v.style] = similarity(posted, v.text);
  const ranked = (Object.entries(scores) as Array<[LinkedInStyle, number]>).sort((a, b) => b[1] - a[1]);
  const best = ranked[0]?.[1] ?? 0;
  const second = ranked[1]?.[1] ?? 0;
  if (best < MATCH_MIN) return { style: null, verdict: "no_match", best, second, scores };
  if (best - second < MATCH_MARGIN) return { style: null, verdict: "ambiguous", best, second, scores };
  return { style: ranked[0]![0], verdict: "match", best, second, scores };
}

// ---------------------------------------------------------------------------------------------------------------
// LinkedIn post links

const URN_RE = /urn:li:(share|ugcPost|activity):(\d{10,25})/;

/** The post URN inside a LinkedIn post link (feed/update/urn:li:...), or null. */
export function urnFromUrl(url: string | null | undefined): string | null {
  const m = url ? URN_RE.exec(decodeURIComponent(url)) : null;
  return m ? `urn:li:${m[1]}:${m[2]}` : null;
}

/** LinkedIn post IDs start with their creation time: the id shifted right by 22 bits is milliseconds since 1970. */
export function postedAtFromUrn(urn: string | null | undefined): Date | null {
  const m = urn ? URN_RE.exec(urn) : null;
  if (!m) return null;
  const ms = Number(BigInt(m[2]!) >> 22n);
  const d = new Date(ms);
  // sanity: after LinkedIn's feed API existed and not in the future
  return ms > Date.UTC(2015, 0, 1) && ms < Date.now() + 86_400_000 ? d : null;
}

/** A link the person pasted: must be a LinkedIn post link we can read an id from. Returns the cleaned link, or throws a plain message. */
export function parsePostLink(input: string): { url: string; urn: string } {
  const trimmed = input.trim();
  let u: URL;
  try { u = new URL(trimmed); } catch { throw new Error("That doesn't look like a link. Paste the LinkedIn post link, or leave it empty."); }
  const host = u.hostname.replace(/^www\./, "");
  if (u.protocol !== "https:" || !(host === "linkedin.com" || host.endsWith(".linkedin.com"))) throw new Error("That isn't a linkedin.com link. Paste the link of your LinkedIn post, or leave it empty.");
  const urn = urnFromUrl(trimmed);
  if (!urn) throw new Error("That link doesn't point to a LinkedIn post. Open your post on LinkedIn, copy its link (it contains urn:li:…), or leave this empty.");
  return { url: `https://www.linkedin.com/feed/update/${urn}/`, urn };
}
