import { costUsd, emptyUsage, estimateCostUsd, DEFAULT_MODEL, formatUsd, priceFor, estimateTokens, type Usage } from "@shipnote/shared";

export { costUsd, emptyUsage, estimateCostUsd, DEFAULT_MODEL, formatUsd, priceFor, estimateTokens };
export type { Usage };

export class CostTracker {
  usage: Usage = emptyUsage();
  constructor(public model: string, public maxCostUsd: number) {}
  add(u: Usage): void {
    this.usage = {
      input: this.usage.input + u.input,
      output: this.usage.output + u.output,
      cacheCreation: this.usage.cacheCreation + u.cacheCreation,
      cacheRead: this.usage.cacheRead + u.cacheRead,
    };
  }
  get spent(): number { return costUsd(this.model, this.usage); }
  /** Throws if the next call could push the run over the cap. */
  guard(inputTokens: number, maxOutputTokens: number): void {
    const est = estimateCostUsd(this.model, inputTokens, maxOutputTokens);
    if (this.spent + est > this.maxCostUsd) {
      throw new Error(`Estimated cost $${(this.spent + est).toFixed(3)} (worst case: ~${inputTokens} input + ${maxOutputTokens} output tokens on ${this.model}) exceeds --max-cost $${this.maxCostUsd.toFixed(2)}. Raise --max-cost or lower --token-budget.`);
    }
  }
  summary(): string {
    const u = this.usage;
    return `${u.input} in / ${u.output} out / ${u.cacheCreation} cache-write / ${u.cacheRead} cache-read tokens on ${this.model} = $${this.spent.toFixed(4)}`;
  }
}
