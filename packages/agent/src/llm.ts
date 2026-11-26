import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { DEFAULT_MODEL, estimateTokens, priceFor, type CostTracker } from "./cost.js";
import type { ModelImage } from "./images.js";
import { InterruptedError, onInterrupt, throwIfInterrupted } from "./interrupt.js";
import { log } from "./log.js";

export const getModel = (): string => process.env["SHIPNOTE_MODEL"] ?? process.env["PROOFWORK_MODEL"] ?? DEFAULT_MODEL;

export interface CallOptions<T extends z.ZodType> {
  tracker: CostTracker;
  schema: T;
  /** Stable instructions (cached with the context). */
  system: string;
  /** Large, stable project analysis. A cache breakpoint is placed after it. */
  context: string;
  /** Per-run request text and images, placed after the cache breakpoint. */
  task: string;
  images?: ModelImage[];
  maxTokens: number;
  /** Optional validator for things the schema cannot express; return issues to trigger one repair retry. */
  check?: (value: z.infer<T>) => string[];
}

/** Parse the first JSON value out of text (tolerates fences). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = (fenced?.[1] ?? text).trim();
  const start = body.search(/[{[]/);
  if (start < 0) throw new Error("No JSON found in model output");
  const end = Math.max(body.lastIndexOf("}"), body.lastIndexOf("]"));
  return JSON.parse(body.slice(start, end + 1));
}

export function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema, ...rest } = z.toJSONSchema(schema) as Record<string, unknown>;
  void $schema;
  return rest;
}

/** Turn Anthropic API failures into what the user should do next. */
export function friendlyApiError(e: unknown): Error {
  if (e instanceof InterruptedError) return e;
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
    return new Error("Anthropic rejected your API key. Run `shipnote key` to replace it (keys start with sk-ant-).", { cause: e });
  }
  const msg = e instanceof Error ? e.message : String(e);
  const limit = msg.match(/reached your specified api usage limits?[^"]*?regain access on ([^."]+?)(?: at [^."]+)?\./i) ?? msg.match(/usage limit|spend limit|specified api usage limits/i);
  if (e instanceof Anthropic.BadRequestError && limit) {
    const when = Array.isArray(limit) && limit[1] ? ` It resets on ${limit[1]}.` : "";
    return new Error(`Your Anthropic account has reached the usage limit set in its console.${when} Raise the limit at https://console.anthropic.com/settings/limits or wait for the reset, then re-run. Nothing was spent and cached text is reused.`, { cause: e });
  }
  if (e instanceof Anthropic.BadRequestError && /credit balance|billing|purchase credits/i.test(msg)) {
    return new Error("Your Anthropic account is out of credit. Add credit at https://console.anthropic.com/settings/billing, then re-run. Nothing was lost: cached text is reused.", { cause: e });
  }
  if (e instanceof Anthropic.RateLimitError) return new Error("Anthropic is rate-limiting this key. Wait a minute and run the command again.", { cause: e });
  if (e instanceof Anthropic.APIError && (e.status === 529 || e.status === 503 || (e.status ?? 0) >= 500)) {
    return new Error("Anthropic is overloaded or having trouble right now. Try again in a few minutes.", { cause: e });
  }
  if (e instanceof Anthropic.APIConnectionError) return new Error("Could not reach Anthropic. Check your internet connection and try again.", { cause: e });
  return e instanceof Error ? e : new Error(msg);
}

/**
 * One structured-output call. Cost-aware: the cost guard runs before every request, the stable prefix is cached,
 * the output is capped, and at most one repair retry is made (reusing the cached prefix).
 */
export async function callJson<T extends z.ZodType>(o: CallOptions<T>): Promise<z.infer<T>> {
  const client = new Anthropic();
  const model = o.tracker.model;
  if (!priceFor(model).known) log.warn(`No price table for ${model}; cost estimates use Sonnet 5.5 rates`);
  const jsonSchema = toJsonSchema(o.schema);
  const imageTokens = (o.images ?? []).reduce((n, i) => n + i.approxTokens, 0);
  let feedback = "";
  let lastErr = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    throwIfInterrupted();
    const inputEstimate = estimateTokens(o.system.length + o.context.length + o.task.length + feedback.length + 600) + imageTokens;
    o.tracker.guard(inputEstimate, o.maxTokens);
    const ac = new AbortController();
    const off = onInterrupt(() => ac.abort());
    let res: Anthropic.Message;
    try {
      res = await client.messages.create({
      model,
      max_tokens: o.maxTokens,
      system: [{ type: "text", text: o.system }],
      output_config: { effort: "medium", format: { type: "json_schema", schema: jsonSchema } },
      messages: [{
        role: "user",
        content: [
          { type: "text", text: o.context, cache_control: { type: "ephemeral" } },
          ...(o.images ?? []).map((i) => ({ type: "image" as const, source: { type: "base64" as const, media_type: i.media_type, data: i.data } })),
          { type: "text", text: o.task + feedback },
        ],
      }],
      }, { signal: ac.signal });
    } catch (e) {
      throw ac.signal.aborted ? new InterruptedError() : friendlyApiError(e);
    } finally {
      off();
    }
    const u = res.usage;
    o.tracker.add({ input: u.input_tokens, output: u.output_tokens, cacheCreation: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0 });
    log.info("Model call", { attempt: attempt + 1, in: u.input_tokens, out: u.output_tokens, cacheWrite: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, stop: res.stop_reason, spent: `$${o.tracker.spent.toFixed(4)}` });
    if (res.stop_reason === "refusal") throw new Error("The model declined this request.");
    const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    try {
      if (res.stop_reason === "max_tokens") throw new Error(`output hit max_tokens (${o.maxTokens})`);
      const value = o.schema.parse(extractJson(text)) as z.infer<T>;
      const issues = o.check?.(value) ?? [];
      if (issues.length) throw new Error(`quality check failed: ${issues.join("; ")}`);
      return value;
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
      log.warn("Model output rejected", { attempt: attempt + 1, error: lastErr.slice(0, 300) });
      feedback = `\n\nYour previous answer was rejected: ${lastErr.slice(0, 600)}. Return the corrected JSON only.`;
    }
  }
  throw new Error(`Model output still invalid after retry: ${lastErr}`);
}
