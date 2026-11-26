import Link from "next/link";
import { Wordmark } from "./SealMark";
import ThemeToggle from "./ThemeToggle";
import { btnPrimary } from "@/lib/ui";

const link = "text-sm text-muted transition hover:text-primary";

/**
 * Signed out: logo, Guide, Live demo, Sign in, theme toggle on one row.
 * Signed in: logo and theme toggle on the first row; on phones the page links wrap to a second row so nothing is squeezed.
 */
export default function SiteHeader({ signedIn }: { signedIn: boolean }) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 sm:px-6 sm:py-3">
        <Link href="/" className="mr-auto no-underline" aria-label="Shipnote home"><Wordmark /></Link>

        {signedIn ? (
          <nav className="order-3 flex w-full items-center justify-between gap-4 border-t border-line pt-2 sm:order-none sm:w-auto sm:justify-end sm:gap-6 sm:border-0 sm:pt-0" aria-label="Main">
            <Link href="/" className={link}>Projects</Link>
            <Link href="/cv" className={link}>CV</Link>
            <Link href="/docs" className={link}>Guide</Link>
            <Link href="/settings" className={link}>Settings</Link>
            <form action="/auth/signout" method="post"><button className={link}>Sign out</button></form>
          </nav>
        ) : (
          <nav className="flex items-center gap-4 sm:gap-6" aria-label="Main">
            <Link href="/docs" className={link}>Guide</Link>
            <Link href="/demo" className={`${link} hidden sm:inline`}>Live demo</Link>
            <Link href="/login" className={`${btnPrimary} !px-4 !py-2`}>Sign in</Link>
          </nav>
        )}
        <ThemeToggle />
      </div>
    </header>
  );
}
