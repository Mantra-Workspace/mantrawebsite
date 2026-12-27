-- FreshWay Network: the private page at /freshway-network and the game that reports to it.
-- Run this once in the Supabase SQL editor (or ask Lovable to apply it). Safe to run again.
-- Only the website's server can read or change these tables.

begin;

create table if not exists public.freshway_settings (
  id int primary key default 1 check (id = 1),
  key_hash text,
  key_made_at timestamptz
);
insert into public.freshway_settings (id) values (1) on conflict do nothing;

-- Who may open the page besides the owner.
create table if not exists public.freshway_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  can_control boolean not null default false,
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- One row per running game server, refreshed about every 30 seconds.
create table if not exists public.freshway_servers (
  server_id text primary key,
  version int not null default 0,
  players int not null default 0,
  max_players int not null default 0,
  uptime int not null default 0,
  is_off boolean not null default false,
  devices int not null default 0,
  online int not null default 0,
  problems jsonb not null default '[]',
  seen_at timestamptz not null default now()
);
create index if not exists freshway_servers_seen_idx on public.freshway_servers(seen_at);

-- Buttons pressed on the page. Also the history.
create table if not exists public.freshway_orders (
  id uuid primary key default gen_random_uuid(),
  action text not null check (action in ('restart', 'off', 'on')),
  by_user uuid references auth.users(id) on delete set null,
  by_name text not null,
  taken_at timestamptz,
  result text,
  created_at timestamptz not null default now()
);
create index if not exists freshway_orders_created_idx on public.freshway_orders(created_at desc);

do $$
declare t text;
begin
  foreach t in array array['freshway_settings', 'freshway_access', 'freshway_servers', 'freshway_orders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

commit;
