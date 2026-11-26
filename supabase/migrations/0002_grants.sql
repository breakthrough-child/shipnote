-- Newer Supabase projects do not auto-grant privileges on tables created via SQL.
-- RLS (0001) still restricts every row to its owner; these grants only let the roles reach the tables.
grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on public.projects, public.master_cv, public.voice_profiles, public.portfolio_targets to authenticated;

-- LinkedIn tokens: server (service role) only. Signed-in users must never read them.
revoke all on public.linkedin_connections from anon, authenticated;
grant all on public.linkedin_connections to service_role;
grant all on public.projects, public.master_cv, public.voice_profiles, public.portfolio_targets to service_role;
