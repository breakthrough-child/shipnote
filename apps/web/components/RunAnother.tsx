import Link from "next/link";
import CopyCommand from "./CopyCommand";
import { btnQuiet } from "@/lib/ui";

/** Collapsed by default: a reminder of the run command once someone already has projects. */
export default function RunAnother() {
  return (
    <details className="group rounded-2xl border border-line bg-surface px-4 py-3 shadow-[var(--shadow)] sm:px-5">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[0.95rem] font-medium marker:hidden [&::-webkit-details-marker]:hidden">
        <span>Run another project</span>
        <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-muted transition group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 8l5 5 5-5" /></svg>
      </summary>
      <div className="space-y-3 pt-3 text-[0.95rem] text-muted">
        <p>In the folder of the project you want to add:</p>
        <CopyCommand command="npx shipnote-cli run ." />
        <p>Add <code className="text-text">--dry-run</code> for a free cost estimate, <code className="text-text">--url &lt;deployed-url&gt;</code> to capture a live site, or <code className="text-text">--no-run</code> for text only. It always asks before spending.</p>
        <Link href="/docs#commands" className={btnQuiet}>All commands and flags</Link>
      </div>
    </details>
  );
}
