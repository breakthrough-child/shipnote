import Link from "next/link";
import { SealMark } from "./SealMark";

export default function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p className="flex items-center gap-2"><SealMark className="h-5 w-5" /> Shipnote. Your work, put on record.</p>
        <nav className="flex flex-wrap gap-x-6 gap-y-2" aria-label="Legal">
          <Link href="/privacy" className="text-muted hover:text-primary">Privacy Policy</Link>
          <Link href="/terms" className="text-muted hover:text-primary">Terms</Link>
          <Link href="/docs" className="text-muted hover:text-primary">Guide</Link>
          <Link href="/demo" className="text-muted hover:text-primary">Live demo</Link>
        </nav>
      </div>
    </footer>
  );
}
