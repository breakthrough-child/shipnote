"use client";
import Link from "next/link";
import { useEffect } from "react";
import { SealMark } from "@/components/SealMark";
import { btnPrimary, btnSecondary } from "@/lib/ui";

/** Shown when a page fails while rendering. The raw error is never displayed (it can contain internals); a digest lets the owner find it in logs. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="mx-auto max-w-lg space-y-6 py-12 text-center sm:py-20">
      <SealMark className="mx-auto h-20 w-20 opacity-90" />
      <p className="text-sm font-semibold uppercase tracking-[0.18em] text-goldink">Something went wrong</p>
      <h1 className="text-4xl sm:text-5xl">That did not work.</h1>
      <p className="text-muted">It is a problem on our side, not something you did, and your data is safe. Try again; if it keeps happening, wait a few minutes or come back later.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <button onClick={reset} className={btnPrimary}>Try again</button>
        <Link href="/" className={btnSecondary}>Go to the home page</Link>
      </div>
      {error.digest && <p className="text-xs text-muted">Reference: {error.digest}</p>}
    </div>
  );
}
