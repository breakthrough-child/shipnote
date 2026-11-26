import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { PortfolioEntry } from "@shipnote/shared";
import { decrypt } from "./crypto";

export const PortfolioTargetSchema = z.object({
  mode: z.enum(["supabase", "export"]),
  config: z.object({
    url: z.string().url().optional(),
    key: z.string().optional(),
    table: z.string().regex(/^[a-zA-Z0-9_]+$/).optional(),
    /** target column -> PortfolioEntry field */
    mapping: z.record(z.string(), z.enum(["title", "slug", "summary", "problem", "solution", "stack", "highlights", "links", "images"])).default({}),
  }).default({ mapping: {} }),
});
export type PortfolioTarget = z.infer<typeof PortfolioTargetSchema>;

export function mapEntry(e: PortfolioEntry, mapping: Record<string, keyof PortfolioEntry>): Record<string, unknown> {
  const keys = Object.keys(mapping).length ? mapping : Object.fromEntries((Object.keys(e) as Array<keyof PortfolioEntry>).map((k) => [k, k]));
  return Object.fromEntries(Object.entries(keys).map(([col, field]) => [col, e[field as keyof PortfolioEntry]]));
}

export async function publishToSupabase(t: PortfolioTarget, e: PortfolioEntry): Promise<void> {
  const { url, key, table, mapping } = t.config;
  if (!url || !key || !table) throw new Error("Portfolio target needs url, key and table.");
  const row = mapEntry(e, mapping);
  const { error } = await createClient(url, decrypt(key), { auth: { persistSession: false } }).from(table).upsert(row);
  if (error) throw new Error(`Portfolio insert failed: ${error.message}`);
}
