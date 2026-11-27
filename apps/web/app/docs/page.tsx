import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import CopyBlock from "@/components/CopyBlock";
import CopyCommand from "@/components/CopyCommand";
import { cadenceText, lateText } from "@/lib/schedule";
import { btnPrimary, btnSecondary, card, eyebrow } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Guide",
  description: "How to install and run Shipnote: commands, flags, config file, costs, privacy and troubleshooting.",
};

const TOC = [
  ["quick-start", "Quick start"], ["install", "Install"], ["commands", "Commands"], ["config", "Config file"],
  ["variants", "Variants and scheduling"], ["portfolio", "Portfolio entries"], ["costs", "Costs"], ["privacy", "Privacy"], ["troubleshooting", "Troubleshooting"],
] as const;

const CONFIG = `{
  "startCommand": "pnpm --filter web dev",
  "port": 3000,
  "url": "https://your-app.vercel.app",
  "captureRoutes": ["/", "/pricing", "/dashboard"],
  "login": {
    "path": "/login",
    "email": "demo@example.com",
    "password": "demo-password",
    "emailSelector": "input[name=email]",
    "passwordSelector": "input[name=password]",
    "submitSelector": "button[type=submit]",
    "waitForPath": "/dashboard"
  }
}`;

const FLAGS: Array<[string, string]> = [
  ["--url <address>", "Capture a deployed site instead of starting the app locally. Trusted without a question."],
  ["--no-run", "Do not start the app. You get the text but no screenshots or video."],
  ["--dry-run", "Analyse and capture, print the estimated cost, make no model call and upload nothing. Free."],
  ["-y, --yes", "Answer yes to every question. Needed for scripts and CI; without it a script with nobody to ask stops instead of spending."],
  ["--fresh", "Ignore the cache and write new text with a new model call. Same as --no-cache."],
  ["--max-cost <usd>", "Stop before any request that could cost more than this. Default 1."],
  ["--no-upload", "Keep everything on this machine; do not send the draft to your dashboard."],
  ["--repo <github-url>", "Clone a GitHub repository to a temporary folder and run on that."],
  ["--out <dir>", "Where to write the files. Default ./shipnote-output."],
  ["--voice <file>", "A style guide file to write in your voice. Default ~/.config/shipnote/voice.md."],
  ["--token-budget <n>", "Most project text sent to the model, in tokens. Default 60000."],
  ["--max-output-tokens <n>", "Cap on the model's reply. Default 10000."],
  ["--install-timeout <min>", "Give up installing dependencies after this long. Default 5."],
];

function H2({ id, children }: { id: string; children: ReactNode }) {
  return <h2 id={id} className="scroll-mt-24 border-t border-line pt-10 text-3xl sm:text-4xl">{children}</h2>;
}

function Trouble({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <details id={id} className="group scroll-mt-24 rounded-2xl border border-line bg-surface px-4 py-3 shadow-[var(--shadow)] sm:px-5">
      <summary className="cursor-pointer list-none font-medium marker:hidden [&::-webkit-details-marker]:hidden">{title}</summary>
      <div className="space-y-3 pt-3 text-[0.95rem] text-muted">{children}</div>
    </details>
  );
}

