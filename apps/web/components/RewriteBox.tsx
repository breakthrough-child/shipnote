"use client";
import { useId, useState } from "react";
import ErrorNote from "@/components/ErrorNote";
import { problemOf } from "@/lib/clientApi";
import { btnSecondary, hint, label } from "@/lib/ui";

/** "Rewrite this one": a collapsed instruction box that rewrites only this variant, with its worst-case cost on the button. */
export default function RewriteBox({ noun, cost, disabled, disabledReason, run }: {
  noun: string; cost: string; disabled?: boolean; disabledReason?: string; run: (instruction: string) => Promise<{ costUsd?: number } | void>;
}) {
  const id = useId();
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<number | null>(null);
  const [err, setErr] = useState<{ message: string; code?: string } | null>(null);
  async function go() {
    setBusy(true); setErr(null);
    try { const r = await run(instruction.trim()); setLast(r && typeof r.costUsd === "number" ? r.costUsd : null); setInstruction(""); } catch (e) { setErr(problemOf(e)); } finally { setBusy(false); }
  }
  return (
    <details className="group rounded-xl border border-line px-4 py-2.5">
      <summary className="cursor-pointer list-none text-sm font-medium text-primary marker:hidden [&::-webkit-details-marker]:hidden">Rewrite this {noun}</summary>
      <div className="space-y-3 pt-3">
        <label className={label} htmlFor={id}>What should change?</label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input id={id} className="flex-1" placeholder='e.g. "shorter" or "more technical"' value={instruction} disabled={disabled || busy} onChange={(e) => setInstruction(e.target.value)} />
          <button type="button" disabled={disabled || busy || !instruction.trim()} className={btnSecondary} onClick={go}>{busy ? "Rewriting…" : "Rewrite"}</button>
        </div>
        <p className={hint}>
          {disabled ? disabledReason : <>Only this {noun} is rewritten, on your own Anthropic key: up to about {cost}.</>}
          {last !== null && <> Last one cost ${last < 0.01 ? last.toFixed(4) : last.toFixed(2)}.</>}
        </p>
        {err && <ErrorNote problem={err} />}
      </div>
    </details>
  );
}
