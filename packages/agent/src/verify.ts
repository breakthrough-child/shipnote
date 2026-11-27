/**
 * "Live" has to mean live. A URL counts as the project's live URL only if it is a public address and answered a real
 * request. localhost, private networks, unreachable sites and error pages never count.
 */
export function isPublicHttpUrl(raw: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  const h = u.hostname.toLowerCase();
  if (!h.includes(".") || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".test") || h.endsWith(".example")) return false;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h === "[::1]") return false;
  return true;
}

export type Fetcher = (url: string, init?: { redirect?: "follow"; signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number }>;

/** The URL and its HTTP status if it is public and answered with a success status; otherwise null. */
export async function verifyLiveUrl(url: string, fetcher: Fetcher = fetch as unknown as Fetcher, timeoutMs = 10_000): Promise<{ url: string; status: number } | null> {
  if (!isPublicHttpUrl(url)) return null;
  try {
    const res = await fetcher(url, { redirect: "follow", signal: AbortSignal.timeout(timeoutMs), headers: { "user-agent": "Mozilla/5.0 (compatible; Shipnote/1.0; +https://shipnote-flax.vercel.app)" } });
    return res.ok ? { url, status: res.status } : null;
  } catch {
    return null;
  }
}
