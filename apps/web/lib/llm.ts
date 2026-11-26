import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { costUsd, emptyUsage, type Usage } from "@shipnote/shared";
import { MODEL } from "./env";
import { friendlyAnthropicError } from "./errors";

export interface AskOptions {
  /** The caller's own Anthropic key (see keyProvider). There is deliberately no env fallback. */
  apiKey: string;
  /** Large stable context (e.g. the project report). A cache breakpoint is placed after it. */
  context?: string;
  pdfBase64?: string;
  /** Hard cap on output tokens. Keep this small: sections are short. */
  maxTokens?: number;
}

export interface Asked<T> { value: T; costUsd: number }

/** Run an Anthropic call and turn failures (bad key, no credit, rate limit...) into messages that say what to do. */
async function explain<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    throw friendlyAnthropicError(e);
  }
}

export const clientFor = (apiKey: string) => new Anthropic({ apiKey, maxRetries: 1, timeout: 90_000 });

function toUsage(u: Anthropic.Usage): Usage {
  return { input: u.input_tokens, output: u.output_tokens, cacheCreation: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0 };
}

function userContent(prompt: string, o: AskOptions): Anthropic.ContentBlockParam[] {
  return [
    ...(o.pdfBase64 ? [{ type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: o.pdfBase64 } }] : []),
    ...(o.context ? [{ type: "text" as const, text: o.context, cache_control: { type: "ephemeral" as const } }] : []),
    { type: "text" as const, text: prompt },
  ];
}

/** Ask Claude for JSON validated against a zod schema (one repair retry). Returns the value and what it cost on the user's key. */
export async function askJson<T extends z.ZodType>(schema: T, system: string, prompt: string, o: AskOptions): Promise<Asked<z.infer<T>>> {
  const client = clientFor(o.apiKey);
  const { $schema, ...jsonSchema } = z.toJSONSchema(schema) as Record<string, unknown>;
  void $schema;
  let feedback = "";
  let last: unknown;
  let total = emptyUsage();
  for (let i = 0; i < 2; i++) {
    const msg = await explain(() => client.messages.create({
      model: MODEL,
      max_tokens: o.maxTokens ?? 3000,
      system: [{ type: "text", text: system }],
      output_config: { effort: "medium", format: { type: "json_schema", schema: jsonSchema } },
      messages: [{ role: "user", content: userContent(`${prompt}${feedback}`, o) }],
    }));
    const u = toUsage(msg.usage);
    total = { input: total.input + u.input, output: total.output + u.output, cacheCreation: total.cacheCreation + u.cacheCreation, cacheRead: total.cacheRead + u.cacheRead };
    const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    try {
      if (msg.stop_reason === "max_tokens") throw new Error("output was cut off at the token limit");
      const body = text.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1] ?? text;
      const s = body.search(/[{[]/);
      const end = Math.max(body.lastIndexOf("}"), body.lastIndexOf("]"));
      return { value: schema.parse(JSON.parse(body.slice(s, end + 1))), costUsd: costUsd(MODEL, total) };
    } catch (e) {
      last = e;
      feedback = `\n\nYour previous reply was invalid (${String(e).slice(0, 300)}). Fix it.`;
    }
  }
  throw new Error(`Model output invalid: ${String(last)}`);
}

export async function askText(apiKey: string, system: string, prompt: string, maxTokens = 1200): Promise<Asked<string>> {
  const msg = await explain(() => clientFor(apiKey).messages.create({ model: MODEL, max_tokens: maxTokens, system: [{ type: "text", text: system }], messages: [{ role: "user", content: prompt }] }));
  return { value: msg.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim(), costUsd: costUsd(MODEL, toUsage(msg.usage)) };
}

/** Cheap, free validity check for a pasted key (lists one model; consumes no tokens). */
export async function validateKey(apiKey: string): Promise<void> {
  try {
    await new Anthropic({ apiKey, maxRetries: 0, timeout: 15_000 }).models.list({ limit: 1 });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new Error("Anthropic rejected that key. Check that it is correct and active.", { cause: e });
    throw new Error("Could not reach Anthropic to check the key. Try again in a moment.", { cause: e });
  }
}
