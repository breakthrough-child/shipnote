"use client";
import { useState } from "react";

export default function CopyCommand({ command, className = "" }: { command: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(command); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked */ }
  }
  return (
    <div className={`flex items-start justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-[var(--shadow)] ${className}`}>
      <code className="min-w-0 flex-1 break-all text-[0.9rem] leading-6 text-text sm:text-[0.95rem]"><span className="select-none text-goldink">$ </span>{command}</code>
      <button type="button" onClick={copy} className="shrink-0 rounded-full border border-line px-3 py-1 text-xs font-medium text-muted transition hover:border-primary hover:text-primary" aria-live="polite">
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
