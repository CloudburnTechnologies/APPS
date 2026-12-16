-- TruckBroker.io: profiles + Launchpad links, with row-level security.
-- Users can read their own profile but cannot change ghl_contact_id or inbox_token (server only).

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  inbox_token text not null unique check (inbox_token ~ '^[a-km-np-z2-9]{12}$'),
  ghl_contact_id text,
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now()
);

-- Random 12-char token from the same alphabet as src/inbox.ts (no l, o, 0, 1).
create or replace function public.new_inbox_token() returns text
language plpgsql volatile as $$
declare
  alphabet constant text := 'abcdefghijkmnpqrstuvwxyz23456789';
  bytes bytea := gen_random_bytes(12);
  out text := '';
begin
  for i in 0..11 loop
    out := out || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
  end loop;
  return out;
end $$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, inbox_token) values (new.id, public.new_inbox_token())
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
drop policy if exists "read own profile" on public.profiles;
create policy "read own profile" on public.profiles for select using (auth.uid() = id);
-- No insert/update/delete policies: only the trigger and the service role write profiles.

create table if not exists public.user_platforms (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  platform_id text not null check (platform_id ~ '^[a-z0-9-]{2,60}$'),
  name text check (name is null or char_length(name) between 2 and 40),
  website text check (website is null or website ~ '^https://[^\s/@]+\.[^\s/@]+'),
  custom boolean not null default false,
  status text not null default 'not_set' check (status in ('not_set', 'forwarding', 'receiving')),
  created_at timestamptz not null default now(),
  unique (user_id, platform_id)
);

alter table public.user_platforms enable row level security;
drop policy if exists "own rows" on public.user_platforms;
create policy "own rows" on public.user_platforms for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id and status <> 'receiving');
-- 'receiving' (green dot) is set only by the inbox intake service (service role), never by the client.
