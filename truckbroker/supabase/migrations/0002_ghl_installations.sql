-- GHL Marketplace app installs: one row per sub-account (location).
-- Tokens are AES-GCM encrypted by the server (TOKEN_ENC_KEY) before they reach the database.
-- RLS on with NO policies: only the service role (server functions) can read or write.
create table if not exists public.ghl_installations (
  location_id text primary key check (location_id ~ '^[A-Za-z0-9]{6,64}$'),
  company_id text,
  access_token_enc text not null,
  refresh_token_enc text not null,
  refresh_hash text not null check (refresh_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  scopes text,
  installed_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.ghl_installations enable row level security;
revoke all on public.ghl_installations from anon, authenticated;
