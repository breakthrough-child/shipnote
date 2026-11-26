/** Browser-side helper for the app's JSON API. Throws ApiError with the server's message and stable `code`. */
export class ApiError extends Error {
  constructor(message: string, public code?: string) { super(message); }
}

export async function api<T = Record<string, unknown>>(path: string, method: string, body?: unknown): Promise<T> {
  const r = await fetch(path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  let j: Record<string, unknown> = {};
  try { j = await r.json(); } catch { /* non-JSON error page */ }
  if (!r.ok) throw new ApiError(typeof j.error === "string" ? j.error : `Request failed (${r.status})`, typeof j.code === "string" ? j.code : undefined);
  return j as T;
}

export const problemOf = (e: unknown): { message: string; code?: string } => ({ message: e instanceof Error ? e.message : String(e), code: e instanceof ApiError ? e.code : undefined });

/** Copy text to the clipboard. Returns false if the browser refuses (no permission, insecure context). */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
