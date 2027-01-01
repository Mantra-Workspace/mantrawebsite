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

alter table public.freshway_servers
  add column if not exists device_list jsonb,
  add column if not exists list_at timestamptz,
  add column if not exists watched_at timestamptz;

alter table public.freshway_orders
  add column if not exists server_id text,
  add column if not exists target_kind text,
  add column if not exists target text,
  add column if not exists target_name text;
alter table public.freshway_orders drop constraint if exists freshway_orders_action_check;
alter table public.freshway_orders add constraint freshway_orders_action_check
  check (action in ('restart', 'off', 'on', 'fix', 'hold', 'maintenance', 'release', 'test'));
alter table public.freshway_servers add column if not exists place bigint;
alter table public.freshway_orders add column if not exists place bigint;
create index if not exists freshway_orders_server_idx on public.freshway_orders(server_id, created_at desc);

create table if not exists public.freshway_allowed (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('game', 'user')),
  roblox_id bigint not null,
  name text not null,
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (kind, roblox_id)
);

create table if not exists public.freshway_slides (
  id text primary key,
  name text not null,
  by_name text,
  updated bigint not null,
  gone boolean not null default false,
  template boolean not null default false,
  data jsonb not null default '[]',
  changed bigint not null
);
create index if not exists freshway_slides_changed_idx on public.freshway_slides(changed);

create or replace function public.freshway_keep_slides(
  p_id text, p_name text, p_by text, p_updated bigint, p_gone boolean, p_template boolean,
  p_data jsonb
) returns void language plpgsql security invoker set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('freshway_slides'));
  insert into public.freshway_slides as s (id, name, by_name, updated, gone, template, data, changed)
  values (p_id, p_name, p_by, p_updated, p_gone, p_template, p_data,
    (select coalesce(max(changed), 0) + 1 from public.freshway_slides))
  on conflict (id) do update
    set name = excluded.name, by_name = excluded.by_name, updated = excluded.updated,
        gone = excluded.gone, template = excluded.template, data = excluded.data, changed = excluded.changed
    where s.updated < excluded.updated;
end $$;
revoke all on function public.freshway_keep_slides(text, text, text, bigint, boolean, boolean, jsonb)
  from public, anon, authenticated;
grant execute on function public.freshway_keep_slides(text, text, text, bigint, boolean, boolean, jsonb)
  to service_role;

do $$
declare t text;
begin
  foreach t in array array['freshway_settings', 'freshway_access', 'freshway_servers', 'freshway_orders', 'freshway_allowed', 'freshway_slides'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

commit;
