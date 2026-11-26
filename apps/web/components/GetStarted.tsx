"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import CopyCommand from "./CopyCommand";
import { NODE_OK_KEY, nextStep, onboardingSteps, type StepId } from "@/lib/onboarding";
import { btnPrimary, btnQuiet, btnSecondary, card, eyebrow } from "@/lib/ui";

function Check({ done, n, active }: { done: boolean; n: number; active: boolean }) {
  return (
    <span
      aria-hidden
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-sm font-semibold ${
        done ? "border-gold bg-gold text-ongold" : active ? "border-primary text-primary" : "border-line text-muted"
      }`}
    >
      {done ? (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M4 10.5l4 4 8-9" /></svg>
      ) : n}
    </span>
  );
}

function Step({ n, id, done, active, title, children }: { n: number; id: StepId; done: boolean; active: boolean; title: string; children: ReactNode }) {
  return (
    <li id={`step-${id}`} className={`flex gap-4 rounded-2xl border p-4 sm:p-5 ${active ? "border-[var(--line-strong)] bg-surface" : "border-line bg-surface/60"}`} aria-current={active ? "step" : undefined}>
      <Check done={done} n={n} active={active} />
      <div className="min-w-0 flex-1 space-y-3">
        <h3 className="font-display text-xl leading-snug">
          {title} <span className="sr-only">{done ? "(done)" : "(to do)"}</span>
          {done && <span className="ml-2 align-middle font-sans text-xs font-medium text-success" aria-hidden>Done</span>}
        </h3>
        <div className="space-y-3 text-[0.95rem] text-muted">{children}</div>
      </div>
    </li>
  );
}

/**
 * "Get started" checklist for a signed-in user with no projects. Steps tick themselves: the key step when a key is
 * saved, the link step when the CLI has linked. It re-checks when you come back to the tab (after running a command).
 */
export default function GetStarted({ keySet, cliLinked }: { keySet: boolean; cliLinked: boolean }) {
  const router = useRouter();
  const [nodeConfirmed, setNodeConfirmed] = useState(false);

  useEffect(() => {
    try { setNodeConfirmed(localStorage.getItem(NODE_OK_KEY) === "1"); } catch { /* storage unavailable */ }
  }, []);
  // Pick up progress made in the terminal or in Settings without a manual reload.
  useEffect(() => {
    const refresh = () => { if (!document.hidden) router.refresh(); };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    const t = setInterval(refresh, 20_000);
    return () => { document.removeEventListener("visibilitychange", refresh); window.removeEventListener("focus", refresh); clearInterval(t); };
  }, [router]);

  const steps = onboardingSteps({ keySet, cliLinked, nodeConfirmed, hasProjects: false });
  const done = (id: StepId) => steps.find((s) => s.id === id)!.done;
  const next = nextStep(steps);
  const finished = steps.filter((s) => s.done).length;

  function confirmNode() {
    setNodeConfirmed(true);
    try { localStorage.setItem(NODE_OK_KEY, "1"); } catch { /* ignore */ }
  }

  return (
    <section aria-labelledby="get-started" className="space-y-6">
      <div className="space-y-2">
        <p className={eyebrow}>Get started</p>
        <h2 id="get-started" className="text-3xl sm:text-4xl">Five steps from here to your first draft.</h2>
        <p className="text-muted">{finished} of 4 setup steps done. The list ticks itself off as you go.</p>
      </div>

      <ol className="space-y-4">
        <Step n={1} id="node" done={done("node")} active={next === "node"} title="Install Node.js 20 or later">
          <p>Shipnote's command line runs on Node.js. Download it from <a href="https://nodejs.org" target="_blank" rel="noreferrer">nodejs.org</a>, then check the version:</p>
          <CopyCommand command="node -v" />
          <p>It should print <code>v20</code> or higher.</p>
          {!done("node") && <button type="button" onClick={confirmNode} className={btnSecondary}>I have Node.js 20+</button>}
        </Step>

        <Step n={2} id="key" done={done("key")} active={next === "key"} title="Get an Anthropic API key">
          <p>Shipnote writes with Claude on <strong className="font-semibold text-text">your own key</strong>, so you pay Anthropic directly: pay-as-you-go, about $0.05 to $0.25 per project. Create one at <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com/settings/keys</a>, then add it here.</p>
          {!done("key") ? <Link href="/settings#key" className={btnPrimary}>Add it in Settings</Link> : <Link href="/settings#key" className={btnQuiet}>Key saved. Manage it in Settings</Link>}
        </Step>

        <Step n={3} id="link" done={done("link")} active={next === "link"} title="Link the command line to your account">
          <p>This opens your browser once so the CLI can send drafts here.</p>
          <CopyCommand command="npx shipnote-cli login" />
          {!done("link") && <p className="text-sm">When it says "linked", come back to this tab and this step ticks itself.</p>}
        </Step>

        <Step n={4} id="run" done={done("run")} active={next === "run"} title="Run it in your project folder">
          <CopyCommand command="cd your-project" />
          <CopyCommand command="npx shipnote-cli run ." />
          <p>It asks before it spends anything. Useful options:</p>
          <ul className="space-y-2">
            <li><code className="text-text">--url https://your-app.vercel.app</code>: capture a deployed site instead of starting the app locally.</li>
            <li><code className="text-text">--dry-run</code>: do everything except the paid step and print a free cost estimate.</li>
            <li><code className="text-text">--no-run</code>: do not start the app (text only, no screenshots).</li>
          </ul>
          <Link href="/docs#commands" className={btnQuiet}>All commands and flags</Link>
        </Step>

        <Step n={5} id="review" done={false} active={next === "review"} title="Review the draft here">
          <p>Your project appears on this page as a draft. Edit the text, choose which screenshots to attach, approve it, then publish to LinkedIn, export a portfolio entry, or download your CV as a PDF. Nothing is published until you confirm it.</p>
        </Step>
      </ol>

      <aside className={`${card} space-y-3`}>
        <h3 className="font-display text-xl">What happens when you run it</h3>
        <ol className="list-decimal space-y-1.5 pl-5 text-[0.95rem] text-muted">
          <li>It reads your code <strong className="font-semibold text-text">on your machine</strong>: README, package files, routes, main components, schema and recent git history. Secrets and <code>.env</code> files are skipped.</li>
          <li>It starts your app and captures real screenshots and a short demo video, blurring keys, emails and phone numbers.</li>
          <li>It shows the estimated cost and <strong className="font-semibold text-text">asks before spending</strong>. Then one AI call on your key writes the briefing, three LinkedIn posts, a portfolio entry and a CV line.</li>
          <li>The draft uploads here for you to review. Ctrl+C stops it cleanly at any point.</li>
        </ol>
        <Link href="/docs#privacy" className={btnQuiet}>What leaves your machine</Link>
      </aside>
    </section>
  );
}
