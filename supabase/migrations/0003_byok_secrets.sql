-- Shipnote rename note: no table, column or bucket created by 0001/0002 contains the old product name,
-- so no data migration is needed. This migration only adds bring-your-own-key storage.

-- Per-user secrets (Anthropic API key), encrypted by the server (AES-256-GCM) before insert.
-- RLS enabled with NO policies and no grants to anon/authenticated: only the server (service role) can touch it,
-- so ciphertext is never reachable from a browser session.
create table if not exists public.user_secrets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  anthropic_key_enc text,
  anthropic_key_last4 text,
  updated_at timestamptz not null default now()
);
alter table public.user_secrets enable row level security;
revoke all on public.user_secrets from anon, authenticated;
grant all on public.user_secrets to service_role;

-- LinkedIn tokens are now stored encrypted ('v1:' prefix). Legacy plaintext rows are still readable by the server
-- and are re-encrypted the next time the user reconnects LinkedIn.
comment on column public.linkedin_connections.access_token is 'AES-256-GCM ciphertext (v1:iv:tag:data); legacy rows may be plaintext';
