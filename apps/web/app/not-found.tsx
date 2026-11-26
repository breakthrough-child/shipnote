import Link from "next/link";
import { SealMark } from "@/components/SealMark";
import { btnPrimary, btnSecondary } from "@/lib/ui";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="mx-auto max-w-lg space-y-6 py-12 text-center sm:py-20">
      <SealMark className="mx-auto h-20 w-20 opacity-90" />
      <p className="text-sm font-semibold uppercase tracking-[0.18em] text-goldink">404</p>
      <h1 className="text-4xl sm:text-5xl">That page is not on record.</h1>
      <p className="text-muted">The address may be mistyped, or the page may have moved. Nothing is wrong with your account or your data.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/" className={btnPrimary}>Go to the home page</Link>
        <Link href="/demo" className={btnSecondary}>See the live demo</Link>
      </div>
    </div>
  );
}
