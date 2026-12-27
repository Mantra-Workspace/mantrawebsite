begin;

create table if not exists public.freshway_settings (
  id int primary key default 1 check (id = 1),
  key_hash text,
  key_made_at timestamptz
);
insert into public.freshway_settings (id) values (1) on conflict do nothing;

create table if not exists public.freshway_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  can_control boolean not null default false,
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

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

create table if not exists public.freshway_allowed (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('game', 'user')),
  roblox_id bigint not null,
  name text not null,
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (kind, roblox_id)
);

do $$
declare t text;
begin
  foreach t in array array['freshway_settings', 'freshway_access', 'freshway_servers', 'freshway_orders', 'freshway_allowed'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

commit;
