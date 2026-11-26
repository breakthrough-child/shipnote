import Link from "next/link";
import SealHero from "./SealHero";
import Reveal from "../Reveal";
import CopyCommand from "../CopyCommand";
import { SealMark } from "../SealMark";
import { btnPrimary, btnQuiet, btnSecondary, card, eyebrow } from "@/lib/ui";

const STEPS = [
  { n: "I", t: "Finish a project", d: "Keep building. Shipnote works from what already exists: your code, your git history and the running app." },
  { n: "II", t: "A briefing", d: "What you built, the decisions behind it, and the interview questions you should be ready to answer." },
  { n: "III", t: "Screenshots and a demo", d: "Real captures of the real app at 1280 by 800, with keys, emails and personal data blurred, plus a short MP4 and GIF." },
  { n: "IV", t: "LinkedIn, portfolio, CV", d: "Three post variants in your voice, a portfolio entry and a CV line, each tied to specific files and features." },
  { n: "V", t: "You approve", d: "Edit anything. Nothing is posted until you confirm it. Shipnote only creates posts; it never touches your profile." },
];

const TRUST = [
  { t: "Your key, your cost", d: "Shipnote runs on your own Anthropic API key and shows what each run costs before and after. A typical project costs a few cents." },
  { t: "Nothing goes out without you", d: "Drafts stay drafts. Publishing to LinkedIn is a separate, confirmed step, and it cannot edit your existing profile." },
  { t: "Your data stays yours", d: "Every row is locked to your account. Your API key and LinkedIn tokens are encrypted at rest and never sent back to the browser." },
];

export default function Landing() {
  return (
    <div className="space-y-24 sm:space-y-32">
      <section className="grid items-center gap-10 md:grid-cols-[0.95fr_1.15fr]">
        <div className="space-y-7">
          <p className={eyebrow}>For builders who ship faster than they write</p>
          <h1 className="font-display text-[2.6rem] leading-[1.04] sm:text-6xl">Your finished work, <span className="text-primary">put on record.</span></h1>
          <p className="max-w-xl text-lg text-muted">
            Point Shipnote at a project. It reads the code, runs the app, captures real screenshots and a demo, and drafts your briefing, LinkedIn post, portfolio entry and CV line. You approve every word before anything is published.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/login" className={btnPrimary}>Sign in to start</Link>
            <Link href="/demo" className={btnSecondary}>See a live demo</Link>
          </div>
          <CopyCommand command="npx shipnote-cli run ." className="max-w-md" />
        </div>
        <SealHero />
      </section>

      <section aria-labelledby="how" className="space-y-10">
        <Reveal><div className="space-y-3"><p className={eyebrow}>How it works</p><h2 id="how" className="text-3xl sm:text-4xl">From a finished project to a career package.</h2></div></Reveal>
        <ol className="grid gap-px overflow-hidden rounded-2xl border border-line bg-[var(--line)] sm:grid-cols-2 lg:grid-cols-5">
          {STEPS.map((s, i) => (
            <li key={s.n} className="bg-surface">
              <Reveal delay={i * 0.06} className="h-full space-y-3 p-6">
                <span className="font-display text-2xl text-goldink" aria-hidden>{s.n}</span>
                <h3 className="text-xl">{s.t}</h3>
                <p className="text-[0.95rem] text-muted">{s.d}</p>
              </Reveal>
            </li>
          ))}
        </ol>
        <Reveal>
          <div className={`${card} grid gap-6 md:grid-cols-[1.1fr_1fr] md:items-start`}>
            <div className="space-y-3">
              <h3 className="font-display text-2xl">Run it in your project folder</h3>
              <p className="text-muted">Needs Node.js 20 or later. The first run asks for your own Anthropic key and keeps it on your machine, and it always asks before spending anything.</p>
              <Link href="/docs" className={btnQuiet}>Read the guide</Link>
            </div>
            <div className="min-w-0 space-y-3">
              <CopyCommand command="cd your-project" />
              <CopyCommand command="npx shipnote-cli login" />
              <CopyCommand command="npx shipnote-cli run ." />
              <p className="text-xs text-muted">Login is once. Prefer a global install? <code>npm i -g shipnote-cli</code>, then use <code>shipnote</code>.</p>
            </div>
          </div>
        </Reveal>
      </section>

      <section aria-labelledby="trust" className="space-y-10">
        <Reveal><div className="space-y-3"><p className={eyebrow}>Trust</p><h2 id="trust" className="text-3xl sm:text-4xl">Built so you stay in control.</h2></div></Reveal>
        <div className="grid gap-5 md:grid-cols-3">
          {TRUST.map((t, i) => (
            <Reveal key={t.t} delay={i * 0.08}><div className={`${card} h-full space-y-2`}><h3 className="text-xl">{t.t}</h3><p className="text-muted">{t.d}</p></div></Reveal>
          ))}
        </div>
      </section>


      <Reveal>
        <section className="relative overflow-hidden rounded-3xl border border-line bg-surface p-8 text-center shadow-[var(--shadow)] sm:p-14">
          <SealMark className="mx-auto h-14 w-14" />
          <h2 className="mx-auto mt-5 max-w-2xl text-3xl sm:text-4xl">Stop rewriting what you already built.</h2>
          <p className="mx-auto mt-3 max-w-xl text-muted">Sign in, run it once on your latest project, and review the draft.</p>
          <div className="mt-6 flex justify-center gap-3"><Link href="/login" className={btnPrimary}>Sign in to start</Link></div>
        </section>
      </Reveal>
    </div>
  );
}
