import { supabaseAdmin, HttpError } from "./supabase/server";
import { decrypt, encrypt, last4 } from "./crypto";

/**
 * The ONE place that decides whose Anthropic key pays for a request.
 * Today only the user's own key is supported (bring your own key); the server never reads ANTHROPIC_API_KEY.
 * A paid plan with a platform key would add a provider below and return source "platform" for entitled users.
 */
export type KeySource = "user" | "platform";
export interface ResolvedKey { apiKey: string; source: KeySource }
interface KeyProvider { name: KeySource; get(userId: string): Promise<string | null> }

const userKeyProvider: KeyProvider = {
  name: "user",
  async get(userId) {
    const { data } = await supabaseAdmin().from("user_secrets").select("anthropic_key_enc").eq("user_id", userId).maybeSingle();
    return data?.anthropic_key_enc ? decrypt(data.anthropic_key_enc) : null;
  },
};

// Add `platformKeyProvider` (entitlement check + server key) here when a paid plan exists. Order = priority.
const PROVIDERS: KeyProvider[] = [userKeyProvider];

export async function resolveApiKey(userId: string): Promise<ResolvedKey> {
  for (const p of PROVIDERS) {
    const apiKey = await p.get(userId);
    if (apiKey) return { apiKey, source: p.name };
  }
  throw new HttpError(412, "Add your Anthropic API key in Settings to use AI features. Shipnote never uses a shared key.", "NO_API_KEY");
}

export async function keyStatus(userId: string): Promise<{ set: boolean; last4: string | null }> {
  const { data } = await supabaseAdmin().from("user_secrets").select("anthropic_key_last4").eq("user_id", userId).maybeSingle();
  return { set: !!data?.anthropic_key_last4, last4: data?.anthropic_key_last4 ?? null };
}

export async function saveUserKey(userId: string, apiKey: string): Promise<void> {
  const { error } = await supabaseAdmin().from("user_secrets").upsert({ user_id: userId, anthropic_key_enc: encrypt(apiKey), anthropic_key_last4: last4(apiKey), updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

export async function deleteUserKey(userId: string): Promise<void> {
  const { error } = await supabaseAdmin().from("user_secrets").delete().eq("user_id", userId);
  if (error) throw new Error(error.message);
}
