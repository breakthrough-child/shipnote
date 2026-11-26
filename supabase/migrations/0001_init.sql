-- Shipnote schema. Every table has RLS: users only see their own rows.
create extension if not exists "pgcrypto";

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  slug text not null,
  name text not null,
  status text not null default 'draft' check (status in ('draft','approved','published')),
  report jsonb not null,
  briefing jsonb not null,
  briefing_md text not null default '',
  capture jsonb not null,
  linkedin jsonb not null,
  portfolio jsonb not null,
  cv_entry jsonb not null,
  linkedin_post_url text,
  portfolio_published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, slug)
);

create table public.master_cv (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  data jsonb not null,
  -- project ids accepted into the CV, in display order
  accepted_projects jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.voice_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  samples text[] not null default '{}',
  style_guide text not null default '',
  updated_at timestamptz not null default now()
);

create table public.portfolio_targets (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  mode text not null default 'export' check (mode in ('supabase','export')),
  -- {url, key, table, mapping: {targetColumn: sourceField}}
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- LinkedIn tokens: RLS enabled with NO policies, so only the service role (server) can read them.
create table public.linkedin_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  member_urn text not null,
  access_token text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.projects enable row level security;
alter table public.master_cv enable row level security;
alter table public.voice_profiles enable row level security;
alter table public.portfolio_targets enable row level security;
alter table public.linkedin_connections enable row level security;

create policy "own projects" on public.projects for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own cv" on public.master_cv for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own voice" on public.voice_profiles for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own portfolio target" on public.portfolio_targets for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Private storage bucket; objects live under <user_id>/<project_id>/...
insert into storage.buckets (id, name, public) values ('project-media', 'project-media', false) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('cv-uploads', 'cv-uploads', false) on conflict (id) do nothing;

create policy "own media read" on storage.objects for select using (bucket_id in ('project-media','cv-uploads') and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own media insert" on storage.objects for insert with check (bucket_id in ('project-media','cv-uploads') and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own media update" on storage.objects for update using (bucket_id in ('project-media','cv-uploads') and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own media delete" on storage.objects for delete using (bucket_id in ('project-media','cv-uploads') and (storage.foldername(name))[1] = auth.uid()::text);
