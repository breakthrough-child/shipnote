# shipnote-cli

Point Shipnote at a finished project. It reads the code, runs the app, captures real screenshots and a demo video, and drafts a briefing, LinkedIn post variants, a portfolio entry and a CV entry for you to review and approve in the Shipnote dashboard (https://shipnote-flax.vercel.app). Nothing is published without your confirmation.

```bash
npx shipnote-cli run .          # or: npm i -g shipnote-cli && shipnote run .
```

Needs Node 20+, `ffmpeg` on your PATH (for the demo video), and Google Chrome, Edge or Playwright's Chromium (for screenshots; if none is found it tells you exactly how to install one).

## Your own key
Shipnote runs on **your** Anthropic API key. The first `run` asks for it (input is hidden), checks it, and saves it to `~/.config/shipnote/anthropic.json` with owner-only permissions. You can also set `ANTHROPIC_API_KEY`, or manage it with `shipnote key` / `shipnote key --clear`.

## You are asked before anything is paid for
The model call is the only step that costs money. Before it, Shipnote prints the project, how many screenshots were captured, the estimated cost, your running total for the day and whether you are linked to a dashboard, then asks **Continue? [Y/n]**.
- If no screenshots were captured the default becomes **No** and it says why.
- `--yes` skips every question (needed for CI). With no way to ask (stdin closed or silent), the answer is **No**: a script never spends money by accident.
- `--dry-run` analyses and captures, prints the estimate, and makes no model call.
- If the project text is unchanged (same commit and content) the cached text is reused, new screenshots are attached, and there is no model call and no prompt. `--fresh` forces a new call.
- `--max-cost <usd>` (default 1) aborts a run before it could exceed your cap. The cost and the day's total are printed every run (and stored in `report.json`).
- **Ctrl+C** stops cleanly at any step: no model call or upload starts afterwards, the app, install and browser are killed, and nothing is half-uploaded (media goes up first, the project record last). A second Ctrl+C force-quits.

If a deployed URL is found in your README, `package.json` or `vercel.json` (placeholders such as `my-project.vercel.app` and anything inside code blocks are ignored), Shipnote prints it and asks before using it. `--url` and the config file's `url` are trusted without asking.

## Commands
| Command | What it does |
|---|---|
| `shipnote login [--dashboard <url>]` | Link the CLI to your dashboard account (opens a browser). Defaults to https://shipnote-flax.vercel.app. |
| `shipnote run [path]` | Analyse, run, capture and generate. |
| `shipnote key [--clear]` | Set, replace or remove your Anthropic key. |

`run` flags: `--repo <github-url>`, `--url <live-url>`, `--no-run`, `--no-upload`, `-y/--yes`, `--dry-run`, `--fresh`, `--max-cost`, `--token-budget`, `--max-output-tokens` (default 10000), `--install-timeout <minutes>` (default 5), `--out`, `--voice`.

Output goes to `./shipnote-output/<project>/` and, when linked, is uploaded as a draft.

## Several versions of everything, from one call
The one model call writes more than one version of each part, so you can publish more than one:
- **LinkedIn:** three separate posts (`linkedin-story.txt`, `linkedin-technical.txt`, `linkedin-short.txt`). In the dashboard each has its own editor, media, status and actions (publish now, schedule, copy). Publishing one never locks or removes the others.
- **Portfolio:** an entry in the format of a real case-study paste sheet (see below): `portfolio-long.md` (the full entry; `portfolio.md` is the same) and `portfolio-short.md` (the short description plus a 3 to 4 line summary), and `portfolio.json` with every field. Save either to your portfolio as a draft, or both.
- **CV:** three alternative bullet sets (balanced, technical, concise) in `cv-entry.json`. Pick one, or combine bullets from several, before adding the project to your master CV.
- **Briefing:** one.

Nothing extra is requested: it is the same single call (`--dry-run` shows the same estimate), and rewriting later regenerates only the one variant you ask for. The start of every run prints which dashboard you are linked to and warns if it is a leftover `localhost`.

## The portfolio entry
`portfolio-long.md` is a paste sheet: every field of a portfolio form in order (title, slug, short description, full description, project image, technologies, category, status, start and end date, live, repository, App Store and Google Play URLs, featured, published, sort order, SEO title, SEO description), then the gallery with alt text and a video link. It is **always a draft**: `featured` and `published` are false and `sortOrder` is 0. See `docs/examples/portfolio-relay.md` for the reference format.

The **full description** is plain text (no Markdown), with a context line and then these uppercase sections, in this order: `PROBLEM`, `SYSTEM`, `EVIDENCE`, `RESULT`, `WHAT I LEARNED`, `LIMITS`, `LINKS`.

**What it will not do** (checked in code, not only asked in the prompt; a reply that breaks a rule is rejected and repaired once, and never saved if it still breaks it):
- **No invented evidence.** EVIDENCE may use only numbers found in the project or in the facts below. If there are none it says what was verified instead.
- **No false "deployed".** `status` is `launched` and `liveUrl` is set **only** if a public live URL was fetched and answered (localhost, private addresses and unreachable sites never count). Otherwise the status is `active`, and the entry says plainly that it is not deployed. It never claims production use or users it cannot show.
- **LIMITS is always there**: what is not deployed, untested or only counted.
- **Links are real or placeholders.** An unknown link becomes an explicit placeholder such as `<ISSUE_LINK>`; the video is `<VIDEO_LINK>` until you have one.
- The banned-hype, emoji and hashtag checks still apply; the SEO title is at most 60 characters and the SEO description at most 160.

**Facts it gathers itself** (from the project, never from the model): first and last commit dates (the start and end dates), release tags, how many test files and test cases are *defined* (counted, not run), which CI is configured (results not checked), the line coverage in a `coverage/coverage-summary.json` if one exists, store and video links named in the README, and the result of fetching the live URL. They are stored with the project (`report.json`, `facts`).

## What it understands
- **Monorepos:** pnpm / npm / yarn / bun workspaces and Turborepo. It picks the main app (a framework app, preferably under `apps/`), reads the stack from every workspace package, discovers that app's routes, and starts it with the right filter command (e.g. `pnpm --filter @scope/web run dev`).
- **Other stacks:** Python (Django, Flask, FastAPI, Streamlit), Go, Rust and plain HTML are detected so the briefing is not wrong for them, with a sensible start command for each.
- **Installs:** uses your lockfile's package manager, skips the install when `node_modules` is already current, otherwise installs with a timeout and live progress, and if that fails offers to continue without running the app (or use `--url`).

## `shipnote.config.json` (optional, in the project root)
```json
{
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
}
```
- `captureRoutes`: the screens to photograph, in order (overrides discovery for capture only; the discovered routes still go into the report). Up to 8 are used.
- `login`: sign in before capturing so private screens can be shown. Use a **demo account only**: the file is plain text. Only `email` and `password` are required; the selectors and `waitForPath` are for forms the defaults do not match. Without a `login` section only public pages are captured.
- `url`: a deployed address to capture instead of running locally (trusted, no question asked).
- The older `routes` and `demoCredentials` keys still work.

## What leaves your machine
Selected excerpts of your project (README, package files, routes, main components, schema, recent git log) and up to four downscaled screenshots go to Anthropic with your key. `.env` files and anything that looks like a secret are never sent, and screenshots blur keys, emails and phone numbers. Results are uploaded to your Shipnote account only if you ran `shipnote login`.

## For contributors
`SHIPNOTE_MOCK_MODEL=1` replaces the model with realistic fixture output and fake usage numbers: no key, no API request, no charge. The test suite uses it (`SHIPNOTE_E2E=1 pnpm test` runs the end-to-end tests against the built CLI).

MIT licensed.