export default function Docs() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-14">
      <nav aria-label="On this page" className="min-w-0 lg:sticky lg:top-24 lg:self-start">
        <p className={`${eyebrow} mb-3 hidden lg:block`}>On this page</p>
        <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 lg:mx-0 lg:flex-col lg:gap-1 lg:overflow-visible lg:px-0 lg:pb-0">
          {TOC.map(([id, label]) => (
            <li key={id} className="shrink-0"><a href={`#${id}`} className="block rounded-full border border-line px-3 py-1.5 text-sm text-muted no-underline hover:border-primary hover:text-primary lg:rounded-none lg:border-0 lg:px-0 lg:py-1">{label}</a></li>
          ))}
        </ul>
      </nav>

      <article className="min-w-0 max-w-3xl space-y-10 [&_code]:text-[0.9em] [&_h3]:text-2xl [&_li]:ml-5 [&_li]:list-disc [&_li]:py-0.5 [&_p]:leading-7 [&_ul]:space-y-1">
        <header className="space-y-3">
          <p className={eyebrow}>Guide</p>
          <h1 className="text-4xl sm:text-5xl">Install it, run it, review the draft.</h1>
          <p className="text-lg text-muted">Shipnote reads a finished project, runs it, captures real screenshots, and drafts your briefing, LinkedIn posts, portfolio entry and CV line. Everything here is what you need to use it.</p>
        </header>

        <section className="space-y-4" aria-labelledby="quick-start">
          <h2 id="quick-start" className="scroll-mt-24 text-3xl sm:text-4xl">Quick start</h2>
          <ol className="space-y-5 [&>li]:list-none [&>li]:ml-0">
            <li className="space-y-2"><p><strong className="font-semibold">1. Link the command line to your account</strong> (opens your browser once):</p><CopyCommand command="npx shipnote-cli login" /></li>
            <li className="space-y-2"><p><strong className="font-semibold">2. Add your Anthropic key</strong> in <Link href="/settings#key">Settings</Link> (for editing and regeneration here) and paste it when the CLI asks on its first run.</p></li>
            <li className="space-y-2"><p><strong className="font-semibold">3. Run it in your project folder:</strong></p><CopyCommand command="cd your-project" /><CopyCommand command="npx shipnote-cli run ." /></li>
            <li className="space-y-2"><p><strong className="font-semibold">4. Review the draft</strong> on your <Link href="/">Projects page</Link>: edit, approve, then publish or schedule each LinkedIn post, publish or export the portfolio entry, pick your CV bullets and download the PDF.</p></li>
          </ol>
          <div className="flex flex-wrap gap-3"><Link href="/login" className={btnPrimary}>Sign in</Link><Link href="/demo" className={btnSecondary}>See a live demo</Link></div>
        </section>

        <section className="space-y-4" aria-labelledby="install">
          <H2 id="install">Install</H2>
          <ul>
            <li><strong className="font-semibold">Node.js 20 or later.</strong> Get it at <a href="https://nodejs.org" target="_blank" rel="noreferrer">nodejs.org</a>. Check with <code>node -v</code>.</li>
            <li><strong className="font-semibold">Google Chrome, Microsoft Edge or Playwright's Chromium</strong> for screenshots. If none is found, Shipnote prints the exact fix (usually <code>npx playwright install chromium</code>).</li>
            <li><strong className="font-semibold">ffmpeg</strong> on your PATH for the demo video (without it you still get screenshots and text).</li>
          </ul>
          <p>Run it without installing anything, or install it globally:</p>
          <CopyCommand command="npx shipnote-cli run ." />
          <CopyCommand command="npm i -g shipnote-cli" />
          <p>After a global install the command is <code>shipnote</code>. On the first run it asks for your Anthropic key (input is hidden), checks it, and saves it to <code>~/.config/shipnote</code> with owner-only permissions. Create a key at <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com/settings/keys</a>.</p>
        </section>

        <section className="space-y-5" aria-labelledby="commands">
          <H2 id="commands">Commands</H2>
          <div className="space-y-2"><h3 className="font-display">shipnote run [path]</h3><p>Analyse a project, run it, capture screenshots and a video, and draft everything. It asks <strong className="font-semibold">Continue?</strong> before the one paid step. Flags:</p></div>
          <dl className="space-y-3">
            {FLAGS.map(([flag, text]) => (
              <div key={flag} className={`${card} !p-4`}><dt><code className="text-text">{flag}</code></dt><dd className="mt-1 text-[0.95rem] text-muted">{text}</dd></div>
            ))}
          </dl>
          <div className="space-y-2"><h3 className="font-display">shipnote login</h3><p>Links the CLI to your dashboard (opens a browser). <code>--dashboard &lt;url&gt;</code> picks a different dashboard; the default is this site.</p><CopyCommand command="shipnote login" /></div>
          <div className="space-y-2"><h3 className="font-display">shipnote key</h3><p>Set or replace your Anthropic key. <code>shipnote key --clear</code> removes it.</p><CopyCommand command="shipnote key" /></div>
          <p>Press <strong className="font-semibold">Ctrl+C</strong> at any point to stop cleanly: no model call or upload starts afterwards, and nothing is half-uploaded. Press it twice to force quit.</p>
        </section>

        <section className="space-y-4" aria-labelledby="config">
          <H2 id="config">The config file</H2>
          <p>Optional. Put <code>shipnote.config.json</code> in your project's root. Every field is optional.</p>
          <CopyBlock code={CONFIG} label="config example" />
          <ul>
            <li><code>startCommand</code>, <code>port</code>: how to start your app, if auto-detection is wrong.</li>
            <li><code>url</code>: a deployed address to capture instead of running locally. Trusted, no question asked.</li>
            <li><code>captureRoutes</code>: the screens to photograph, in order (up to 8). Without it Shipnote discovers routes itself.</li>
            <li><code>login</code>: signs in before capturing so private screens can be shown. Only <code>email</code> and <code>password</code> are required; the selectors and <code>waitForPath</code> are for forms the defaults do not match. <strong className="font-semibold">Use a demo account only</strong>: this file is plain text.</li>
          </ul>
        </section>

        <section className="space-y-5" aria-labelledby="variants">
          <H2 id="variants">Variants and scheduling</H2>
          <p>One run writes several versions of each part, so you can use more than one. They all come from the same single model call, so there is no extra cost for having them.</p>

          <div className="space-y-3">
            <h3 className="font-display">LinkedIn: three posts, each on its own</h3>
            <p>The <strong className="font-semibold">Story</strong>, <strong className="font-semibold">Technical</strong> and <strong className="font-semibold">Short</strong> posts each get their own card on the project's LinkedIn tab, with their own editor, their own media, a status and their own buttons. Publishing one never locks or removes the others.</p>
            <ul>
              <li><strong className="font-semibold">Status:</strong> <code>draft</code>, <code>scheduled</code>, <code>published</code>, <code>failed</code> or <code>needs reconnect</code>. A published card shows a link to the post on LinkedIn.</li>
              <li><strong className="font-semibold">Publish now</strong> posts it immediately. <strong className="font-semibold">Schedule…</strong> picks a date and time in your own timezone. <strong className="font-semibold">Copy text</strong> copies it so you can post it yourself anywhere.</li>
              <li><strong className="font-semibold">Media:</strong> each post has its own picker: one video, or up to 9 images.</li>
              <li>Both Publish now and Schedule show a confirmation with the exact text and media first. Nothing goes out without it, and the project must be approved.</li>
              <li>A scheduled post is read-only. Unschedule it to edit it, then schedule it again.</li>
              <li><strong className="font-semibold">Already posted one yourself?</strong> Open <em>More actions</em> on its card and choose <strong className="font-semibold">Mark as already published…</strong> (the LinkedIn link is optional). Choose <strong className="font-semibold">Mark as not published…</strong> to undo a mistake. Both ask you to confirm first, and neither posts or deletes anything on LinkedIn.</li>
              <li><strong className="font-semibold">Projects you posted before versions existed:</strong> Shipnote reads the text of that post from its public LinkedIn page and compares it, word for word, with each version to find which one you published. If it cannot tell, it marks none and asks <em>Which version did you publish?</em>; you pick one, or say none of them.</li>
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="font-display">Scheduling</h3>
            <ul>
              <li>The date picker starts on a suggested slot: 09:00 on a weekday in your timezone, at least 3 days from your other posts.</li>
              <li>You get a warning, not a block, if two posts would go out less than 24 hours apart.</li>
              <li>Scheduled posts are published by a job that runs <strong className="font-semibold">{cadenceText()}</strong>, so a post goes out {lateText()}. It uses your connected LinkedIn account, so you do not need to be signed in.</li>
              <li>If LinkedIn access has expired, the post is marked <strong className="font-semibold">needs reconnect</strong>. Reconnect in <Link href="/settings#linkedin">Settings</Link>, then press <strong className="font-semibold">Retry now</strong>.</li>
              <li>If anything else goes wrong the post is marked <strong className="font-semibold">failed</strong> with the reason. Shipnote does not retry on its own, because a timeout can mean the post did go out. Check your LinkedIn profile if unsure, then press <strong className="font-semibold">Retry now</strong> or reschedule it.</li>
              <li>A post that missed its time by more than 2 days is not published late: it is marked failed so you can decide.</li>
            </ul>
            <p>The <strong className="font-semibold">Post plan</strong> tab shows all three on one timeline, with the gap between them and a flag when two are too close.</p>
          </div>

          <div className="space-y-3">
            <h3 className="font-display">Portfolio: short and long</h3>
            <p>A <strong className="font-semibold">short</strong> entry (title, a sentence or two, a few highlights) for a card or index, and a <strong className="font-semibold">long</strong> one with the problem and solution. Edit either. Publish or export each separately, or both together. The short version is saved under the slug <code>your-slug-short</code> so both can sit side by side in one table or folder.</p>
          </div>

          <div className="space-y-3">
            <h3 className="font-display">CV: alternative bullet sets</h3>
            <p>Three sets for each project: <strong className="font-semibold">balanced</strong>, <strong className="font-semibold">technical</strong> and <strong className="font-semibold">concise</strong>. Press <strong className="font-semibold">Use this set</strong>, or add single bullets from any set. What is in <em>Your CV bullets</em> is exactly what goes on your master CV.</p>
          </div>

          <p>The <strong className="font-semibold">briefing</strong> stays a single version.</p>
        </section>

        <section className="space-y-5" aria-labelledby="portfolio">
          <H2 id="portfolio">Portfolio entries</H2>
          <p>The Portfolio tab shows the entry as a paste sheet in the format of a real case study: every field of a portfolio form, in order, each with its own <strong className="font-semibold">Copy</strong> button and its line breaks intact. It is <strong className="font-semibold">always a draft</strong>: Featured and Published are unticked and the sort order is 0, and nothing in Shipnote can publish it.</p>

          <div className="space-y-3">
            <h3 className="font-display">The full description</h3>
            <p>Plain text, no Markdown. A context line, then these uppercase sections in this order: <code>PROBLEM</code>, <code>SYSTEM</code>, <code>EVIDENCE</code>, <code>RESULT</code>, <code>WHAT I LEARNED</code>, <code>LIMITS</code>, <code>LINKS</code>. The <strong className="font-semibold">Short</strong> version is the short description plus a 3 to 4 line summary. Both come from the same single model call.</p>
          </div>

          <div className="space-y-3">
            <h3 className="font-display">What it will not claim</h3>
            <ul>
              <li><strong className="font-semibold">Evidence is real.</strong> EVIDENCE uses only numbers found in your project or that Shipnote verified itself (commit dates, release tags, how many tests are defined, a coverage report in the folder). Tests are <em>counted</em>, not run. If there are no numbers it says what was verified instead.</li>
              <li><strong className="font-semibold">&ldquo;Launched&rdquo; needs a live site.</strong> Status is <code>launched</code> and the live URL is filled in only if a public address was fetched and answered. Localhost, private addresses and unreachable sites never count. Otherwise the status is <code>active</code> and the entry says it is not deployed. To get a verified live URL, run with <code>--url https://your-site</code>.</li>
              <li><strong className="font-semibold">LIMITS is always present</strong>: what is not deployed, untested or only counted.</li>
              <li><strong className="font-semibold">Links are real or placeholders.</strong> Unknown ones become placeholders like <code>&lt;ISSUE_LINK&gt;</code>; the video is <code>&lt;VIDEO_LINK&gt;</code> until you add it. A panel above the sheet lists every placeholder and every generic gallery alt text still to fix.</li>
            </ul>
            <p>These are checked in code, not only requested in the prompt. A reply that breaks a rule is rejected and repaired once, and it is never saved if it still breaks it. The same checks apply when you rewrite a version in the dashboard.</p>
          </div>

          <div className="space-y-3">
            <h3 className="font-display">Copy, export, or save to your portfolio</h3>
            <ul>
              <li><strong className="font-semibold">Copy all</strong> copies the whole paste sheet. <strong className="font-semibold">Download Markdown</strong> and <strong className="font-semibold">Download JSON</strong> export it; the JSON uses the exact field names (<code>shortDescription</code>, <code>fullDescription</code>, <code>projectImage</code>, <code>technologies</code>, <code>seoTitle</code>, <code>gallery</code>, <code>videoUrl</code> and so on).</li>
              <li>In <Link href="/settings#portfolio">Settings, Portfolio target</Link> you can connect your own Supabase portfolio and <strong className="font-semibold">map each Shipnote field to your own column</strong>. The defaults match a Next.js and Supabase portfolio admin (<code>projects</code>, <code>project_images</code>, a public <code>media</code> bucket). Change any column, table or bucket name, or leave a field empty to skip it.</li>
              <li><strong className="font-semibold">Save as draft to my portfolio</strong> writes the entry with Published unticked, uploads the gallery images to your media bucket <em>in order</em> with their alt text, and sets the project image. It asks you to confirm first. Saving again updates the same draft.</li>
              <li><strong className="font-semibold">It never goes live and never touches a live entry.</strong> If an entry with that slug is already published, Shipnote stops and tells you; you publish by ticking Published in your own admin. Images over your size limit (5 MB by default) are skipped and listed, and a failed save removes whatever it had just created.</li>
              <li>The short version is saved under <code>your-slug-short</code>, next to the long one.</li>
            </ul>
          </div>
        </section>

        <section className="space-y-4" aria-labelledby="costs">
          <H2 id="costs">Costs</H2>
          <p>Shipnote has no fee. You pay Anthropic directly, with your own key, pay-as-you-go. A typical project costs <strong className="font-semibold">about $0.05 to $0.25</strong>: roughly $0.04 for a small app and about $0.20 for a large repository.</p>
          <ul>
            <li>Before the paid step you see the estimate, your running total for the day, and a <strong className="font-semibold">Continue?</strong> question.</li>
            <li><code>--dry-run</code> does the analysis and capture and prints the estimate for free.</li>
            <li>One AI call per project. If the project is unchanged, the cached text is reused and a run costs $0 (new screenshots are still attached). <code>--fresh</code> forces a new call.</li>
            <li><code>--max-cost</code> (default $1) stops a run before any request that could exceed it.</li>
            <li>The extra versions (three posts, short and long portfolio, three CV sets) are part of that same single call, so they cost nothing more.</li>
            <li>Rewriting one variant in the dashboard (one post, one portfolio version, one CV set) regenerates only that one and costs a cent or less. The cost is shown next to the button.</li>
          </ul>
        </section>

        <section className="space-y-4" aria-labelledby="privacy">
          <H2 id="privacy">Privacy</H2>
          <ul>
            <li><strong className="font-semibold">Your code stays on your machine.</strong> Shipnote reads it locally and never uploads your source to its servers.</li>
            <li>Selected <strong className="font-semibold">excerpts</strong> (README, package files, routes, main components, schema, recent git history) and up to four downscaled screenshots go to <strong className="font-semibold">Anthropic, on your key</strong>, to write the drafts.</li>
            <li><code>.env</code> files and anything that looks like a secret are never sent. Screenshots blur keys, emails and phone numbers.</li>
            <li>Only the results (text, screenshots, video) upload to your dashboard, and only if you ran <code>shipnote login</code>. Your key is stored encrypted and never shown again. For scheduled posts, your LinkedIn access token is stored encrypted on the server so a post can go out while you are away; it is used only to publish posts you scheduled and confirmed. Full details: <Link href="/privacy">Privacy Policy</Link>.</li>
          </ul>
        </section>

        <section className="space-y-4" aria-labelledby="troubleshooting">
          <H2 id="troubleshooting">Troubleshooting</H2>
          <div className="space-y-3">
            <Trouble id="install-timeout" title="The install times out or fails">
              <p>Shipnote installs your project's dependencies with its own package manager and gives up after 5 minutes, then offers to continue without running the app. Slow or flaky networks are the usual cause.</p>
              <ul>
                <li>Install the dependencies yourself (<code>npm install</code>, <code>pnpm install</code> or <code>yarn</code>) and run again: it skips the install when <code>node_modules</code> is current.</li>
                <li>Allow longer: <code>--install-timeout 15</code>.</li>
                <li>Or skip the local app: <code>--url https://your-app.vercel.app</code>, or <code>--no-run</code> for text only.</li>
              </ul>
            </Trouble>
            <Trouble id="no-screenshots" title="No screenshots were captured">
              <p>Shipnote warns and defaults to No at the paid step so you do not pay for a draft without images. Common causes:</p>
              <ul>
                <li>The app did not start (check the message above, or set <code>startCommand</code> and <code>port</code> in the config).</li>
                <li>No browser: install Google Chrome or run <code>npx playwright install chromium</code>.</li>
                <li>The pages need a login: add a <code>login</code> section with a demo account.</li>
                <li>The app is already deployed: use <code>--url</code>.</li>
              </ul>
            </Trouble>
            <Trouble id="wrong-url" title="It detected the wrong deployed URL">
              <p>URLs found in your README, <code>package.json</code> or <code>vercel.json</code> are shown and you are asked before one is used; example addresses such as <code>my-project.vercel.app</code> and anything inside code blocks are ignored. Answer <code>n</code> to decline, or choose the address yourself:</p>
              <CopyCommand command="npx shipnote-cli run . --url https://your-app.vercel.app" />
              <p>To run locally every time, answer No, or add <code>--no-run</code>.</p>
            </Trouble>
            <Trouble id="bad-key" title="Anthropic rejected my key, or I am out of credit">
              <ul>
                <li><strong className="font-semibold">Rejected key:</strong> run <code>shipnote key</code> to replace it, and in the dashboard add the new one in <Link href="/settings#key">Settings</Link>. Keys start with <code>sk-ant-</code>.</li>
                <li><strong className="font-semibold">Out of credit or usage limit reached:</strong> add credit at <a href="https://console.anthropic.com/settings/billing" target="_blank" rel="noreferrer">console.anthropic.com/settings/billing</a>, or raise the limit under <a href="https://console.anthropic.com/settings/limits" target="_blank" rel="noreferrer">Settings, Limits</a>. Nothing is lost: cached text is reused when you run again.</li>
                <li><strong className="font-semibold">Rate limited or overloaded:</strong> wait a minute and run again.</li>
              </ul>
            </Trouble>
            <Trouble id="linkedin" title="LinkedIn says to reconnect">
              <p>LinkedIn access expires after about 60 days, or if you revoke it. Your draft is safe. Reconnect in <Link href="/settings#linkedin">Settings</Link> (or press the Reconnect LinkedIn button that appears), then press <strong className="font-semibold">Retry now</strong> on the post. A scheduled post whose time came while access was expired is marked <em>needs reconnect</em> and waits for you; it is not lost. <strong className="font-semibold">Test without posting</strong> on a post checks the connection and uploads the media without posting anything.</p>
            </Trouble>
            <Trouble id="portfolio-not-deployed" title="My portfolio entry says it is not deployed, but it is live">
              <p>Shipnote only says &ldquo;launched&rdquo; for a live URL it fetched and that answered, so it never guesses. Run it with the address, then save again:</p>
              <CopyCommand command="npx shipnote-cli run . --url https://your-site.example.com" />
              <p>Private addresses such as <code>localhost</code> never count, and a site that is down or returns an error is not verified. You can also type the live URL into the Portfolio tab yourself once you have checked it; the status can then be set to launched.</p>
            </Trouble>
            <Trouble id="portfolio-save" title="Saving to my portfolio was refused, or an image was skipped">
              <ul>
                <li><strong className="font-semibold">&ldquo;Already published&rdquo;:</strong> a live entry already has that slug. Shipnote never changes a live entry. Change the slug in the Portfolio tab, or unpublish the old entry in your admin.</li>
                <li><strong className="font-semibold">&ldquo;Map the Slug field&rdquo;:</strong> set the Slug column in Settings so Shipnote can find an existing draft instead of creating a duplicate.</li>
                <li><strong className="font-semibold">An image was skipped:</strong> it was larger than the limit in Settings (5 MB by default) or not a PNG, JPG or WebP. The rest still upload, in order.</li>
                <li><strong className="font-semibold">An upload or table error:</strong> check the key is your portfolio project's service key and that the table and bucket names in Settings match yours. Nothing is left half-saved.</li>
              </ul>
            </Trouble>
            <Trouble id="not-linked" title="It says I am not linked, or shows a localhost dashboard">
              <p>Run <code>shipnote login</code>. The CLI prints which dashboard it is linked to at the start of every run, and warns if that is a leftover <code>localhost</code> address.</p>
              <CopyCommand command="npx shipnote-cli login --dashboard https://shipnote-flax.vercel.app" />
            </Trouble>
          </div>
          <p>Still stuck? Check <code>shipnote run --help</code>, or see the contact address on the <Link href="/privacy">Privacy Policy</Link>.</p>
        </section>
      </article>
    </div>
  );
}
