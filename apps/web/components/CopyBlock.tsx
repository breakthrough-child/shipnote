"use client";
import { useState } from "react";

/** A multi-line code sample (e.g. a config file) with a copy button. */
export default function CopyBlock({ code, label }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked */ }
  }
  return (
    <div className="relative rounded-xl border border-line bg-surface shadow-[var(--shadow)]">
      <button type="button" onClick={copy} aria-live="polite" aria-label={label ? `Copy ${label}` : "Copy"} className="absolute right-2 top-2 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-muted transition hover:border-primary hover:text-primary">
        {copied ? "Copied" : "Copy"}
      </button>
      <pre className="overflow-x-auto p-4 pr-20 text-[0.85rem] leading-6 text-text"><code>{code}</code></pre>
    </div>
  );
}
