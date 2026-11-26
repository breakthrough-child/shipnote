-- Post variants and scheduling.
--  * linkedin_posts: one row per project and LinkedIn variant (story / technical / short), each with its own text,
--    media, status and optional schedule. Publishing one never touches the others.
--  * projects.portfolio_published: which portfolio version (short / long) was published or exported, and when.
--  * claim_due_linkedin_posts(): used by the scheduled-publishing cron to take due posts atomically, so two
--    overlapping runs can never publish the same post twice.
--
-- Safe to run more than once.

create table if not exists public.linkedin_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  style text not null check (style in ('story', 'technical', 'short')),
  text text not null check (char_length(text) between 1 and 3000),
  -- the text as generated; an unedited draft follows a CLI re-run, an edited one is never overwritten
  generated_text text not null default '',
  attachments text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'publishing', 'published', 'failed', 'needs_reconnect')),
  scheduled_at timestamptz,
  -- the person's IANA timezone when they scheduled it (for display; scheduled_at is UTC)
  timezone text,
  -- set only by the server when the person confirmed the schedule in the dialog
  confirmed_at timestamptz,
  published_at timestamptz,
  post_url text,
  post_urn text,
  error text,
  error_code text,
  attempts integer not null default 0,
  locked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, style),
  constraint scheduled_needs_time_and_confirmation check (status <> 'scheduled' or (scheduled_at is not null and confirmed_at is not null))
);

create index if not exists linkedin_posts_due_idx on public.linkedin_posts (scheduled_at) where status = 'scheduled';
create index if not exists linkedin_posts_project_idx on public.linkedin_posts (project_id);

alter table public.linkedin_posts enable row level security;

drop policy if exists "own linkedin posts" on public.linkedin_posts;
create policy "own linkedin posts" on public.linkedin_posts for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Signed-in users can only READ their posts directly. Every write goes through the server (service role), which is the
-- only thing that can set status, confirmation and schedule, so a browser can never mark something confirmed or published.
revoke all on public.linkedin_posts from anon, authenticated;
grant select on public.linkedin_posts to authenticated;
grant all on public.linkedin_posts to service_role;

alter table public.projects add column if not exists portfolio_published jsonb not null default '{}'::jsonb;
comment on column public.projects.portfolio_published is '{"short": iso-timestamp, "long": iso-timestamp}: when each portfolio version was published or exported';

create or replace function public.claim_due_linkedin_posts(max_rows integer default 5)
returns setof public.linkedin_posts
language plpgsql
security definer
set search_path = public
as $$
begin
  -- A run that died mid-publish leaves the row 'publishing'. Do NOT retry it automatically: the post may already be live.
  update public.linkedin_posts
     set status = 'failed', error_code = 'INTERRUPTED', locked_at = null, updated_at = now(),
         error = 'Publishing was interrupted, so it is not known whether the post went out. Check your LinkedIn profile before retrying.'
   where status = 'publishing' and locked_at < now() - interval '20 minutes';

  return query
  update public.linkedin_posts p
     set status = 'publishing', locked_at = now(), attempts = p.attempts + 1, error = null, error_code = null, updated_at = now()
   where p.id in (
     select id from public.linkedin_posts
      where status = 'scheduled' and scheduled_at <= now() and confirmed_at is not null
      order by scheduled_at
      limit greatest(max_rows, 0)
      for update skip locked)
  returning p.*;
end
$$;

revoke all on function public.claim_due_linkedin_posts(integer) from public, anon, authenticated;
grant execute on function public.claim_due_linkedin_posts(integer) to service_role;

-- Backfill: projects created before variants existed hold ONE draft (projects.linkedin = {variants, selected, attachments})
-- and, if it was posted, a single projects.linkedin_post_url. Turn each variant into its own DRAFT row.
--
-- This deliberately does NOT mark any variant as published. The old `selected` field only recorded which tab was
-- highlighted when the draft was last saved, not which text was sent, and no posted text was stored, so SQL cannot know.
-- (An earlier version of this file guessed from `selected` and marked the wrong variant for some projects; 0005 corrects that.)
-- When such a project is opened, the app reads the text of the post from its public page, compares it with each variant by
-- content, and marks the matching one published; with no confident match it asks which version was posted.
-- Does nothing for variants that already have a row, so it is safe to re-run.
insert into public.linkedin_posts (user_id, project_id, style, text, generated_text, attachments)
select
  p.user_id,
  p.id,
  v.value ->> 'style',
  v.value ->> 'text',
  v.value ->> 'text',
  coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(p.linkedin -> 'attachments') = 'array' then p.linkedin -> 'attachments' else '[]'::jsonb end)), '{}'::text[])
from public.projects p
cross join lateral jsonb_array_elements(case when jsonb_typeof(p.linkedin -> 'variants') = 'array' then p.linkedin -> 'variants' else '[]'::jsonb end) as v(value)
where v.value ->> 'style' in ('story', 'technical', 'short')
  and char_length(coalesce(v.value ->> 'text', '')) between 1 and 3000
on conflict (project_id, style) do nothing;
