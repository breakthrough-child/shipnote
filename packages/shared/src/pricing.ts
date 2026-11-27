/** USD per 1M tokens. cacheRead is the discounted read price; cache writes (5m TTL) cost 1.25x input. */
export interface Price { input: number; output: number; cacheRead: number }

export const PRICES: Record<string, Price> = {
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2 },
  "claude-fable-5-1": { input: 10, output: 50, cacheRead: 1 },
};

export const DEFAULT_MODEL = "claude-sonnet-5-5";

export function priceFor(model: string): Price & { known: boolean } {
  const p = PRICES[model];
  return p ? { ...p, known: true } : { ...PRICES[DEFAULT_MODEL]!, known: false };
}

export interface Usage { input: number; output: number; cacheCreation: number; cacheRead: number }

export const emptyUsage = (): Usage => ({ input: 0, output: 0, cacheCreation: 0, cacheRead: 0 });

export function costUsd(model: string, u: Usage): number {
  const p = priceFor(model);
  return (u.input * p.input + u.cacheCreation * p.input * 1.25 + u.cacheRead * p.cacheRead + u.output * p.output) / 1e6;
}

/** Worst-case estimate before a call: all input written to cache, full max_tokens of output. */
export function estimateCostUsd(model: string, inputTokens: number, maxOutputTokens: number): number {
  const p = priceFor(model);
  return (inputTokens * p.input * 1.25 + maxOutputTokens * p.output) / 1e6;
}

/** Conservative: code/JSON-heavy text measured ~2.2 chars per token, so budget at 2.4 to stay under the cap. */
export const estimateTokens = (chars: number): number => Math.ceil(chars / 2.4);

export const SECTION_MAX_TOKENS = { briefing: 4000, linkedin: 1800, portfolio: 1500, cv_entry: 800 } as const;
export type Section = keyof typeof SECTION_MAX_TOKENS;

/** Worst-case cost shown next to a "Regenerate" button, on the user's own key. */
export function estimateRegenUsd(model: string, section: Section, projectChars: number): number {
  return estimateCostUsd(model, estimateTokens(projectChars + 900), SECTION_MAX_TOKENS[section]);
}

/** Output caps for rewriting ONE variant (a single LinkedIn post, one portfolio version, one CV bullet set). */
export const VARIANT_MAX_TOKENS = { linkedin: 700, portfolio_short: 500, portfolio_long: 1800, cv_set: 400 } as const;
export type VariantKind = keyof typeof VARIANT_MAX_TOKENS;

/** Worst-case cost shown next to a per-variant "Rewrite" button. */
export function estimateVariantRegenUsd(model: string, kind: VariantKind, projectChars: number): number {
  return estimateCostUsd(model, estimateTokens(projectChars + 900), VARIANT_MAX_TOKENS[kind]);
}

export const formatUsd = (n: number): string => (n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
