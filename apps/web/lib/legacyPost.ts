import type { LinkedInStyle } from "@shipnote/shared";
import { matchPostedVariant, postedAtFromUrn, urnFromUrl, type MatchResult } from "./matchPost";

/**
 * Projects posted before variants existed stored only a link. To find out WHICH variant that link is, read the text of
 * the post from its public page (the same page anyone can open) and compare it with each variant's text.
 */
const ENTITIES: Record<string, string> = { "&quot;": '"', "&amp;": "&", "&#39;": "'", "&#x27;": "'", "&lt;": "<", "&gt;": ">", "&nbsp;": " " };

/** The post text from a public LinkedIn post page (its og:description / description meta tag), or null. */
export function parsePostText(html: string): string | null {
  const m = /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i.exec(html) ?? /<meta[^>]+content=["']([^"']*)["'][^>]+property=["']og:description["']/i.exec(html) ?? /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(html);
  if (!m?.[1]) return null;
  const text = m[1].replace(/&(?:quot|amp|#39|#x27|lt|gt|nbsp);/g, (e) => ENTITIES[e] ?? e).trim();
  return text || null;
}

export type FetchText = (url: string) => Promise<string | null>;

/** Best effort and short: LinkedIn may refuse a server (then the person is simply asked which version it was). */
export const fetchPostText: FetchText = async (url) => {
  try {
    const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (compatible; Shipnote/1.0)", "accept-language": "en" }, redirect: "follow", signal: AbortSignal.timeout(4000) });
    if (!r.ok) return null;
    return parsePostText(await r.text());
  } catch {
    return null;
  }
};

export interface ResolvedPost { style: LinkedInStyle; postUrl: string; postUrn: string | null; publishedAt: string | null; match: MatchResult }
export type Resolution = { resolved: ResolvedPost } | { resolved: null; reason: MatchResult["verdict"] | "no_link" | "unreadable"; match?: MatchResult };

/** Which variant is the post behind `postUrl`? Never guesses: weak or ambiguous evidence resolves to nothing. */
export async function resolveLegacyPost(postUrl: string | null | undefined, variants: Array<{ style: LinkedInStyle; text: string }>, fetchText: FetchText = fetchPostText): Promise<Resolution> {
  if (!postUrl) return { resolved: null, reason: "no_link" };
  const text = await fetchText(postUrl);
  if (!text) return { resolved: null, reason: "unreadable" };
  const match = matchPostedVariant(text, variants);
  if (!match.style) return { resolved: null, reason: match.verdict, match };
  const urn = urnFromUrl(postUrl);
  return { resolved: { style: match.style, postUrl, postUrn: urn, publishedAt: postedAtFromUrn(urn)?.toISOString() ?? null, match } };
}
