# Deploy apps/web to Vercel

The repo is a pnpm monorepo. In Vercel, set **Root Directory = `apps/web`** and enable "Include source files outside of the Root Directory" (both are already set on the `shipnote` project). `apps/web/vercel.json` does the rest: install from the repo root with `pnpm install --frozen-lockfile --filter @shipnote/web...`, then `pnpm --filter @shipnote/shared build && next build`. The root `.vercelignore` keeps `node_modules`, build output and local files out of CLI uploads.

## With the Vercel CLI
```bash
npx vercel link --yes --project shipnote      # once
npx vercel env add NAME --environment production   # for each variable below
npx vercel deploy --prod --yes
```
Deploy from the repo root so the whole workspace is uploaded. Or import the repo in the Vercel dashboard and set Root Directory to `apps/web`.

## Environment variables (Production)
| Name | Value | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` | public |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key | public by design; RLS protects data |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key | secret; server only |
| `SHIPNOTE_ENCRYPTION_KEY` | `openssl rand -base64 32` | secret; **never change it** or stored API keys and LinkedIn tokens become unreadable. Use the same value everywhere the same database is used. |
| `NEXT_PUBLIC_SITE_URL` | `https://your-domain` | no trailing slash. Build-time: redeploy after changing. Used for auth, LinkedIn redirects, metadata. |
| `LINKEDIN_CLIENT_ID` / `LINKEDIN_CLIENT_SECRET` | from the LinkedIn app | secret |
| `CRON_SECRET` | a long random value (`openssl rand -hex 32`) | secret. Vercel Cron sends it as `Authorization: Bearer ...` to `/api/cron/publish-scheduled`. Without it scheduled posts never publish. |
| `LINKEDIN_API_VERSION` | `202610` | check LinkedIn's versioning docs; old versions are sunset |
| `SHIPNOTE_MODEL` | `claude-sonnet-5-5` | optional |

There is no `ANTHROPIC_API_KEY`: users bring their own key.

## After the first deploy
1. Set `NEXT_PUBLIC_SITE_URL` to the deployed origin and redeploy.
2. Supabase, Authentication, URL Configuration: Site URL = that origin; add `https://<origin>/auth/callback` to Redirect URLs.
3. LinkedIn developer app, Auth: add `https://<origin>/api/linkedin/callback`.
4. Set the CLI default: `SHIPNOTE_DASHBOARD_URL` (users) or change `DEFAULT_DASHBOARD_URL` in `packages/agent/src/auth.ts` before publishing the CLI.
5. Supabase custom SMTP (see SETUP-SUPABASE.md): the built-in mailer is limited to a few emails per hour.

## CV PDF on Vercel
`/api/cv/pdf` renders with `playwright-core` + `@sparticuz/chromium` on Vercel (detected via `VERCEL`), and with your installed Chrome locally. `next.config.ts` externalises both packages and force-includes the compressed Chromium binaries in that route's trace. The route allows 60 seconds. If the function ever exceeds the size limit, move PDF rendering to a separate function or service.

## Scheduled LinkedIn posts: how often they are checked
`apps/web/vercel.json` calls `/api/cron/publish-scheduled` **once a day (07:00 UTC)**, because Vercel's Hobby plan rejects any cron that runs more than daily (the deploy fails with "Hobby accounts are limited to daily cron jobs"). So by default a scheduled post goes out at the next daily run after its time. For tighter timing pick one:

1. **Vercel Pro**: change the schedule in `vercel.json` to `*/15 * * * *`.
2. **Free, on any plan (Supabase pg_cron)**: run this once in the Supabase SQL editor, replacing `<CRON_SECRET>` with the value you set in Vercel:
   ```sql
   create extension if not exists pg_cron;
   create extension if not exists pg_net;
   select cron.schedule('shipnote-publish-scheduled', '*/15 * * * *', $$
     select net.http_get(
       url := 'https://shipnote-flax.vercel.app/api/cron/publish-scheduled',
       headers := jsonb_build_object('Authorization', 'Bearer <CRON_SECRET>')
     );
   $$);
   ```
   (The secret is then stored in your database's `cron.job` table, which only database admins can read.) To remove it: `select cron.unschedule('shipnote-publish-scheduled');`

After either, set `NEXT_PUBLIC_CRON_INTERVAL_MIN=15` in Vercel and redeploy, so the text in the app ("checked every 15 minutes") stays true. Keep the daily Vercel cron too if you like: running the job twice is safe, because due posts are claimed atomically.
