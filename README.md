# Shipnote

Your finished work, put on record. Live at https://shipnote-flax.vercel.app. Point Shipnote at a project and it reads the code, runs the app, captures real screenshots and a demo video, then drafts a briefing, LinkedIn post variants, a portfolio entry and a CV line for you to edit and approve. Nothing is published without your confirmation, and it only ever creates LinkedIn posts (it never edits your profile).

| Landing (dark) | Dashboard (light) |
|---|---|
| ![Landing page, dark theme](docs/screenshots/landing-dark.png) | ![Dashboard, light theme](docs/screenshots/dashboard-light.png) |

More in [docs/screenshots](docs/screenshots): light and dark landing, scrolled sections, dashboard, mobile.

## Bring your own key
Shipnote never uses a shared Anthropic key. The CLI asks for yours on first run and saves it to `~/.config/shipnote` (owner-only). In the dashboard you add it under Settings; it is checked once, stored AES-256-GCM encrypted, never sent back to the browser (only the last 4 characters are shown), and used for regeneration, CV import and the voice profile. Each action shows its cost on your key. All key resolution lives in one module per side (`packages/agent/src/keys.ts`, `apps/web/lib/keyProvider.ts`), so a platform-key paid plan can be added later without touching callers.

The in-app guide (install, commands, config, costs, privacy, troubleshooting) is at `/docs`: https://shipnote-flax.vercel.app/docs

## Layout
- `packages/shared`: zod schemas, pricing and cost estimates shared by both sides
- `packages/agent`: the `shipnote-cli` npm package (command `shipnote`)
- `apps/web`: the Next.js + Supabase dashboard and landing page
- `supabase/migrations`: SQL (tables, RLS, private buckets, grants, secrets)
- `examples/sample-app`: fixture app for the end-to-end test; `examples/self-run`: Shipnote run on its own repo

## Use it
```bash
npx shipnote-cli run .             # first run asks for your Anthropic key
npm i -g shipnote-cli              # or install globally
shipnote login                     # link the CLI to your dashboard account
shipnote run ./my-project          # local folder
shipnote run --repo https://github.com/you/project
shipnote run ./my-project --url https://<your-app>.vercel.app --no-run
shipnote key                       # set, replace or --clear your key
shipnote run . --dry-run           # analyse and capture, print the estimated cost, call no model
shipnote run . --yes               # skip the questions (CI); --fresh forces new text
```
Output goes to `./shipnote-output/<project>/` (works offline) and, when logged in, is uploaded as a draft to your dashboard. See [packages/agent/README.md](packages/agent/README.md) for all flags.

Cost controls: default model `claude-sonnet-5-5` (`SHIPNOTE_MODEL` to change; `PROOFWORK_MODEL` still works as a fallback). One structured-output call per run, with the project analysis as a cached prefix; at most 4 screenshots (downscaled to 1024px) go to the model; output is capped at 8000 tokens; `--max-cost` (default $1) aborts on the worst-case estimate; `--token-budget` (default 60000); results are cached by git commit plus content. Cost is printed and stored in `report.json`. Typical: about $0.04 for a small app, about $0.20 for a large repo.

Per-project `shipnote.config.json` (the old `proofwork.config.json` is still read): `{ "startCommand", "port", "url", "routes": [], "demoCredentials": {"email","password","loginPath"} }`. Without demo credentials only public pages are captured. `.env*` files and detected secrets are never sent to the model; screenshots blur keys, emails and phone numbers.

## Develop
```bash
pnpm install        # pnpm 10 is pinned via packageManager
pnpm build && pnpm lint && pnpm typecheck && pnpm test
pnpm --filter @shipnote/web dev     # http://localhost:3000
```
1. Supabase: [SETUP-SUPABASE.md](SETUP-SUPABASE.md) (apply migrations 0001 to 0003).
2. Copy `apps/web/.env.example` to `apps/web/.env.local` and fill it in (there is no `ANTHROPIC_API_KEY`; generate `SHIPNOTE_ENCRYPTION_KEY` with `openssl rand -base64 32`).
3. LinkedIn publishing: [SETUP-LINKEDIN.md](SETUP-LINKEDIN.md). Deploy: [DEPLOY.md](DEPLOY.md).

Tests: unit tests for detectors, cost, cache, env/key handling, encryption, WCAG contrast of the palette, and a static RLS audit of the migrations. `PROOFWORK_E2E=1`/`SHIPNOTE_E2E=1` enables the sample-app capture test (needs Chrome and ffmpeg). `SHIPNOTE_RLS_LIVE=1` runs the live two-user isolation test against your Supabase project (it creates and deletes two throwaway users).

Design: "Tyrian & Gilt" tokens live in `apps/web/app/globals.css` (light and dark, system default, toggle in the header). `apps/web/scripts/screenshots.mjs` regenerates `docs/screenshots`; `apps/web/scripts/render-seal.mjs` regenerates the static seal render.
