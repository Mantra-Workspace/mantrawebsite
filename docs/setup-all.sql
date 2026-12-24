-- =====================================================================
-- Mantra: complete database setup (one file, safe to run again)
-- ---------------------------------------------------------------------
-- Paste this whole file into the Supabase SQL Editor and run it once.
-- It creates or updates every table, column, function, trigger, policy,
-- storage bucket and seed row the Mantra website, bot and Roblox scripts use.
-- Every statement is safe on an empty database and on a database that
-- already has some (or all) of the schema. It runs as one transaction.
-- =====================================================================
begin;

-- =====================================================================
-- Mantra v2 schema
-- ---------------------------------------------------------------------
-- Run the whole file in the Supabase SQL editor (or ask Lovable to apply it).
-- It runs as one transaction and is safe to run again.
--
-- Builds on the existing `profiles` and `workspaces` tables.
-- Every table is protected by RLS through workspace membership.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Who is acting. Supabase logins: auth.uid(). Website logins (Discord/Roblox handled by the
-- site itself) reach the database through the server's service-role key, which sends the
-- signed-in user in the x-mantra-user header. That header is only trusted on service-role
-- requests, which browsers can never make.
-- ---------------------------------------------------------------------
create or replace function public.mantra_uid() returns uuid
language plpgsql stable set search_path = public as $$
declare claims json; hdr text;
begin
  if auth.uid() is not null then return auth.uid(); end if;
  begin
    claims := nullif(current_setting('request.jwt.claims', true), '')::json;
  exception when others then claims := null;
  end;
  if coalesce(claims->>'role', '') <> 'service_role' then return null; end if;
  begin
    hdr := nullif(current_setting('request.headers', true), '')::json->>'x-mantra-user';
  exception when others then return null;
  end;
  if hdr !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return null; end if;
  return hdr::uuid;
end $$;
grant execute on function public.mantra_uid() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Base tables (normally created by Lovable). Skipped if they already exist,
-- so this file also works on a brand new Supabase project.
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  roblox_username text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;
drop policy if exists profiles_read on public.profiles;
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated using ((select public.mantra_uid()) = id);
drop policy if exists profiles_update on public.profiles;
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using ((select public.mantra_uid()) = id) with check ((select public.mantra_uid()) = id);

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  name text not null,
  discord_server_id text,
  roblox_group_id text,
  verification_enabled boolean not null default true,
  role_sync_enabled boolean not null default false,
  welcome_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.workspaces to authenticated;
grant all on public.workspaces to service_role;
alter table public.workspaces enable row level security;
create index if not exists workspaces_owner_idx on public.workspaces(owner_id);

create or replace function public.mantra_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists profiles_updated on public.profiles;
create trigger profiles_updated before update on public.profiles
  for each row execute function public.mantra_updated_at();
drop trigger if exists workspaces_updated on public.workspaces;
create trigger workspaces_updated before update on public.workspaces
  for each row execute function public.mantra_updated_at();

-- A profile row for every new account, filled from the Discord/Roblox login.
create or replace function public.mantra_create_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', new.raw_user_meta_data->>'preferred_username'),
    coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture')
  ) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists mantra_profile_signup on auth.users;
create trigger mantra_profile_signup after insert on auth.users
  for each row execute function public.mantra_create_profile();
-- Accounts created before this trigger existed.
insert into public.profiles (id, display_name, avatar_url)
select id,
  coalesce(raw_user_meta_data->>'full_name', raw_user_meta_data->>'name', raw_user_meta_data->>'preferred_username'),
  coalesce(raw_user_meta_data->>'avatar_url', raw_user_meta_data->>'picture')
from auth.users on conflict (id) do nothing;


-- ---------------------------------------------------------------------
-- Workspaces: extra configuration columns
-- ---------------------------------------------------------------------
alter table public.workspaces
  add column if not exists description text,
  add column if not exists icon_url text,
  add column if not exists plan text not null default 'free' check (plan in ('free', 'pro', 'ultra')),
  add column if not exists link_code text unique default upper(substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 10)),
  add column if not exists invite_code text unique default lower(substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 8)),
  add column if not exists roblox_group_name text,
  add column if not exists roblox_group_icon text,
  add column if not exists min_staff_rank int not null default 1,
  add column if not exists activity_quota_minutes int not null default 120,
  add column if not exists nickname_template text not null default '{roblox-name}',
  add column if not exists verified_role_id text,
  add column if not exists unverified_role_id text,
  add column if not exists welcome_channel_id text,
  add column if not exists welcome_message text not null default 'Welcome to the server, {user}! Run /verify to link your Roblox account.',
  add column if not exists log_channel_id text,
  add column if not exists session_channel_id text,
  add column if not exists discord_guild_name text,
  add column if not exists discord_guild_icon text,
  add column if not exists discord_roles jsonb not null default '[]'::jsonb,
  add column if not exists discord_channels jsonb not null default '[]'::jsonb,
  add column if not exists bot_connected_at timestamptz,
  add column if not exists game_key_hash text;

-- ---------------------------------------------------------------------
-- Membership and permissions
-- ---------------------------------------------------------------------
create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'staff' check (role in ('owner', 'admin', 'manager', 'staff')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index if not exists workspace_members_user_idx on public.workspace_members(user_id);

-- role rank: owner 4 > admin 3 > manager 2 > staff 1
create or replace function public.mantra_role_rank(r text) returns int
language sql immutable as $$
  select case r when 'owner' then 4 when 'admin' then 3 when 'manager' then 2 when 'staff' then 1 else 0 end
$$;

create or replace function public.mantra_has_role(ws uuid, min_role text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = (select public.mantra_uid())
      and public.mantra_role_rank(m.role) >= public.mantra_role_rank(min_role)
  ) or exists (
    select 1 from public.workspaces w where w.id = ws and w.owner_id = (select public.mantra_uid())
  )
$$;

-- Site roles (the people who run Mantra itself): admin > moderator > staff.
-- plpgsql so these can be created before the tables they read exist.
create or replace function public.mantra_site_role() returns text
language plpgsql stable security definer set search_path = public as $$
declare r text;
begin
  if (select public.mantra_uid()) is null then return null; end if;
  if exists (select 1 from public.platform_admins where user_id = (select public.mantra_uid())) then
    return 'admin';
  end if;
  select role into r from public.site_staff where user_id = (select public.mantra_uid());
  return r;
exception when undefined_table then
  return null;
end $$;

create or replace function public.mantra_is_site_staff() returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return public.mantra_site_role() is not null;
end $$;

create or replace function public.mantra_is_site_moderator() returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return public.mantra_site_role() in ('admin', 'moderator');
end $$;

-- Can the signed-in person see this workspace? Members, plus site moderators and admins.
create or replace function public.mantra_can_view(ws uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return public.mantra_has_role(ws, 'staff') or public.mantra_is_site_moderator();
end $$;


-- The owner becomes a member automatically.
create or replace function public.mantra_add_owner_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.workspace_members (workspace_id, user_id, role)
  values (new.id, new.owner_id, 'owner') on conflict do nothing;
  return new;
end $$;
drop trigger if exists mantra_owner_member on public.workspaces;
drop trigger if exists mantra_owner_member on public.workspaces;
create trigger mantra_owner_member after insert on public.workspaces
  for each row execute function public.mantra_add_owner_member();

-- Backfill existing workspaces.
insert into public.workspace_members (workspace_id, user_id, role)
select id, owner_id, 'owner' from public.workspaces on conflict do nothing;

-- Replace the owner-only policy: members read, admins update, owner deletes.
drop policy if exists workspace_owner on public.workspaces;
drop policy if exists workspaces_read on public.workspaces;
-- owner_id is checked directly on the row: when a workspace is created, the membership
-- row doesn't exist yet inside the same statement, so the role lookup alone would refuse it.
create policy workspaces_read on public.workspaces for select to authenticated
  using (owner_id = (select public.mantra_uid()) or public.mantra_can_view(id));
drop policy if exists workspaces_insert on public.workspaces;
create policy workspaces_insert on public.workspaces for insert to authenticated
  with check ((select public.mantra_uid()) = owner_id);
drop policy if exists workspaces_update on public.workspaces;
create policy workspaces_update on public.workspaces for update to authenticated
  using (public.mantra_has_role(id, 'admin')) with check (public.mantra_has_role(id, 'admin'));
drop policy if exists workspaces_delete on public.workspaces;
create policy workspaces_delete on public.workspaces for delete to authenticated
  using ((select public.mantra_uid()) = owner_id);

alter table public.workspace_members enable row level security;
grant select, insert, update, delete on public.workspace_members to authenticated;
grant all on public.workspace_members to service_role;
drop policy if exists members_read on public.workspace_members;
create policy members_read on public.workspace_members for select to authenticated
  using (public.mantra_can_view(workspace_id));
drop policy if exists members_manage on public.workspace_members;
create policy members_manage on public.workspace_members for all to authenticated
  using (public.mantra_has_role(workspace_id, 'admin') and role <> 'owner')
  with check (public.mantra_has_role(workspace_id, 'admin') and role <> 'owner');
drop policy if exists members_leave on public.workspace_members;
create policy members_leave on public.workspace_members for delete to authenticated
  using (user_id = (select public.mantra_uid()) and role <> 'owner');

-- Teammates can see each other's display name and avatar.
drop policy if exists profiles_teammates_read on public.profiles;
create policy profiles_teammates_read on public.profiles for select to authenticated using (
  exists (
    select 1 from public.workspace_members a
    join public.workspace_members b on a.workspace_id = b.workspace_id
    where a.user_id = (select public.mantra_uid()) and b.user_id = profiles.id
  ) or public.mantra_is_site_staff()
);

-- Join a workspace with its invite code.
create or replace function public.mantra_join_workspace(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  if (select public.mantra_uid()) is null then raise exception 'Sign in first'; end if;
  select id into ws from public.workspaces where invite_code = lower(trim(p_code));
  if ws is null then raise exception 'That invite code does not exist'; end if;
  insert into public.workspace_members (workspace_id, user_id, role)
  values (ws, (select public.mantra_uid()), 'staff') on conflict do nothing;
  return ws;
end $$;

-- Rotate the codes (admins only).
create or replace function public.mantra_rotate_invite(ws uuid) returns text
language plpgsql security definer set search_path = public as $$
declare code text := lower(substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 8));
begin
  if not public.mantra_has_role(ws, 'admin') then raise exception 'Not allowed'; end if;
  update public.workspaces set invite_code = code where id = ws;
  return code;
end $$;

-- Game key for the Roblox activity script. Only the hash is stored; the key is shown once.
create or replace function public.mantra_rotate_game_key(ws uuid) returns text
language plpgsql security definer set search_path = public as $$
declare k text := 'mk_' || encode(extensions.gen_random_bytes(24), 'hex');
begin
  if not public.mantra_has_role(ws, 'admin') then raise exception 'Not allowed'; end if;
  update public.workspaces set game_key_hash = encode(extensions.digest(k, 'sha256'), 'hex') where id = ws;
  return k;
end $$;

-- ---------------------------------------------------------------------
-- Global verification (Discord <-> Roblox), like Bloxlink
-- ---------------------------------------------------------------------
create table if not exists public.verified_accounts (
  discord_id text primary key,
  roblox_user_id bigint not null,
  roblox_username text not null,
  user_id uuid references auth.users(id) on delete set null,
  method text not null default 'oauth' check (method in ('oauth', 'code')),
  verified_at timestamptz not null default now()
);
create index if not exists verified_accounts_roblox_idx on public.verified_accounts(roblox_user_id);
alter table public.verified_accounts enable row level security;
grant select on public.verified_accounts to authenticated;
grant all on public.verified_accounts to service_role;
drop policy if exists verified_self on public.verified_accounts;
create policy verified_self on public.verified_accounts for select to authenticated
  using (user_id = (select public.mantra_uid()));

-- Link the signed-in user's Discord and Roblox identities.
create or replace function public.mantra_verify_self() returns public.verified_accounts
language plpgsql security definer set search_path = public, auth as $$
declare d text; r text; rname text; rec public.verified_accounts;
begin
  select provider_id into d from auth.identities
    where user_id = (select public.mantra_uid()) and provider = 'discord' limit 1;
  select provider_id,
         coalesce(identity_data->>'preferred_username', identity_data->>'nickname', identity_data->>'name')
    into r, rname
    from auth.identities
    where user_id = (select public.mantra_uid()) and provider in ('custom:roblox', 'roblox') limit 1;
  if d is null or r is null then raise exception 'Link both your Discord and Roblox accounts first'; end if;
  insert into public.verified_accounts (discord_id, roblox_user_id, roblox_username, user_id, method, verified_at)
  values (d, r::bigint, coalesce(rname, 'Unknown'), (select public.mantra_uid()), 'oauth', now())
  on conflict (discord_id) do update set roblox_user_id = excluded.roblox_user_id,
    roblox_username = excluded.roblox_username, user_id = excluded.user_id, method = 'oauth', verified_at = now()
  returning * into rec;
  return rec;
end $$;

-- ---------------------------------------------------------------------
-- Staff roster (synced from the Roblox group)
-- ---------------------------------------------------------------------
create table if not exists public.staff_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  roblox_user_id bigint not null,
  roblox_username text not null,
  display_name text,
  rank_number int not null default 0,
  rank_name text not null default 'Member',
  status text not null default 'active' check (status in ('active', 'loa', 'suspended', 'inactive')),
  notes text,
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (workspace_id, roblox_user_id)
);

-- In-game activity, written by the Roblox script through mantra_log_activity.
create table if not exists public.activity_logs (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  roblox_user_id bigint not null,
  roblox_username text not null,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  minutes int generated always as (greatest(0, (extract(epoch from (ended_at - started_at)) / 60)::int)) stored,
  source text not null default 'game'
);
create index if not exists activity_logs_ws_time_idx on public.activity_logs(workspace_id, started_at desc);

create or replace function public.mantra_log_activity(
  p_key text, p_roblox_user_id bigint, p_username text, p_started timestamptz, p_ended timestamptz
) returns boolean
language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  select id into ws from public.workspaces
    where game_key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex');
  if ws is null then raise exception 'Invalid game key'; end if;
  if p_ended <= p_started or p_ended - p_started > interval '24 hours' then return false; end if;
  insert into public.activity_logs (workspace_id, roblox_user_id, roblox_username, started_at, ended_at)
  values (ws, p_roblox_user_id, left(p_username, 40), p_started, p_ended);
  return true;
end $$;
grant execute on function public.mantra_log_activity(text, bigint, text, timestamptz, timestamptz) to anon, authenticated;

-- Scheduled sessions: trainings, shifts, interviews...
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null,
  kind text not null default 'training' check (kind in ('training', 'shift', 'interview', 'meeting', 'event')),
  starts_at timestamptz not null,
  duration_minutes int not null default 60,
  host_name text,
  description text,
  status text not null default 'scheduled' check (status in ('scheduled', 'live', 'completed', 'cancelled')),
  announced boolean not null default false,
  created_by uuid default public.mantra_uid(),
  created_at timestamptz not null default now()
);
create index if not exists sessions_ws_time_idx on public.sessions(workspace_id, starts_at);

-- Notices / leave of absence.
create table if not exists public.notices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  member_name text not null,
  reason text not null,
  starts_on date not null,
  ends_on date not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  created_by uuid default public.mantra_uid(),
  reviewed_by uuid,
  created_at timestamptz not null default now()
);

-- Promotions, demotions, warnings, strikes...
create table if not exists public.staff_actions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  target_name text not null,
  target_roblox_id bigint,
  kind text not null check (kind in ('promotion', 'demotion', 'warning', 'strike', 'suspension', 'termination', 'note')),
  reason text not null,
  from_rank text,
  to_rank text,
  created_by uuid default public.mantra_uid(),
  created_by_name text,
  created_at timestamptz not null default now()
);

-- Team wall.
create table if not exists public.wall_posts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  author_id uuid default public.mantra_uid(),
  author_name text not null,
  content text not null check (char_length(content) between 1 and 2000),
  pinned boolean not null default false,
  created_at timestamptz not null default now()
);

-- Handbooks and guides.
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null,
  category text not null default 'General',
  content text not null default '',
  updated_by uuid default public.mantra_uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Roblox rank -> Discord role bindings.
create table if not exists public.role_binds (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  min_rank int not null,
  max_rank int not null,
  discord_role_id text not null,
  discord_role_name text,
  created_at timestamptz not null default now(),
  check (min_rank between 0 and 255 and max_rank between min_rank and 255)
);

-- Work queued for the Discord bot from the dashboard.
create table if not exists public.bot_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind in ('sync_all', 'announce_session', 'refresh_guild')),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed')),
  result text,
  created_by uuid default public.mantra_uid(),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists bot_jobs_pending_idx on public.bot_jobs(status, created_at) where status = 'pending';


-- ---------------------------------------------------------------------
-- Alt locks, moderation and support
-- ---------------------------------------------------------------------
alter table public.workspaces
  add column if not exists alt_lock_enabled boolean not null default false,
  add column if not exists alt_min_discord_days int not null default 7,
  add column if not exists alt_min_roblox_days int not null default 30,
  add column if not exists alt_require_verified boolean not null default false,
  add column if not exists alt_action text not null default 'kick',
  add column if not exists alt_quarantine_role_id text;
alter table public.workspaces drop constraint if exists workspaces_alt_action_check;
alter table public.workspaces add constraint workspaces_alt_action_check check (alt_action in ('kick', 'quarantine'));

-- Moderation case log (warns, timeouts, kicks, bans, alt-lock actions).
create table if not exists public.mod_cases (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind in ('warn', 'timeout', 'kick', 'ban', 'unban', 'note', 'alt_lock')),
  target_name text not null,
  target_discord_id text,
  target_roblox_id bigint,
  reason text not null,
  duration_minutes int,
  moderator_name text,
  source text not null default 'discord' check (source in ('discord', 'dashboard', 'auto')),
  created_at timestamptz not null default now()
);
create index if not exists mod_cases_ws_idx on public.mod_cases(workspace_id, created_at desc);
create index if not exists mod_cases_target_idx on public.mod_cases(workspace_id, target_discord_id);

-- Support moved to the website (see "Website support" below); these workspace tables are retired.
drop table if exists public.ticket_messages;
drop table if exists public.tickets;

-- New job the dashboard can queue for the bot (managers and up).
alter table public.bot_jobs drop constraint if exists bot_jobs_kind_check;
alter table public.bot_jobs add constraint bot_jobs_kind_check
  check (kind in ('sync_all', 'announce_session', 'refresh_guild', 'mod_action', 'announce_post',
    'rank_roles', 'sync_commands', 'reverse_case', 'sync_staff', 'workspace_roles', 'import_roles',
    'staff_of_week'));

-- ---------------------------------------------------------------------
-- RLS for workspace-scoped tables
-- read: any member. write: per table minimum role.
-- ---------------------------------------------------------------------
do $$
declare t text; w text;
begin
  for t, w in values
    ('staff_members', 'manager'), ('activity_logs', 'admin'), ('sessions', 'manager'),
    ('staff_actions', 'manager'), ('documents', 'manager'), ('role_binds', 'admin'), ('bot_jobs', 'manager'),
    ('mod_cases', 'manager')
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.mantra_can_view(workspace_id))', t || '_read', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.mantra_has_role(workspace_id, %L)) with check (public.mantra_has_role(workspace_id, %L))', t || '_write', t, w, w);
  end loop;
end $$;

-- Notices: any member can file one; managers review.
alter table public.notices enable row level security;
grant select, insert, update, delete on public.notices to authenticated;
grant all on public.notices to service_role;
drop policy if exists notices_read on public.notices;
create policy notices_read on public.notices for select to authenticated using (public.mantra_can_view(workspace_id));
drop policy if exists notices_insert on public.notices;
create policy notices_insert on public.notices for insert to authenticated
  with check (public.mantra_has_role(workspace_id, 'staff') and status = 'pending');
drop policy if exists notices_review on public.notices;
create policy notices_review on public.notices for update to authenticated
  using (public.mantra_has_role(workspace_id, 'manager')) with check (public.mantra_has_role(workspace_id, 'manager'));
drop policy if exists notices_delete on public.notices;
create policy notices_delete on public.notices for delete to authenticated
  using (public.mantra_has_role(workspace_id, 'manager') or created_by = (select public.mantra_uid()));

-- Wall: members post; authors or managers remove.
alter table public.wall_posts enable row level security;
grant select, insert, update, delete on public.wall_posts to authenticated;
grant all on public.wall_posts to service_role;
drop policy if exists wall_read on public.wall_posts;
create policy wall_read on public.wall_posts for select to authenticated using (public.mantra_can_view(workspace_id));
drop policy if exists wall_insert on public.wall_posts;
create policy wall_insert on public.wall_posts for insert to authenticated
  with check (public.mantra_has_role(workspace_id, 'staff') and author_id = (select public.mantra_uid()));
drop policy if exists wall_update on public.wall_posts;
create policy wall_update on public.wall_posts for update to authenticated
  using (public.mantra_has_role(workspace_id, 'manager')) with check (public.mantra_has_role(workspace_id, 'manager'));
drop policy if exists wall_delete on public.wall_posts;
create policy wall_delete on public.wall_posts for delete to authenticated
  using (author_id = (select public.mantra_uid()) or public.mantra_has_role(workspace_id, 'manager'));

-- ---------------------------------------------------------------------
-- Platform admins (people who run the Mantra website itself)
-- The first admin claims the site on /setup (optionally protected by MANTRA_SETUP_KEY).
-- Admins can promote other existing accounts from /admin.
-- Every admin function re-checks admin status inside the database.
-- ---------------------------------------------------------------------
create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
grant select on public.platform_admins to authenticated;
grant all on public.platform_admins to service_role;

create or replace function public.mantra_is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = (select public.mantra_uid()))
$$;
drop policy if exists platform_admins_read on public.platform_admins;
create policy platform_admins_read on public.platform_admins for select to authenticated
  using (public.mantra_is_platform_admin());

-- The first admin is created from the website's one-time /setup page.
-- Claiming runs only through the server (service role), never from the browser,
-- and only works while no admin exists yet.
drop trigger if exists mantra_first_admin on auth.users;
drop function if exists public.mantra_first_admin();

create or replace function public.mantra_admin_exists() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins)
$$;

create or replace function public.mantra_claim_first_admin(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  lock table public.platform_admins in share row exclusive mode;
  if exists (select 1 from public.platform_admins) then return false; end if;
  insert into public.platform_admins (user_id) values (p_user);
  return true;
end $$;

-- Site-wide settings. Only non-secret values live here (no tokens or client secrets).
create table if not exists public.site_settings (
  id int primary key default 1 check (id = 1),
  discord_client_id text,
  bot_last_seen timestamptz,
  setup_dismissed_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.site_settings (id) values (1) on conflict do nothing;
alter table public.site_settings enable row level security;
grant select on public.site_settings to anon, authenticated;
grant all on public.site_settings to service_role;
drop policy if exists site_settings_read on public.site_settings;
create policy site_settings_read on public.site_settings for select to anon, authenticated using (true);

create or replace function public.mantra_admin_update_settings(p_discord_client_id text, p_dismiss boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.mantra_is_platform_admin() then raise exception 'Not allowed'; end if;
  if p_discord_client_id is not null and p_discord_client_id !~ '^\d{17,20}$' then
    raise exception 'The client ID should be 17 to 20 digits';
  end if;
  update public.site_settings set
    discord_client_id = coalesce(p_discord_client_id, discord_client_id),
    setup_dismissed_at = case when p_dismiss then now() else setup_dismissed_at end,
    updated_at = now()
  where id = 1;
end $$;

create or replace function public.mantra_admin_overview() returns json
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.mantra_is_platform_admin() then raise exception 'Not allowed'; end if;
  return json_build_object(
    'users', (select count(*) from auth.users),
    'workspaces', (select count(*) from public.workspaces),
    'verified', (select count(*) from public.verified_accounts),
    'bots', (select count(*) from public.workspaces where bot_connected_at is not null),
    'activity_minutes_7d', (select coalesce(sum(minutes), 0) from public.activity_logs where started_at > now() - interval '7 days'),
    'admins', (select count(*) from public.platform_admins),
    'open_tickets', (select count(*) from public.support_tickets where status <> 'closed'),
    'mod_cases_7d', (select count(*) from public.mod_cases where created_at > now() - interval '7 days')
  );
end $$;

drop function if exists public.mantra_admin_users(text);
create or replace function public.mantra_admin_users(p_search text default '')
returns table (id uuid, display_name text, avatar_url text, providers text[], created_at timestamptz, last_sign_in_at timestamptz, is_admin boolean)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.mantra_is_platform_admin() then raise exception 'Not allowed'; end if;
  return query
    select u.id, p.display_name, p.avatar_url,
      array(select distinct i.provider::text from auth.identities i where i.user_id = u.id),
      u.created_at, u.last_sign_in_at,
      exists (select 1 from public.platform_admins a where a.user_id = u.id)
    from auth.users u left join public.profiles p on p.id = u.id
    where coalesce(p_search, '') = '' or p.display_name ilike '%' || p_search || '%' or u.id::text = p_search
    order by u.created_at desc limit 200;
end $$;

drop function if exists public.mantra_admin_workspaces(text);
create or replace function public.mantra_admin_workspaces(p_search text default '')
returns table (id uuid, name text, plan text, roblox_group_name text, owner_name text, members bigint, bot_connected_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.mantra_is_platform_admin() then raise exception 'Not allowed'; end if;
  return query
    select w.id, w.name, w.plan, w.roblox_group_name, p.display_name,
      (select count(*) from public.workspace_members m where m.workspace_id = w.id),
      w.bot_connected_at, w.created_at
    from public.workspaces w left join public.profiles p on p.id = w.owner_id
    where coalesce(p_search, '') = '' or w.name ilike '%' || p_search || '%'
    order by w.created_at desc limit 200;
end $$;

create or replace function public.mantra_admin_set_admin(p_user uuid, p_admin boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.mantra_is_platform_admin() then raise exception 'Not allowed'; end if;
  if p_user = (select public.mantra_uid()) and not p_admin then raise exception 'You cannot remove your own admin access'; end if;
  if p_admin then
    insert into public.platform_admins (user_id, added_by) values (p_user, (select public.mantra_uid())) on conflict do nothing;
  else
    delete from public.platform_admins where user_id = p_user;
  end if;
end $$;

create or replace function public.mantra_admin_set_plan(p_workspace uuid, p_plan text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.mantra_is_platform_admin() then raise exception 'Not allowed'; end if;
  update public.workspaces set plan = p_plan where id = p_workspace;
end $$;

create or replace function public.mantra_admin_delete_workspace(p_workspace uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.mantra_is_platform_admin() then raise exception 'Not allowed'; end if;
  delete from public.workspaces where id = p_workspace;
end $$;



-- =====================================================================
-- Site team, plans, flags, announcements, API and custom bots
-- =====================================================================

-- ---------------------------------------------------------------------
-- Site staff and moderators (admins live in platform_admins)
-- ---------------------------------------------------------------------
create table if not exists public.site_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('moderator', 'staff')),
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.site_staff enable row level security;
grant select on public.site_staff to authenticated;
grant all on public.site_staff to service_role;
drop policy if exists site_staff_read on public.site_staff;
create policy site_staff_read on public.site_staff for select to authenticated
  using (user_id = (select public.mantra_uid()) or public.mantra_is_site_staff());

create or replace function public.mantra_admin_set_site_role(p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.mantra_is_platform_admin() then raise exception 'Not allowed'; end if;
  if p_user = (select public.mantra_uid()) and coalesce(p_role, 'none') <> 'admin' then
    raise exception 'You cannot change your own role';
  end if;
  if p_role = 'admin' then
    insert into public.platform_admins (user_id, added_by) values (p_user, (select public.mantra_uid())) on conflict do nothing;
    delete from public.site_staff where user_id = p_user;
  elsif p_role in ('moderator', 'staff') then
    delete from public.platform_admins where user_id = p_user;
    insert into public.site_staff (user_id, role, added_by) values (p_user, p_role, (select public.mantra_uid()))
      on conflict (user_id) do update set role = excluded.role;
  else
    delete from public.platform_admins where user_id = p_user;
    delete from public.site_staff where user_id = p_user;
  end if;
end $$;

-- The accounts list now shows site roles and can be searched by Roblox username too.
drop function if exists public.mantra_admin_users(text);
create or replace function public.mantra_admin_users(p_search text default '')
returns table (id uuid, display_name text, avatar_url text, roblox_username text, providers text[],
               created_at timestamptz, last_sign_in_at timestamptz, site_role text)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.mantra_is_site_moderator() then raise exception 'Not allowed'; end if;
  return query
    select u.id, p.display_name, p.avatar_url, v.roblox_username,
      array(select distinct i.provider::text from auth.identities i where i.user_id = u.id),
      u.created_at, u.last_sign_in_at,
      case when exists (select 1 from public.platform_admins a where a.user_id = u.id) then 'admin'
           else (select s.role from public.site_staff s where s.user_id = u.id) end
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join lateral (select va.roblox_username from public.verified_accounts va where va.user_id = u.id limit 1) v on true
    where coalesce(p_search, '') = ''
       or p.display_name ilike '%' || p_search || '%'
       or v.roblox_username ilike '%' || p_search || '%'
       or u.id::text = p_search
    order by u.created_at desc limit 200;
end $$;

-- Site staff can see the overview; moderators can browse workspaces.
create or replace function public.mantra_admin_overview() returns json
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.mantra_is_site_staff() then raise exception 'Not allowed'; end if;
  return json_build_object(
    'users', (select count(*) from auth.users),
    'workspaces', (select count(*) from public.workspaces),
    'verified', (select count(*) from public.verified_accounts),
    'bots', (select count(*) from public.workspaces where bot_connected_at is not null),
    'activity_minutes_7d', (select coalesce(sum(minutes), 0) from public.activity_logs where started_at > now() - interval '7 days'),
    'admins', (select count(*) from public.platform_admins),
    'open_tickets', (select count(*) from public.support_tickets where status <> 'closed'),
    'mod_cases_7d', (select count(*) from public.mod_cases where created_at > now() - interval '7 days'),
    'open_flags', (select count(*) from public.flags where status = 'open' and scope = 'site'),
    'pending_requests', (select count(*) from public.feature_requests where status = 'submitted')
  );
end $$;

drop function if exists public.mantra_admin_workspaces(text);
create or replace function public.mantra_admin_workspaces(p_search text default '')
returns table (id uuid, name text, plan text, roblox_group_name text, owner_name text, members bigint,
               bot_connected_at timestamptz, created_at timestamptz, suspended_at timestamptz,
               member_limit_override int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.mantra_is_site_moderator() then raise exception 'Not allowed'; end if;
  return query
    select w.id, w.name, w.plan, w.roblox_group_name, p.display_name,
      (select count(*) from public.workspace_members m where m.workspace_id = w.id),
      w.bot_connected_at, w.created_at, w.suspended_at, w.member_limit_override
    from public.workspaces w left join public.profiles p on p.id = w.owner_id
    where coalesce(p_search, '') = '' or w.name ilike '%' || p_search || '%'
    order by w.created_at desc limit 200;
end $$;

-- ---------------------------------------------------------------------
-- Plans and limits (editable from the admin portal)
-- ---------------------------------------------------------------------
create table if not exists public.plan_limits (
  plan text primary key check (plan in ('free', 'pro', 'ultra')),
  max_workspaces int,          -- null = unlimited
  max_members int,             -- per workspace, null = unlimited
  api_requests_per_day int not null default 500,
  custom_invite boolean not null default false,
  auto_flag boolean not null default false,
  auto_docs boolean not null default false,
  custom_bot_token boolean not null default false,
  feature_requests boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.plan_limits (plan, max_workspaces, max_members, api_requests_per_day, custom_invite, auto_flag, auto_docs, custom_bot_token, feature_requests) values
  ('free', 5, 5, 500, false, false, false, false, false),
  ('pro', 15, 20, 5000, true, true, true, true, false),
  ('ultra', null, null, 50000, true, true, true, true, true)
on conflict (plan) do nothing;
alter table public.plan_limits enable row level security;
grant select on public.plan_limits to anon, authenticated;
grant all on public.plan_limits to service_role;
drop policy if exists plan_limits_read on public.plan_limits;
create policy plan_limits_read on public.plan_limits for select to anon, authenticated using (true);

alter table public.profiles add column if not exists workspace_limit_override int;
alter table public.workspaces
  add column if not exists member_limit_override int,
  add column if not exists suspended_at timestamptz,
  add column if not exists suspended_reason text,
  add column if not exists auto_flag_enabled boolean not null default false,
  add column if not exists flag_words text[] not null default '{}';

create or replace function public.mantra_plan_has(ws uuid, feature text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare ok boolean;
begin
  execute format('select l.%I from public.plan_limits l join public.workspaces w on w.plan = l.plan where w.id = $1', feature)
    into ok using ws;
  return coalesce(ok, false);
end $$;

create or replace function public.mantra_workspace_limit(u uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare o int; best text;
begin
  select workspace_limit_override into o from public.profiles where id = u;
  if o is not null then return o; end if;
  select case when bool_or(plan = 'ultra') then 'ultra' when bool_or(plan = 'pro') then 'pro' else 'free' end
    into best from public.workspaces where owner_id = u;
  return (select max_workspaces from public.plan_limits where plan = coalesce(best, 'free'));
end $$;

create or replace function public.mantra_member_limit(ws uuid) returns int
language plpgsql stable security definer set search_path = public as $$
begin
  return coalesce(
    (select member_limit_override from public.workspaces where id = ws),
    (select l.max_members from public.plan_limits l join public.workspaces w on w.plan = l.plan where w.id = ws)
  );
end $$;

create or replace function public.mantra_check_workspace_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int;
begin
  lim := public.mantra_workspace_limit(new.owner_id);
  if lim is not null and (select count(*) from public.workspaces where owner_id = new.owner_id) >= lim then
    raise exception 'You can have up to % workspaces on your plan. Ask in Support if you need more.', lim;
  end if;
  return new;
end $$;
drop trigger if exists mantra_workspace_limit on public.workspaces;
create trigger mantra_workspace_limit before insert on public.workspaces
  for each row execute function public.mantra_check_workspace_limit();

-- Joining checks the member limit and suspensions.
create or replace function public.mantra_join_workspace(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare ws uuid; lim int; suspended timestamptz;
begin
  if (select public.mantra_uid()) is null then raise exception 'Sign in first'; end if;
  select id, suspended_at into ws, suspended from public.workspaces where invite_code = lower(trim(p_code));
  if ws is null then raise exception 'That invite code does not exist'; end if;
  if suspended is not null then raise exception 'This workspace is suspended'; end if;
  if exists (select 1 from public.workspace_members where workspace_id = ws and user_id = (select public.mantra_uid())) then
    return ws;
  end if;
  lim := public.mantra_member_limit(ws);
  if lim is not null and (select count(*) from public.workspace_members where workspace_id = ws) >= lim then
    raise exception 'This workspace is full (% people). The owner can upgrade or ask Mantra for more.', lim;
  end if;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, (select public.mantra_uid()), 'staff');
  return ws;
end $$;

-- Pro and Ultra: pick your own invite code.
create or replace function public.mantra_set_invite_code(ws uuid, p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare code text := lower(trim(p_code));
begin
  if not public.mantra_has_role(ws, 'admin') then raise exception 'Not allowed'; end if;
  if not public.mantra_plan_has(ws, 'custom_invite') then raise exception 'Custom invite codes are part of Pro and Ultra'; end if;
  if code !~ '^[a-z0-9-]{4,24}$' then raise exception 'Use 4 to 24 letters, numbers or dashes'; end if;
  if exists (select 1 from public.workspaces where invite_code = code and id <> ws) then raise exception 'That code is taken'; end if;
  update public.workspaces set invite_code = code where id = ws;
  return code;
end $$;

-- Admin controls for plans and limits.
create or replace function public.mantra_admin_update_plan_limits(p_plan text, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.mantra_is_platform_admin() then raise exception 'Not allowed'; end if;
  update public.plan_limits set
    max_workspaces = case when p ? 'max_workspaces' then (p->>'max_workspaces')::int else max_workspaces end,
    max_members = case when p ? 'max_members' then (p->>'max_members')::int else max_members end,
    api_requests_per_day = coalesce((p->>'api_requests_per_day')::int, api_requests_per_day),
    custom_invite = coalesce((p->>'custom_invite')::boolean, custom_invite),
    auto_flag = coalesce((p->>'auto_flag')::boolean, auto_flag),
    auto_docs = coalesce((p->>'auto_docs')::boolean, auto_docs),
    custom_bot_token = coalesce((p->>'custom_bot_token')::boolean, custom_bot_token),
    feature_requests = coalesce((p->>'feature_requests')::boolean, feature_requests),
    updated_at = now()
  where plan = p_plan;
end $$;

create or replace function public.mantra_admin_set_workspace_limit(p_user uuid, p_limit int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.mantra_is_platform_admin() then raise exception 'Not allowed'; end if;
  update public.profiles set workspace_limit_override = p_limit where id = p_user;
end $$;

create or replace function public.mantra_admin_set_member_limit(p_workspace uuid, p_limit int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.mantra_is_platform_admin() then raise exception 'Not allowed'; end if;
  update public.workspaces set member_limit_override = p_limit where id = p_workspace;
end $$;

-- Moderators can suspend and restore workspaces.
create or replace function public.mantra_mod_suspend_workspace(p_workspace uuid, p_suspend boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.mantra_is_site_moderator() then raise exception 'Not allowed'; end if;
  update public.workspaces
    set suspended_at = case when p_suspend then now() else null end,
        suspended_reason = case when p_suspend then left(p_reason, 500) else null end
  where id = p_workspace;
end $$;

-- ---------------------------------------------------------------------
-- Flags: things that need a human to look at them.
-- scope 'workspace' = the workspace's own managers review it.
-- scope 'site'      = Mantra moderators review it in the web moderation portal.
-- ---------------------------------------------------------------------
create table if not exists public.flags (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity,
  workspace_id uuid references public.workspaces(id) on delete cascade,
  scope text not null default 'workspace' check (scope in ('workspace', 'site')),
  source text not null default 'auto' check (source in ('auto', 'report')),
  kind text not null,
  target_id text,
  target_label text not null,
  reason text not null,
  severity text not null default 'medium' check (severity in ('low', 'medium', 'high')),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  reported_by uuid default public.mantra_uid() references auth.users(id) on delete set null,
  resolved_by uuid references auth.users(id) on delete set null,
  resolution_note text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists flags_scope_idx on public.flags(scope, status, created_at desc);
create index if not exists flags_ws_idx on public.flags(workspace_id, status, created_at desc);
alter table public.flags enable row level security;
grant select, insert, update on public.flags to authenticated;
grant all on public.flags to service_role;
drop policy if exists flags_read on public.flags;
create policy flags_read on public.flags for select to authenticated using (
  (scope = 'workspace' and public.mantra_has_role(workspace_id, 'manager'))
  or public.mantra_is_site_moderator()
  or reported_by = (select public.mantra_uid())
);
drop policy if exists flags_report on public.flags;
create policy flags_report on public.flags for insert to authenticated with check (
  source = 'report' and reported_by = (select public.mantra_uid()) and status = 'open'
);
drop policy if exists flags_review on public.flags;
create policy flags_review on public.flags for update to authenticated using (
  (scope = 'workspace' and public.mantra_has_role(workspace_id, 'manager')) or public.mantra_is_site_moderator()
) with check (
  (scope = 'workspace' and public.mantra_has_role(workspace_id, 'manager')) or public.mantra_is_site_moderator()
);

-- Auto flag (Pro): scam links and the workspace's own words in wall posts and documents.
create or replace function public.mantra_auto_flag_text() returns trigger
language plpgsql security definer set search_path = public as $$
declare ws public.workspaces; body text; hit text;
  defaults text[] := array['free robux', 'robux generator', 'roblosecurity', 'nitro giveaway', 'discord nitro free', 'grabify', 'iplogger'];
begin
  select * into ws from public.workspaces where id = new.workspace_id;
  if ws.id is null or not ws.auto_flag_enabled or not public.mantra_plan_has(ws.id, 'auto_flag') then return new; end if;
  body := lower(coalesce(new.content, ''));
  if tg_table_name = 'documents' then body := lower(coalesce(new.title, '')) || ' ' || body; end if;
  select w into hit from unnest(defaults || coalesce(ws.flag_words, '{}')) w
    where length(trim(w)) > 1 and position(lower(trim(w)) in body) > 0 limit 1;
  if hit is not null then
    insert into public.flags (workspace_id, scope, source, kind, target_id, target_label, reason, severity, reported_by)
    values (ws.id, 'workspace', 'auto', case when tg_table_name = 'documents' then 'document' else 'wall_post' end,
      new.id::text,
      case when tg_table_name = 'documents' then 'Document: ' || left(new.title, 80) else 'Wall post by ' || coalesce(new.author_name, 'someone') end,
      'Contains "' || hit || '"', 'medium', null);
  end if;
  return new;
end $$;
drop trigger if exists mantra_flag_wall on public.wall_posts;
create trigger mantra_flag_wall after insert or update of content on public.wall_posts
  for each row execute function public.mantra_auto_flag_text();
drop trigger if exists mantra_flag_docs on public.documents;
create trigger mantra_flag_docs after insert or update of content, title on public.documents
  for each row execute function public.mantra_auto_flag_text();

-- Auto flag (Pro): one moderator banning or kicking a lot of people in a short time.
create or replace function public.mantra_auto_flag_mass_action() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if new.kind not in ('ban', 'kick') or new.moderator_name is null then return new; end if;
  if not exists (select 1 from public.workspaces where id = new.workspace_id and auto_flag_enabled)
     or not public.mantra_plan_has(new.workspace_id, 'auto_flag') then return new; end if;
  select count(*) into n from public.mod_cases
    where workspace_id = new.workspace_id and moderator_name = new.moderator_name
      and kind in ('ban', 'kick') and created_at > now() - interval '10 minutes';
  if n = 5 then
    insert into public.flags (workspace_id, scope, source, kind, target_label, reason, severity, reported_by)
    values (new.workspace_id, 'workspace', 'auto', 'mass_action', 'Moderator ' || new.moderator_name,
      '5 bans or kicks in 10 minutes', 'high', null);
  end if;
  return new;
end $$;
drop trigger if exists mantra_flag_mass on public.mod_cases;
create trigger mantra_flag_mass after insert on public.mod_cases
  for each row execute function public.mantra_auto_flag_mass_action();

-- Report tickets in Support Central also land in the web moderation queue.
create or replace function public.mantra_flag_report_ticket() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.topic = 'report' then
    insert into public.flags (scope, source, kind, target_id, target_label, reason, severity, reported_by)
    values ('site', 'report', 'ticket', new.id::text, 'Support ticket #' || new.number, new.subject, 'medium', new.user_id);
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Announcements
-- ---------------------------------------------------------------------
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 120),
  body text not null check (char_length(body) between 1 and 5000),
  author_id uuid default public.mantra_uid() references auth.users(id) on delete set null,
  author_name text,
  author_avatar_url text,
  pinned boolean not null default false,
  require_ack boolean not null default false,
  posted_to_discord boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists announcements_ws_idx on public.announcements(workspace_id, created_at desc);
create table if not exists public.announcement_reads (
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  user_id uuid not null default public.mantra_uid() references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);
alter table public.announcement_reads enable row level security;
grant select, insert on public.announcement_reads to authenticated;
grant all on public.announcement_reads to service_role;
drop policy if exists announcement_reads_read on public.announcement_reads;
create policy announcement_reads_read on public.announcement_reads for select to authenticated using (
  user_id = (select public.mantra_uid()) or exists (
    select 1 from public.announcements a where a.id = announcement_id and public.mantra_has_role(a.workspace_id, 'manager'))
);
drop policy if exists announcement_reads_insert on public.announcement_reads;
create policy announcement_reads_insert on public.announcement_reads for insert to authenticated with check (
  user_id = (select public.mantra_uid()) and exists (
    select 1 from public.announcements a where a.id = announcement_id and public.mantra_has_role(a.workspace_id, 'staff'))
);

-- Site-wide notices shown on the dashboard, managed by admins.
create table if not exists public.site_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null default '',
  tone text not null default 'info' check (tone in ('info', 'warning', 'success')),
  active boolean not null default true,
  created_by uuid default public.mantra_uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.site_announcements enable row level security;
grant select on public.site_announcements to anon, authenticated;
grant insert, update, delete on public.site_announcements to authenticated;
grant all on public.site_announcements to service_role;
drop policy if exists site_announcements_read on public.site_announcements;
create policy site_announcements_read on public.site_announcements for select to anon, authenticated
  using (active or public.mantra_is_platform_admin());
drop policy if exists site_announcements_write on public.site_announcements;
create policy site_announcements_write on public.site_announcements for all to authenticated
  using (public.mantra_is_platform_admin()) with check (public.mantra_is_platform_admin());

-- ---------------------------------------------------------------------
-- Public API keys (per workspace). Only a hash of the key is stored.
-- ---------------------------------------------------------------------
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  prefix text not null,
  key_hash text not null unique,
  created_by uuid default public.mantra_uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
alter table public.api_keys enable row level security;
grant select (id, workspace_id, name, prefix, created_at, last_used_at, revoked_at) on public.api_keys to authenticated;
grant update (revoked_at) on public.api_keys to authenticated;
grant all on public.api_keys to service_role;
drop policy if exists api_keys_read on public.api_keys;
create policy api_keys_read on public.api_keys for select to authenticated using (public.mantra_has_role(workspace_id, 'admin'));
drop policy if exists api_keys_revoke on public.api_keys;
create policy api_keys_revoke on public.api_keys for update to authenticated
  using (public.mantra_has_role(workspace_id, 'admin')) with check (public.mantra_has_role(workspace_id, 'admin'));

create or replace function public.mantra_create_api_key(ws uuid, p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare k text := 'mk_live_' || encode(extensions.gen_random_bytes(24), 'hex');
begin
  if not public.mantra_has_role(ws, 'admin') then raise exception 'Not allowed'; end if;
  if (select count(*) from public.api_keys where workspace_id = ws and revoked_at is null) >= 10 then
    raise exception 'Revoke an old key first (10 max)';
  end if;
  insert into public.api_keys (workspace_id, name, prefix, key_hash)
  values (ws, left(trim(p_name), 60), left(k, 16), encode(extensions.digest(k, 'sha256'), 'hex'));
  return k;
end $$;

create table if not exists public.api_usage (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  day date not null default current_date,
  count int not null default 0,
  primary key (workspace_id, day)
);
alter table public.api_usage enable row level security;
grant select on public.api_usage to authenticated;
grant all on public.api_usage to service_role;
drop policy if exists api_usage_read on public.api_usage;
create policy api_usage_read on public.api_usage for select to authenticated using (public.mantra_has_role(workspace_id, 'admin'));

-- Called by the website's API server only (service role): checks a key and counts the request.
create or replace function public.mantra_api_check(p_key text) returns json
language plpgsql security definer set search_path = public as $$
declare k public.api_keys; w public.workspaces; lim int; used int;
begin
  select * into k from public.api_keys where key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex') and revoked_at is null;
  if k.id is null then return json_build_object('ok', false, 'error', 'invalid_key'); end if;
  select * into w from public.workspaces where id = k.workspace_id;
  if w.suspended_at is not null then return json_build_object('ok', false, 'error', 'workspace_suspended'); end if;
  select api_requests_per_day into lim from public.plan_limits where plan = w.plan;
  insert into public.api_usage (workspace_id, day, count) values (w.id, current_date, 1)
    on conflict (workspace_id, day) do update set count = public.api_usage.count + 1
    returning count into used;
  update public.api_keys set last_used_at = now() where id = k.id;
  if used > lim then
    return json_build_object('ok', false, 'error', 'rate_limited', 'limit', lim, 'used', used);
  end if;
  return json_build_object('ok', true, 'workspace_id', w.id, 'plan', w.plan, 'limit', lim, 'used', used);
end $$;

-- ---------------------------------------------------------------------
-- Custom bot tokens (Pro and Ultra). The token is encrypted by the website server
-- with MANTRA_TOKEN_KEY before it reaches the database; browsers can never read it.
-- ---------------------------------------------------------------------
create table if not exists public.bot_tokens (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  application_id text,
  token_cipher text not null,
  token_hint text,
  status text not null default 'pending' check (status in ('pending', 'online', 'error', 'off')),
  status_message text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.bot_tokens enable row level security;
grant select (workspace_id, application_id, token_hint, status, status_message, updated_at) on public.bot_tokens to authenticated;
grant all on public.bot_tokens to service_role;
drop policy if exists bot_tokens_read on public.bot_tokens;
create policy bot_tokens_read on public.bot_tokens for select to authenticated using (public.mantra_has_role(workspace_id, 'admin'));

-- ---------------------------------------------------------------------
-- Feature requests (Ultra): workspaces ask for something custom, admins decide.
-- ---------------------------------------------------------------------
create table if not exists public.feature_requests (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 120),
  details text not null check (char_length(details) between 10 and 4000),
  kind text not null default 'website' check (kind in ('website', 'bot')),
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'declined', 'building', 'shipped')),
  admin_note text,
  created_by uuid default public.mantra_uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.feature_requests enable row level security;
grant select, insert, update on public.feature_requests to authenticated;
grant all on public.feature_requests to service_role;
drop policy if exists feature_requests_read on public.feature_requests;
create policy feature_requests_read on public.feature_requests for select to authenticated
  using (public.mantra_can_view(workspace_id) or public.mantra_is_site_staff());
drop policy if exists feature_requests_insert on public.feature_requests;
create policy feature_requests_insert on public.feature_requests for insert to authenticated with check (
  public.mantra_has_role(workspace_id, 'admin') and public.mantra_plan_has(workspace_id, 'feature_requests') and status = 'submitted'
);
drop policy if exists feature_requests_review on public.feature_requests;
create policy feature_requests_review on public.feature_requests for update to authenticated
  using (public.mantra_is_platform_admin()) with check (public.mantra_is_platform_admin());

alter table public.announcements enable row level security;
grant select, insert, update, delete on public.announcements to authenticated;
grant all on public.announcements to service_role;
drop policy if exists announcements_read on public.announcements;
create policy announcements_read on public.announcements for select to authenticated
  using (public.mantra_can_view(workspace_id));
drop policy if exists announcements_write on public.announcements;
create policy announcements_write on public.announcements for all to authenticated
  using (public.mantra_has_role(workspace_id, 'manager')) with check (public.mantra_has_role(workspace_id, 'manager'));

-- The bot can post announcements to Discord.
alter table public.bot_jobs drop constraint if exists bot_jobs_kind_check;
alter table public.bot_jobs add constraint bot_jobs_kind_check
  check (kind in ('sync_all', 'announce_session', 'refresh_guild', 'mod_action', 'announce_post',
    'rank_roles', 'sync_commands', 'reverse_case', 'sync_staff', 'workspace_roles', 'import_roles',
    'staff_of_week'));
alter table public.workspaces add column if not exists announce_channel_id text;

-- ---------------------------------------------------------------------
-- Website support (Support Central)
-- Anyone with an account can open a ticket. They see only their own tickets;
-- site admins see and answer all of them from the admin portal.
-- ---------------------------------------------------------------------
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity,
  user_id uuid not null default public.mantra_uid() references auth.users(id) on delete cascade,
  opener_name text not null,
  opener_avatar_url text,
  topic text not null default 'general' check (topic in ('account', 'workspace', 'bot', 'report', 'billing', 'general')),
  subject text not null check (char_length(subject) between 2 and 120),
  status text not null default 'open' check (status in ('open', 'answered', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists support_tickets_user_idx on public.support_tickets(user_id, updated_at desc);
create index if not exists support_tickets_status_idx on public.support_tickets(status, updated_at desc);

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  author_id uuid default public.mantra_uid() references auth.users(id) on delete set null,
  author_name text not null,
  author_avatar_url text,
  from_staff boolean not null default false,
  content text not null check (char_length(content) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists support_messages_ticket_idx on public.support_messages(ticket_id, created_at);

alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;
grant select, insert, update on public.support_tickets to authenticated;
grant select, insert on public.support_messages to authenticated;
grant all on public.support_tickets, public.support_messages to service_role;

drop policy if exists support_tickets_read on public.support_tickets;
create policy support_tickets_read on public.support_tickets for select to authenticated
  using (user_id = (select public.mantra_uid()) or public.mantra_is_site_staff());
drop policy if exists support_tickets_insert on public.support_tickets;
create policy support_tickets_insert on public.support_tickets for insert to authenticated
  with check (user_id = (select public.mantra_uid()) and status = 'open');
drop policy if exists support_tickets_update on public.support_tickets;
create policy support_tickets_update on public.support_tickets for update to authenticated
  using (user_id = (select public.mantra_uid()) or public.mantra_is_site_staff())
  with check (user_id = (select public.mantra_uid()) or public.mantra_is_site_staff());

drop policy if exists support_messages_read on public.support_messages;
create policy support_messages_read on public.support_messages for select to authenticated using (
  exists (select 1 from public.support_tickets t where t.id = ticket_id
          and (t.user_id = (select public.mantra_uid()) or public.mantra_is_site_staff()))
);
drop policy if exists support_messages_insert on public.support_messages;
create policy support_messages_insert on public.support_messages for insert to authenticated with check (
  author_id = (select public.mantra_uid()) and (
    -- the person who opened the ticket, writing as themselves
    (from_staff = false and exists (select 1 from public.support_tickets t
       where t.id = ticket_id and t.user_id = (select public.mantra_uid()) and t.status <> 'closed'))
    -- or a site admin, writing as staff
    or (from_staff = true and public.mantra_is_site_staff())
  )
);

-- Report tickets also go to the web moderation queue.
drop trigger if exists mantra_flag_report on public.support_tickets;
create trigger mantra_flag_report after insert on public.support_tickets
  for each row execute function public.mantra_flag_report_ticket();

-- Execute grants
grant execute on function public.mantra_is_platform_admin() to authenticated;
grant execute on function public.mantra_admin_overview() to authenticated;
grant execute on function public.mantra_admin_users(text) to authenticated;
grant execute on function public.mantra_admin_workspaces(text) to authenticated;
grant execute on function public.mantra_admin_set_admin(uuid, boolean) to authenticated;
grant execute on function public.mantra_admin_set_plan(uuid, text) to authenticated;
grant execute on function public.mantra_admin_delete_workspace(uuid) to authenticated;
-- Functions are executable by PUBLIC by default. Only signed-in users may call them,
-- except the activity endpoint the Roblox game uses. Each function checks permissions itself.
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;
revoke execute on function public.mantra_claim_first_admin(uuid) from authenticated;
-- Only the website server checks API keys.
revoke execute on function public.mantra_api_check(text) from authenticated;
grant execute on function public.mantra_admin_exists() to anon;
revoke execute on function public.mantra_add_owner_member() from authenticated;
revoke execute on function public.mantra_create_profile() from authenticated;
grant execute on function public.mantra_log_activity(text, bigint, text, timestamptz, timestamptz) to anon;
revoke execute on function public.mantra_add_owner_member() from public, anon, authenticated;
grant execute on function public.mantra_join_workspace(text) to authenticated;
grant execute on function public.mantra_rotate_invite(uuid) to authenticated;
grant execute on function public.mantra_rotate_game_key(uuid) to authenticated;
grant execute on function public.mantra_verify_self() to authenticated;


-- ---------------------------------------------------------------------
-- Points quota: 1 minute in game = 3 points, 1 counted Discord message = 3 points.
-- quota_mode picks what counts: game, discord or both.
-- The bot counts at most one message per person per minute, so spam earns nothing extra.
-- ---------------------------------------------------------------------
alter table public.workspaces
  add column if not exists quota_mode text not null default 'game',
  add column if not exists quota_points int not null default 360;
alter table public.workspaces drop constraint if exists workspaces_quota_mode_check;
alter table public.workspaces add constraint workspaces_quota_mode_check check (quota_mode in ('game', 'discord', 'both'));

create table if not exists public.message_activity (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  discord_id text not null,
  day date not null,
  roblox_user_id bigint,
  roblox_username text,
  messages int not null default 0,
  primary key (workspace_id, discord_id, day)
);
create index if not exists message_activity_ws_day_idx on public.message_activity(workspace_id, day desc);
alter table public.message_activity enable row level security;
grant select on public.message_activity to authenticated;
grant all on public.message_activity to service_role;
drop policy if exists message_activity_read on public.message_activity;
create policy message_activity_read on public.message_activity for select to authenticated
  using (public.mantra_can_view(workspace_id));

-- Bot only: adds counted messages in one call. rows: [{workspace_id, discord_id, roblox_user_id, roblox_username, messages}]
create or replace function public.mantra_add_messages(rows jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.message_activity as m (workspace_id, discord_id, day, roblox_user_id, roblox_username, messages)
  select (r->>'workspace_id')::uuid, r->>'discord_id', (now() at time zone 'utc')::date,
         nullif(r->>'roblox_user_id', '')::bigint, r->>'roblox_username', least(greatest((r->>'messages')::int, 0), 60)
  from jsonb_array_elements(rows) r
  on conflict (workspace_id, discord_id, day) do update
    set messages = least(m.messages + excluded.messages, 1440),
        roblox_user_id = coalesce(excluded.roblox_user_id, m.roblox_user_id),
        roblox_username = coalesce(excluded.roblox_username, m.roblox_username);
end $$;
revoke all on function public.mantra_add_messages(jsonb) from public, anon, authenticated;
grant execute on function public.mantra_add_messages(jsonb) to service_role;


-- ---------------------------------------------------------------------
-- Rank roles: one Discord role per Roblox group rank, named and coloured from the dashboard.
-- The bot creates them (or rewrites roles that already have the name), binds each one to its
-- rank and keeps them in rank order.
-- ---------------------------------------------------------------------
create table if not exists public.rank_roles (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  roblox_rank int not null check (roblox_rank between 0 and 255),
  roblox_role_name text,
  name text not null check (char_length(name) between 1 and 100),
  color int not null default 0 check (color between 0 and 16777215),
  hoist boolean not null default false,
  enabled boolean not null default true,
  discord_role_id text,
  created_by_mantra boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, roblox_rank)
);
alter table public.rank_roles enable row level security;
grant select, insert, update, delete on public.rank_roles to authenticated;
grant all on public.rank_roles to service_role;
drop policy if exists rank_roles_read on public.rank_roles;
create policy rank_roles_read on public.rank_roles for select to authenticated
  using (public.mantra_can_view(workspace_id));
drop policy if exists rank_roles_write on public.rank_roles;
create policy rank_roles_write on public.rank_roles for all to authenticated
  using (public.mantra_has_role(workspace_id, 'admin')) with check (public.mantra_has_role(workspace_id, 'admin'));

alter table public.bot_jobs drop constraint if exists bot_jobs_kind_check;
alter table public.bot_jobs add constraint bot_jobs_kind_check
  check (kind in ('sync_all', 'announce_session', 'refresh_guild', 'mod_action', 'announce_post',
    'rank_roles', 'sync_commands', 'reverse_case', 'sync_staff', 'workspace_roles', 'import_roles',
    'staff_of_week'));


-- ---------------------------------------------------------------------
-- Site controls (admin portal → Site): maintenance mode, sign-up and workspace switches,
-- plan prices and the official Mantra workspace (the Mantra Discord server + Roblox group).
-- ---------------------------------------------------------------------
alter table public.site_settings
  add column if not exists maintenance_mode boolean not null default false,
  add column if not exists maintenance_message text not null default 'Mantra is getting an update. We''ll be back shortly.',
  add column if not exists signups_enabled boolean not null default true,
  add column if not exists workspace_creation_enabled boolean not null default true,
  add column if not exists official_workspace_id uuid references public.workspaces(id) on delete set null,
  add column if not exists pro_price text not null default '$1.99',
  add column if not exists ultra_price text not null default '$4.99';

-- ---------------------------------------------------------------------
-- The Mantra team, shown on /mantra ("Meet the team behind Mantra"). Admins edit it.
-- ---------------------------------------------------------------------
create table if not exists public.site_team (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  role text not null check (char_length(role) between 1 and 60),
  bio text check (char_length(bio) <= 300),
  avatar_url text,
  roblox_username text,
  link text,
  is_founder boolean not null default false,
  position int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.site_team enable row level security;
grant select on public.site_team to anon, authenticated;
grant all on public.site_team to service_role;
drop policy if exists site_team_read on public.site_team;
create policy site_team_read on public.site_team for select to anon, authenticated using (true);
drop policy if exists site_team_write on public.site_team;
create policy site_team_write on public.site_team for all to authenticated
  using (public.mantra_is_platform_admin()) with check (public.mantra_is_platform_admin());

-- ---------------------------------------------------------------------
-- Editable legal pages (/privacy and /terms). Empty body = the built-in text is shown.
-- ---------------------------------------------------------------------
create table if not exists public.site_pages (
  slug text primary key check (slug in ('privacy', 'terms')),
  title text not null,
  body text not null default '',
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.site_pages enable row level security;
grant select on public.site_pages to anon, authenticated;
grant all on public.site_pages to service_role;
drop policy if exists site_pages_read on public.site_pages;
create policy site_pages_read on public.site_pages for select to anon, authenticated using (true);
drop policy if exists site_pages_write on public.site_pages;
create policy site_pages_write on public.site_pages for all to authenticated
  using (public.mantra_is_platform_admin()) with check (public.mantra_is_platform_admin());

-- ---------------------------------------------------------------------
-- Inbox: personal notifications for every account.
-- ---------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'info',
  title text not null,
  body text,
  link text,
  workspace_id uuid references public.workspaces(id) on delete cascade,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications(user_id, created_at desc);
alter table public.notifications enable row level security;
grant select, update, delete on public.notifications to authenticated;
grant all on public.notifications to service_role;
drop policy if exists notifications_own on public.notifications;
create policy notifications_own on public.notifications for all to authenticated
  using (user_id = (select public.mantra_uid())) with check (user_id = (select public.mantra_uid()));

-- Support replies from the Mantra team.
create or replace function public.mantra_notify_support_reply() returns trigger
language plpgsql security definer set search_path = public as $$
declare t public.support_tickets;
begin
  if not new.from_staff then return new; end if;
  select * into t from public.support_tickets where id = new.ticket_id;
  if t.id is null then return new; end if;
  insert into public.notifications (user_id, kind, title, body, link)
  values (t.user_id, 'support', 'Support replied to ticket #' || t.number, left(new.content, 200), '/support');
  return new;
end $$;
drop trigger if exists mantra_notify_support on public.support_messages;
create trigger mantra_notify_support after insert on public.support_messages
  for each row execute function public.mantra_notify_support_reply();

-- New workspace announcements reach every member except the author.
create or replace function public.mantra_notify_announcement() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (user_id, kind, title, body, link, workspace_id)
  select m.user_id, 'announcement', new.title, left(new.body, 200),
         '/w/' || new.workspace_id || '/announcements', new.workspace_id
  from public.workspace_members m
  where m.workspace_id = new.workspace_id and m.user_id is distinct from new.author_id;
  return new;
end $$;
drop trigger if exists mantra_notify_announcement on public.announcements;
create trigger mantra_notify_announcement after insert on public.announcements
  for each row execute function public.mantra_notify_announcement();

-- Leave requests: tell the person when a manager approves or denies it.
create or replace function public.mantra_notify_notice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = old.status or new.created_by is null or new.status = 'pending' then return new; end if;
  insert into public.notifications (user_id, kind, title, body, link, workspace_id)
  values (new.created_by, 'notice', 'Your leave request was ' || new.status,
          new.starts_on || ' to ' || new.ends_on, '/w/' || new.workspace_id || '/notices', new.workspace_id);
  return new;
end $$;
drop trigger if exists mantra_notify_notice on public.notices;
create trigger mantra_notify_notice after update of status on public.notices
  for each row execute function public.mantra_notify_notice();

-- Promotions, warnings and other staff actions reach the person if their Roblox account is linked.
create or replace function public.mantra_notify_staff_action() returns trigger
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if new.target_roblox_id is null then return new; end if;
  select user_id into uid from public.verified_accounts
    where roblox_user_id = new.target_roblox_id and user_id is not null limit 1;
  if uid is null then return new; end if;
  insert into public.notifications (user_id, kind, title, body, link, workspace_id)
  values (uid, 'action',
          case new.kind when 'promotion' then 'You were promoted' || coalesce(' to ' || new.to_rank, '')
                        when 'demotion' then 'You were demoted' || coalesce(' to ' || new.to_rank, '')
                        else 'New ' || new.kind || ' on your record' end,
          left(new.reason, 200), '/w/' || new.workspace_id, new.workspace_id);
  return new;
end $$;
drop trigger if exists mantra_notify_action on public.staff_actions;
create trigger mantra_notify_action after insert on public.staff_actions
  for each row execute function public.mantra_notify_staff_action();

revoke execute on function public.mantra_notify_support_reply() from public, anon, authenticated;
revoke execute on function public.mantra_notify_announcement() from public, anon, authenticated;
revoke execute on function public.mantra_notify_notice() from public, anon, authenticated;
revoke execute on function public.mantra_notify_staff_action() from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- Bot moderation commands are opt-in per workspace (managers switch them on).
-- Workspaces can be Roblox only, Discord only or both: the Roblox group is optional.
-- ---------------------------------------------------------------------
alter table public.workspaces add column if not exists moderation_commands_enabled boolean not null default false;
alter table public.workspaces alter column roblox_group_id drop not null;


-- ---------------------------------------------------------------------
-- Workspace pictures. Admins upload one; it shows only after the Mantra team approves it.
-- Files live in the public "workspace-icons" storage bucket and are written by the server only.
-- ---------------------------------------------------------------------
alter table public.workspaces
  add column if not exists pending_icon_url text,
  add column if not exists icon_status text not null default 'none',
  add column if not exists icon_review_note text,
  add column if not exists icon_submitted_at timestamptz;
alter table public.workspaces drop constraint if exists workspaces_icon_status_check;
alter table public.workspaces add constraint workspaces_icon_status_check
  check (icon_status in ('none', 'pending', 'approved', 'rejected'));
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('workspace-icons', 'workspace-icons', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 1048576,
  allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];


-- ---------------------------------------------------------------------
-- Discord servers. A workspace has one main server (workspaces.discord_server_id, linked with
-- the link code). Extra servers can only join as departments, with the separate department
-- code, and a server can belong to one workspace at a time.
-- ---------------------------------------------------------------------
alter table public.workspaces
  add column if not exists department_code text unique default upper('D' || substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 9));
update public.workspaces set department_code = upper('D' || substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 9))
  where department_code is null;

create table if not exists public.workspace_servers (
  guild_id text primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null default 'department' check (kind in ('main', 'department')),
  name text,
  icon_url text,
  member_count int,
  linked_at timestamptz not null default now()
);
create index if not exists workspace_servers_ws_idx on public.workspace_servers(workspace_id);
alter table public.workspace_servers enable row level security;
grant select, delete on public.workspace_servers to authenticated;
grant all on public.workspace_servers to service_role;
drop policy if exists workspace_servers_read on public.workspace_servers;
create policy workspace_servers_read on public.workspace_servers for select to authenticated
  using (public.mantra_can_view(workspace_id));
drop policy if exists workspace_servers_unlink on public.workspace_servers;
create policy workspace_servers_unlink on public.workspace_servers for delete to authenticated
  using (public.mantra_has_role(workspace_id, 'admin'));

-- Main servers that were linked before this table existed.
insert into public.workspace_servers (guild_id, workspace_id, kind, name, icon_url)
select discord_server_id, id, 'main', discord_guild_name, discord_guild_icon
from public.workspaces
where discord_server_id is not null and bot_connected_at is not null
on conflict (guild_id) do nothing;


-- ---------------------------------------------------------------------
-- Team page entries belong to real accounts: name and picture come from the account.
-- ---------------------------------------------------------------------
alter table public.site_team add column if not exists user_id uuid references auth.users(id) on delete cascade;
create unique index if not exists site_team_user_idx on public.site_team(user_id) where user_id is not null;


-- ---------------------------------------------------------------------
-- Notifications: styles for messages from the Mantra team, and push to phones and browsers.
-- The bot sends push notifications (it holds the private key); the website only stores
-- each device's subscription.
-- ---------------------------------------------------------------------
alter table public.notifications
  add column if not exists style text not null default 'info',
  add column if not exists sender text,
  add column if not exists pushed_at timestamptz;
alter table public.notifications drop constraint if exists notifications_style_check;
alter table public.notifications add constraint notifications_style_check
  check (style in ('info', 'update', 'warning', 'success'));
create index if not exists notifications_unpushed_idx on public.notifications(created_at) where pushed_at is null;

create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
grant select, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;
drop policy if exists push_subscriptions_own on public.push_subscriptions;
create policy push_subscriptions_own on public.push_subscriptions for all to authenticated
  using (user_id = (select public.mantra_uid())) with check (user_id = (select public.mantra_uid()));

alter table public.site_settings add column if not exists push_public_key text;


-- ---------------------------------------------------------------------
-- Workspace connections to other apps (Trello for now). The secret part (API key and
-- token) is encrypted by the website with MANTRA_TOKEN_KEY; only the server can read it.
-- ---------------------------------------------------------------------
create table if not exists public.workspace_integrations (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null check (provider in ('trello')),
  secret_cipher text not null,
  config jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, provider)
);
alter table public.workspace_integrations enable row level security;
revoke all on public.workspace_integrations from anon, authenticated;
grant all on public.workspace_integrations to service_role;


-- ---------------------------------------------------------------------
-- Account plans. Admins set a plan per person; every workspace they own follows it, and new
-- workspaces they create start on it. Workspace limits come from the account plan.
-- ---------------------------------------------------------------------
alter table public.profiles add column if not exists plan text not null default 'free';
alter table public.profiles drop constraint if exists profiles_plan_check;
alter table public.profiles add constraint profiles_plan_check check (plan ~ '^[a-z0-9-]{2,24}$');

create or replace function public.mantra_workspace_limit(u uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare o int; p text;
begin
  select workspace_limit_override, plan into o, p from public.profiles where id = u;
  if o is not null then return o; end if;
  return (select max_workspaces from public.plan_limits where plan = coalesce(p, 'free'));
end $$;

create or replace function public.mantra_workspace_plan_from_owner() returns trigger
language plpgsql security definer set search_path = public as $$
declare p text;
begin
  select plan into p from public.profiles where id = new.owner_id;
  if p is not null and new.plan = 'free' then new.plan := p; end if;
  return new;
end $$;
drop trigger if exists mantra_workspace_plan on public.workspaces;
create trigger mantra_workspace_plan before insert on public.workspaces
  for each row execute function public.mantra_workspace_plan_from_owner();
revoke execute on function public.mantra_workspace_plan_from_owner() from public, anon, authenticated;

-- =====================================================================
-- v3: custom plans, new prices, rank access, invite links, session slots,
-- command rules and logs, custom commands, account PINs.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Plans are rows, not a fixed list. Admins can add custom plans (for one group, a deal, a
-- partner). Every plan has a base tier (free, pro or ultra) that decides tier-gated extras
-- like API endpoints; its own limits and switches decide everything else.
-- The pricing page reads this table, so changes in the admin portal show up everywhere.
-- ---------------------------------------------------------------------
alter table public.plan_limits drop constraint if exists plan_limits_plan_check;
alter table public.plan_limits add constraint plan_limits_plan_check check (plan ~ '^[a-z0-9-]{2,24}$');
alter table public.plan_limits
  add column if not exists name text,
  add column if not exists price text,
  add column if not exists tagline text,
  add column if not exists base_tier text not null default 'free',
  add column if not exists is_public boolean not null default true,
  add column if not exists sort int not null default 100,
  add column if not exists highlights text[] not null default '{}',
  add column if not exists session_reminders boolean not null default false,
  add column if not exists slot_claims boolean not null default false,
  add column if not exists leaderboard boolean not null default false,
  add column if not exists custom_commands boolean not null default false,
  add column if not exists quota_reports boolean not null default false,
  add column if not exists max_custom_commands int not null default 0;
alter table public.plan_limits drop constraint if exists plan_limits_base_tier_check;
alter table public.plan_limits add constraint plan_limits_base_tier_check
  check (base_tier in ('free', 'pro', 'ultra'));

update public.plan_limits set name = coalesce(name, 'Free'), price = coalesce(price, '$0'),
  base_tier = 'free', sort = 0,
  tagline = coalesce(tagline, 'Everything a small team needs to run a group.')
  where plan = 'free';
update public.plan_limits set name = coalesce(name, 'Pro'), base_tier = 'pro', sort = 10,
  price = case when price is null or price in ('', '$1.99') then '$4.99' else price end,
  tagline = coalesce(tagline, 'For established groups with a bigger staff team.'),
  session_reminders = true, slot_claims = true, leaderboard = true
  where plan = 'pro';
update public.plan_limits set name = coalesce(name, 'Ultra'), base_tier = 'ultra', sort = 20,
  price = case when price is null or price in ('', '$4.99') then '$8.99' else price end,
  tagline = coalesce(tagline, 'For the biggest communities on Roblox.'),
  session_reminders = true, slot_claims = true, leaderboard = true, custom_commands = true,
  quota_reports = true, max_custom_commands = greatest(max_custom_commands, 25)
  where plan = 'ultra';

-- Prices used to live in site_settings; keep those in step for anything still reading them.
alter table public.site_settings alter column pro_price set default '$4.99';
alter table public.site_settings alter column ultra_price set default '$8.99';
update public.site_settings set pro_price = '$4.99' where pro_price = '$1.99';
update public.site_settings set ultra_price = '$8.99' where ultra_price = '$4.99';

-- Workspaces and accounts can be on any plan that exists.
alter table public.workspaces drop constraint if exists workspaces_plan_check;
alter table public.workspaces add constraint workspaces_plan_check check (plan ~ '^[a-z0-9-]{2,24}$');
alter table public.profiles drop constraint if exists profiles_plan_check;
alter table public.profiles add constraint profiles_plan_check check (plan ~ '^[a-z0-9-]{2,24}$');

-- free 0, pro 1, ultra 2, from the plan's base tier.
create or replace function public.mantra_plan_tier(p text) returns int
language sql stable security definer set search_path = public as $$
  select case coalesce((select base_tier from public.plan_limits where plan = p), p)
    when 'ultra' then 2 when 'pro' then 1 else 0 end
$$;

-- ---------------------------------------------------------------------
-- Rank access: which Roblox ranks may join the workspace and what they can do.
-- rank_access = { "<rank>": { "role": "none|staff|manager|admin", "perms": { "<perm>": bool } } }
-- join_min_rank: 0 lets anyone with the invite in; 1+ needs that group rank or higher.
-- ---------------------------------------------------------------------
alter table public.workspaces
  add column if not exists rank_access jsonb not null default '{}'::jsonb,
  add column if not exists join_min_rank int not null default 0,
  add column if not exists session_types jsonb not null default '[
    {"name":"Training","color":"blue","slots":[{"name":"Co-host","count":1},{"name":"Helper","count":2}]},
    {"name":"Shift","color":"green","slots":[{"name":"Co-host","count":1},{"name":"Helper","count":3}]},
    {"name":"Interview","color":"violet","slots":[{"name":"Interviewer","count":1}]},
    {"name":"Meeting","color":"amber","slots":[]},
    {"name":"Event","color":"red","slots":[{"name":"Helper","count":4}]}
  ]'::jsonb,
  add column if not exists session_reminder_minutes int not null default 15,
  add column if not exists command_rules jsonb not null default '{}'::jsonb,
  add column if not exists command_log_enabled boolean not null default true,
  add column if not exists command_log_channel_id text,
  add column if not exists quota_report_enabled boolean not null default false,
  add column if not exists quota_report_channel_id text,
  add column if not exists quota_report_sent_at timestamptz;
alter table public.workspaces drop constraint if exists workspaces_join_min_rank_check;
alter table public.workspaces add constraint workspaces_join_min_rank_check
  check (join_min_rank between 0 and 255);

alter table public.workspace_members
  add column if not exists roblox_user_id bigint,
  add column if not exists roblox_rank int,
  add column if not exists rank_checked_at timestamptz;

-- ---------------------------------------------------------------------
-- Sessions: any type name the workspace defines, with named slots (co-host, helper...).
-- slots = [{ "name": "Co-host", "user_id": uuid|null, "member_name": text|null }]
-- ---------------------------------------------------------------------
alter table public.sessions drop constraint if exists sessions_kind_check;
alter table public.sessions add constraint sessions_kind_check check (char_length(kind) between 1 and 40);
alter table public.sessions
  add column if not exists slots jsonb not null default '[]'::jsonb,
  add column if not exists host_user_id uuid,
  add column if not exists reminded_at timestamptz;

-- ---------------------------------------------------------------------
-- Bot command rules and the command log.
-- command_rules = { "<command>": { "enabled": bool, "min_rank": int, "roles": [ids], "log": bool } }
-- ---------------------------------------------------------------------
create table if not exists public.command_logs (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  guild_id text,
  command text not null,
  options text,
  user_discord_id text,
  user_name text,
  roblox_rank int,
  channel_id text,
  allowed boolean not null default true,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists command_logs_ws_idx on public.command_logs(workspace_id, created_at desc);
alter table public.command_logs enable row level security;
grant select on public.command_logs to authenticated;
grant all on public.command_logs to service_role;
drop policy if exists command_logs_read on public.command_logs;
create policy command_logs_read on public.command_logs for select to authenticated
  using (public.mantra_has_role(workspace_id, 'manager'));

-- Custom slash commands with a fixed reply (Ultra, or any plan with custom_commands).
create table if not exists public.custom_commands (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (name ~ '^[a-z0-9_-]{1,32}$'),
  description text not null default 'A command from this server'
    check (char_length(description) between 1 and 100),
  response text not null check (char_length(response) between 1 and 2000),
  ephemeral boolean not null default false,
  min_rank int not null default 0,
  created_at timestamptz not null default now(),
  unique (workspace_id, name)
);
alter table public.custom_commands enable row level security;
grant select on public.custom_commands to authenticated;
grant all on public.custom_commands to service_role;
drop policy if exists custom_commands_read on public.custom_commands;
create policy custom_commands_read on public.custom_commands for select to authenticated
  using (public.mantra_can_view(workspace_id));

alter table public.bot_jobs drop constraint if exists bot_jobs_kind_check;
alter table public.bot_jobs add constraint bot_jobs_kind_check
  check (kind in ('sync_all', 'announce_session', 'refresh_guild', 'mod_action', 'announce_post',
    'rank_roles', 'sync_commands', 'reverse_case', 'sync_staff', 'workspace_roles', 'import_roles',
    'staff_of_week'));

-- ---------------------------------------------------------------------
-- Account PINs (optional). Only a salted PBKDF2 hash is stored, and only the website
-- server can read this table.
-- ---------------------------------------------------------------------
create table if not exists public.account_pins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  pin_hash text not null,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.account_pins enable row level security;
revoke all on public.account_pins from anon, authenticated;
grant all on public.account_pins to service_role;


-- ---------------------------------------------------------------------
-- Public plan inquiries (pricing page). Visitors can ask about Pro or
-- Ultra without an account. Written only by the server (service role).
-- ---------------------------------------------------------------------

create table if not exists public.plan_inquiries (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  email text not null check (char_length(email) between 3 and 160),
  group_name text,
  plan text not null check (plan in ('pro', 'ultra')),
  message text not null check (char_length(message) between 5 and 2000),
  status text not null default 'new' check (status in ('new', 'replied', 'closed')),
  created_at timestamptz not null default now()
);
create index if not exists plan_inquiries_created_idx on public.plan_inquiries(created_at desc);
alter table public.plan_inquiries enable row level security;
grant all on public.plan_inquiries to service_role;

-- =====================================================================
-- v4: Adonis in-game command logs and the Music Corner.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Adonis (the Roblox admin system). The Mantra Adonis plugin in the game sends every admin
-- command through mantra_log_adonis with the workspace's game key. The bot posts them to
-- Discord, filtered by rank and command.
-- ---------------------------------------------------------------------
alter table public.workspaces
  add column if not exists adonis_enabled boolean not null default false,
  add column if not exists adonis_channel_id text,
  add column if not exists adonis_min_rank int not null default 0,
  add column if not exists adonis_commands text[] not null default '{}',
  add column if not exists music_enabled boolean not null default true,
  add column if not exists music_tracks jsonb not null default '[]'::jsonb;

create table if not exists public.adonis_logs (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  roblox_user_id bigint not null,
  roblox_username text not null,
  roblox_rank int,
  admin_level int,
  command text not null,
  args text,
  message text,
  server_id text,
  place_id bigint,
  created_at timestamptz not null default now(),
  posted_at timestamptz
);
create index if not exists adonis_logs_ws_idx on public.adonis_logs(workspace_id, created_at desc);
create index if not exists adonis_logs_unposted_idx on public.adonis_logs(created_at) where posted_at is null;
alter table public.adonis_logs enable row level security;
grant select on public.adonis_logs to authenticated;
grant all on public.adonis_logs to service_role;
drop policy if exists adonis_logs_read on public.adonis_logs;
create policy adonis_logs_read on public.adonis_logs for select to authenticated
  using (public.mantra_has_role(workspace_id, 'manager'));

create or replace function public.mantra_log_adonis(
  p_key text, p_user_id bigint, p_username text, p_rank int, p_admin_level int,
  p_command text, p_args text, p_message text, p_server text, p_place bigint
) returns boolean
language plpgsql security definer set search_path = public as $$
declare ws uuid; on_ boolean;
begin
  select id, adonis_enabled into ws, on_ from public.workspaces
    where game_key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex');
  if ws is null then raise exception 'Invalid game key'; end if;
  if not on_ then return false; end if;
  -- A loose flood guard: at most 300 commands a minute per workspace.
  if (select count(*) from public.adonis_logs
      where workspace_id = ws and created_at > now() - interval '1 minute') >= 300 then
    return false;
  end if;
  insert into public.adonis_logs
    (workspace_id, roblox_user_id, roblox_username, roblox_rank, admin_level, command, args, message, server_id, place_id)
  values (ws, p_user_id, left(coalesce(p_username, '?'), 40), p_rank, p_admin_level,
    left(lower(coalesce(p_command, '?')), 60), left(p_args, 500), left(p_message, 500), left(p_server, 80), p_place);
  return true;
end $$;
revoke execute on function public.mantra_log_adonis(text, bigint, text, int, int, text, text, text, text, bigint) from public;
grant execute on function public.mantra_log_adonis(text, bigint, text, int, int, text, text, text, text, bigint) to anon, authenticated, service_role;

-- =====================================================================
-- v5: reviewed in-game punishments (evidence, review, undo), appeals and player history.
-- =====================================================================

-- Pro extras for moderation.
alter table public.plan_limits
  add column if not exists appeals boolean not null default false,
  add column if not exists player_history boolean not null default false;
update public.plan_limits set appeals = true, player_history = true
  where base_tier in ('pro', 'ultra') and plan in ('pro', 'ultra');

alter table public.workspaces
  add column if not exists adonis_review_enabled boolean not null default true,
  add column if not exists adonis_review_commands text[] not null
    default '{ban,pban,permban,tempban,timeban,gameban,serverban,kick,mute,jail,warn}',
  add column if not exists appeals_enabled boolean not null default true,
  add column if not exists appeal_message text;

-- Each punishment from Adonis becomes a case: the moderator adds evidence, a reviewer decides.
-- review_status: none (not a punishment) > needs_evidence > pending > approved | declined
-- reversal_status: none > queued (waiting for the game) > done | failed | not_needed
alter table public.adonis_logs
  add column if not exists target_user_id bigint,
  add column if not exists target_username text,
  add column if not exists is_punishment boolean not null default false,
  add column if not exists review_status text not null default 'none',
  add column if not exists evidence jsonb not null default '[]'::jsonb,
  add column if not exists evidence_note text,
  add column if not exists reviewed_by uuid,
  add column if not exists reviewed_by_name text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text,
  add column if not exists reversal_status text not null default 'none',
  add column if not exists reversal_result text;
alter table public.adonis_logs drop constraint if exists adonis_logs_review_status_check;
alter table public.adonis_logs add constraint adonis_logs_review_status_check
  check (review_status in ('none', 'needs_evidence', 'pending', 'approved', 'declined'));
alter table public.adonis_logs drop constraint if exists adonis_logs_reversal_status_check;
alter table public.adonis_logs add constraint adonis_logs_reversal_status_check
  check (reversal_status in ('none', 'queued', 'done', 'failed', 'not_needed'));
create index if not exists adonis_logs_review_idx on public.adonis_logs(workspace_id, review_status);
create index if not exists adonis_logs_target_idx on public.adonis_logs(workspace_id, target_user_id);
create index if not exists adonis_logs_mod_idx on public.adonis_logs(workspace_id, roblox_user_id);

-- The game key now also carries who the command was used on.
create or replace function public.mantra_log_adonis(
  p_key text, p_user_id bigint, p_username text, p_rank int, p_admin_level int,
  p_command text, p_args text, p_message text, p_server text, p_place bigint,
  p_target_id bigint, p_target_name text
) returns boolean
language plpgsql security definer set search_path = public as $$
declare w public.workspaces; cmd text := left(lower(coalesce(p_command, '?')), 60); punish boolean;
begin
  select * into w from public.workspaces
    where game_key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex');
  if w.id is null then raise exception 'Invalid game key'; end if;
  if not w.adonis_enabled then return false; end if;
  if (select count(*) from public.adonis_logs
      where workspace_id = w.id and created_at > now() - interval '1 minute') >= 300 then
    return false;
  end if;
  punish := cmd = any(w.adonis_review_commands);
  insert into public.adonis_logs
    (workspace_id, roblox_user_id, roblox_username, roblox_rank, admin_level, command, args, message,
     server_id, place_id, target_user_id, target_username, is_punishment, review_status)
  values (w.id, p_user_id, left(coalesce(p_username, '?'), 40), p_rank, p_admin_level, cmd,
    left(p_args, 500), left(p_message, 500), left(p_server, 80), p_place, p_target_id,
    left(p_target_name, 40), punish,
    case when punish and w.adonis_review_enabled then 'needs_evidence' else 'none' end);
  return true;
end $$;
revoke execute on function public.mantra_log_adonis(text, bigint, text, int, int, text, text, text, text, bigint, bigint, text) from public;
grant execute on function public.mantra_log_adonis(text, bigint, text, int, int, text, text, text, text, bigint, bigint, text) to anon, authenticated, service_role;

-- Older plugins without the target still work.
create or replace function public.mantra_log_adonis(
  p_key text, p_user_id bigint, p_username text, p_rank int, p_admin_level int,
  p_command text, p_args text, p_message text, p_server text, p_place bigint
) returns boolean
language sql security definer set search_path = public as $$
  select public.mantra_log_adonis(p_key, p_user_id, p_username, p_rank, p_admin_level,
    p_command, p_args, p_message, p_server, p_place, null::bigint, null::text)
$$;
grant execute on function public.mantra_log_adonis(text, bigint, text, int, int, text, text, text, text, bigint) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Things the game should do (undo a ban, unmute...). The Mantra plugin picks them up every
-- 30 seconds with the game key and reports back.
-- ---------------------------------------------------------------------
create table if not exists public.game_actions (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  adonis_log_id bigint references public.adonis_logs(id) on delete set null,
  kind text not null check (kind in ('unban', 'unmute', 'unjail')),
  source_command text,
  target_user_id bigint,
  target_username text,
  status text not null default 'pending' check (status in ('pending', 'sent', 'done', 'failed')),
  result text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  done_at timestamptz
);
alter table public.game_actions add column if not exists source_command text;
create index if not exists game_actions_pending_idx on public.game_actions(workspace_id, status);
alter table public.game_actions enable row level security;
grant select on public.game_actions to authenticated;
grant all on public.game_actions to service_role;
drop policy if exists game_actions_read on public.game_actions;
create policy game_actions_read on public.game_actions for select to authenticated
  using (public.mantra_has_role(workspace_id, 'manager'));

create or replace function public.mantra_pull_game_actions(p_key text) returns json
language plpgsql security definer set search_path = public as $$
declare ws uuid; picked_json json;
begin
  select id into ws from public.workspaces
    where game_key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex');
  if ws is null then raise exception 'Invalid game key'; end if;
  -- Hand each action to one server only; ones a server took but never finished go out again.
  with picked as (
    select id from public.game_actions
    where workspace_id = ws
      and (status = 'pending' or (status = 'sent' and sent_at < now() - interval '5 minutes'))
    order by created_at limit 20
    for update skip locked
  )
  , upd as (
    update public.game_actions g set status = 'sent', sent_at = now()
    from picked where g.id = picked.id
    returning g.id, g.kind, g.source_command, g.target_user_id, g.target_username
  )
  select coalesce(json_agg(json_build_object('id', id, 'kind', kind, 'command', source_command,
      'user_id', target_user_id, 'username', target_username)), '[]'::json)
    into picked_json from upd;
  return picked_json;
end $$;

create or replace function public.mantra_finish_game_action(p_key text, p_id bigint, p_ok boolean, p_result text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare ws uuid; log_id bigint;
begin
  select id into ws from public.workspaces
    where game_key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex');
  if ws is null then raise exception 'Invalid game key'; end if;
  update public.game_actions
    set status = case when p_ok then 'done' else 'failed' end, result = left(p_result, 300), done_at = now()
    where id = p_id and workspace_id = ws
    returning adonis_log_id into log_id;
  if log_id is not null then
    update public.adonis_logs
      set reversal_status = case when p_ok then 'done' else 'failed' end, reversal_result = left(p_result, 300)
      where id = log_id;
  end if;
  return true;
end $$;
revoke execute on function public.mantra_pull_game_actions(text) from public;
revoke execute on function public.mantra_finish_game_action(text, bigint, boolean, text) from public;
grant execute on function public.mantra_pull_game_actions(text) to anon, authenticated, service_role;
grant execute on function public.mantra_finish_game_action(text, bigint, boolean, text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Appeals (Pro): the person who was punished asks for it to be undone. They sign in with
-- Roblox and Discord, so we know the action was really against them. They don't need to be a
-- member of the workspace.
-- ---------------------------------------------------------------------
create table if not exists public.appeals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  adonis_log_id bigint references public.adonis_logs(id) on delete cascade,
  mod_case_id uuid references public.mod_cases(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  roblox_user_id bigint,
  roblox_username text,
  discord_id text,
  reason text not null check (char_length(reason) between 10 and 2000),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  decided_by uuid,
  decided_by_name text,
  decision_note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check ((adonis_log_id is not null) <> (mod_case_id is not null))
);
create index if not exists appeals_ws_idx on public.appeals(workspace_id, status, created_at desc);
create unique index if not exists appeals_one_open_adonis on public.appeals(adonis_log_id) where status = 'pending';
create unique index if not exists appeals_one_open_case on public.appeals(mod_case_id) where status = 'pending';
alter table public.appeals enable row level security;
grant select on public.appeals to authenticated;
grant all on public.appeals to service_role;
drop policy if exists appeals_read on public.appeals;
create policy appeals_read on public.appeals for select to authenticated
  using (public.mantra_has_role(workspace_id, 'manager') or user_id = (select public.mantra_uid()));

alter table public.bot_jobs drop constraint if exists bot_jobs_kind_check;
alter table public.bot_jobs add constraint bot_jobs_kind_check
  check (kind in ('sync_all', 'announce_session', 'refresh_guild', 'mod_action', 'announce_post',
    'rank_roles', 'sync_commands', 'reverse_case', 'sync_staff', 'workspace_roles', 'import_roles',
    'staff_of_week'));

-- Evidence files (screenshots, clips). Private: the website hands out short-lived links.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidence', 'evidence', false, 8388608,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'video/webm'])
on conflict (id) do update set public = false, file_size_limit = 8388608,
  allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'video/webm'];

-- =====================================================================
-- v6: staff from Discord roles (for Discord-only workspaces, or both).
-- =====================================================================
-- staff_source: where the Staff list comes from. roblox = group ranks at or above
-- min_staff_rank; discord = members with one of staff_role_ids; both = everyone from either.
alter table public.workspaces
  add column if not exists staff_source text not null default 'roblox',
  add column if not exists staff_role_ids text[] not null default '{}';
alter table public.workspaces drop constraint if exists workspaces_staff_source_check;
alter table public.workspaces add constraint workspaces_staff_source_check
  check (staff_source in ('roblox', 'discord', 'both'));

-- Discord staff who never linked Roblox have no Roblox ID. Their Discord name goes in
-- roblox_username so every screen still has a name to show.
alter table public.staff_members alter column roblox_user_id drop not null;
alter table public.staff_members
  add column if not exists discord_id text,
  add column if not exists discord_username text,
  add column if not exists discord_avatar text,
  add column if not exists source text not null default 'roblox';
alter table public.staff_members drop constraint if exists staff_members_source_check;
alter table public.staff_members add constraint staff_members_source_check
  check (source in ('roblox', 'discord'));
create unique index if not exists staff_members_ws_discord_idx
  on public.staff_members(workspace_id, discord_id) where discord_id is not null;

alter table public.bot_jobs drop constraint if exists bot_jobs_kind_check;
alter table public.bot_jobs add constraint bot_jobs_kind_check
  check (kind in ('sync_all', 'announce_session', 'refresh_guild', 'mod_action', 'announce_post',
    'rank_roles', 'sync_commands', 'reverse_case', 'sync_staff', 'workspace_roles', 'import_roles',
    'staff_of_week'));


-- =====================================================================
-- v7: Mantra Moderation, the moderation bot for Mantra's own Discord server.
-- Code: github.com/Mantra-Workspace/moderationbot. Site moderators and admins run it
-- from /admin (Moderation portal > Mantra Moderation and Mantra updates). The bot uses
-- the service role; people on the website go through these rules.
-- =====================================================================

create table if not exists public.modbot_settings (
  id int primary key default 1 check (id = 1),
  guild_id text,
  guild_name text,
  log_channel_id text,
  updates_channel_id text,
  mod_role_ids text[] not null default '{}',
  -- Mantra automations. Each rule: enabled, its limits and what to do (delete, warn, timeout, kick, ban).
  automations jsonb not null default '{
    "spam":         {"enabled": true,  "messages": 6, "seconds": 8, "action": "timeout", "minutes": 10},
    "invites":      {"enabled": true,  "action": "delete"},
    "mentions":     {"enabled": true,  "max": 5, "action": "timeout", "minutes": 10},
    "words":        {"enabled": false, "list": [], "action": "delete"},
    "caps":         {"enabled": false, "percent": 70, "min_length": 12, "action": "delete"},
    "new_accounts": {"enabled": false, "min_days": 7, "action": "kick"}
  }'::jsonb,
  discord_channels jsonb not null default '[]',
  discord_roles jsonb not null default '[]',
  bot_last_seen timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.modbot_settings (id) values (1) on conflict do nothing;
alter table public.modbot_settings enable row level security;
grant select, update on public.modbot_settings to authenticated;
grant all on public.modbot_settings to service_role;
drop policy if exists modbot_settings_read on public.modbot_settings;
create policy modbot_settings_read on public.modbot_settings for select to authenticated
  using (public.mantra_is_site_moderator());
drop policy if exists modbot_settings_write on public.modbot_settings;
create policy modbot_settings_write on public.modbot_settings for update to authenticated
  using (public.mantra_is_site_moderator()) with check (public.mantra_is_site_moderator());

create table if not exists public.modbot_cases (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity,
  user_id text not null,
  user_name text,
  moderator_id text,
  moderator_name text,
  action text not null check (action in ('warn', 'timeout', 'kick', 'ban', 'unban', 'delete')),
  reason text,
  duration_minutes int,
  source text not null default 'command' check (source in ('command', 'automation')),
  automation text,
  created_at timestamptz not null default now()
);
create index if not exists modbot_cases_created_idx on public.modbot_cases(created_at desc);
create index if not exists modbot_cases_user_idx on public.modbot_cases(user_id, created_at desc);
alter table public.modbot_cases enable row level security;
grant select on public.modbot_cases to authenticated;
grant all on public.modbot_cases to service_role;
drop policy if exists modbot_cases_read on public.modbot_cases;
create policy modbot_cases_read on public.modbot_cases for select to authenticated
  using (public.mantra_is_site_moderator());

-- Feature updates written on the website. "Post" queues one; the bot posts it to the
-- updates channel and fills in posted_at and message_url.
create table if not exists public.mantra_updates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 120),
  body text not null default '' check (char_length(body) <= 3500),
  kind text not null default 'new' check (kind in ('new', 'improved', 'fixed')),
  status text not null default 'draft' check (status in ('draft', 'queued', 'posted', 'failed')),
  message_url text,
  error text,
  created_by uuid default public.mantra_uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  posted_at timestamptz
);
create index if not exists mantra_updates_created_idx on public.mantra_updates(created_at desc);
alter table public.mantra_updates enable row level security;
grant select, insert, update, delete on public.mantra_updates to authenticated;
grant all on public.mantra_updates to service_role;
drop policy if exists mantra_updates_all on public.mantra_updates;
create policy mantra_updates_all on public.mantra_updates for all to authenticated
  using (public.mantra_is_site_moderator()) with check (public.mantra_is_site_moderator());


-- =====================================================================
-- v8: Mantra Moderation in more than one server. One row per server the bot is in;
-- the bot adds a row when it joins. is_main marks the Mantra server.
-- modbot_settings keeps the bot-wide details (last check-in, client ID, name).
-- =====================================================================

create table if not exists public.modbot_servers (
  guild_id text primary key,
  name text,
  icon_url text,
  member_count int,
  is_main boolean not null default false,
  enabled boolean not null default true,
  leave_requested boolean not null default false,
  log_channel_id text,
  updates_channel_id text,
  mod_role_ids text[] not null default '{}',
  automations jsonb not null default '{
    "spam":         {"enabled": true,  "messages": 6, "seconds": 8, "action": "timeout", "minutes": 10},
    "invites":      {"enabled": true,  "action": "delete"},
    "mentions":     {"enabled": true,  "max": 5, "action": "timeout", "minutes": 10},
    "words":        {"enabled": false, "list": [], "action": "delete"},
    "caps":         {"enabled": false, "percent": 70, "min_length": 12, "action": "delete"},
    "new_accounts": {"enabled": false, "min_days": 7, "action": "kick"}
  }'::jsonb,
  discord_channels jsonb not null default '[]',
  discord_roles jsonb not null default '[]',
  added_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.modbot_servers enable row level security;
grant select, update on public.modbot_servers to authenticated;
grant all on public.modbot_servers to service_role;
drop policy if exists modbot_servers_read on public.modbot_servers;
create policy modbot_servers_read on public.modbot_servers for select to authenticated
  using (public.mantra_is_site_moderator());
drop policy if exists modbot_servers_write on public.modbot_servers;
create policy modbot_servers_write on public.modbot_servers for update to authenticated
  using (public.mantra_is_site_moderator()) with check (public.mantra_is_site_moderator());

-- Carry the v7 single-server settings over to the main server's row.
insert into public.modbot_servers (guild_id, name, is_main, log_channel_id, updates_channel_id,
  mod_role_ids, automations, discord_channels, discord_roles)
select guild_id, guild_name, true, log_channel_id, updates_channel_id, mod_role_ids, automations,
  discord_channels, discord_roles
from public.modbot_settings where id = 1 and guild_id is not null
on conflict (guild_id) do nothing;

alter table public.modbot_settings
  add column if not exists client_id text,
  add column if not exists bot_name text,
  add column if not exists bot_avatar text;

alter table public.modbot_cases add column if not exists guild_id text;
create index if not exists modbot_cases_guild_idx on public.modbot_cases(guild_id, created_at desc);

alter table public.mantra_updates add column if not exists posted_count int not null default 0;


-- =====================================================================
-- v9: Mantra Moderation review queue. When a moderator punishes someone, the bot posts
-- the case in the server's review channel for the reviewer roles and DMs the moderator
-- a link to add evidence on the website (/mod-cases). Reviewers approve, request
-- changes (the case is held until the moderator updates it) or decline (the bot undoes it).
-- =====================================================================

alter table public.modbot_servers
  add column if not exists review_enabled boolean not null default false,
  add column if not exists review_channel_id text,
  add column if not exists reviewer_role_ids text[] not null default '{}';

alter table public.modbot_cases
  add column if not exists review_status text,
  add column if not exists evidence jsonb not null default '[]',
  add column if not exists moderator_note text,
  add column if not exists reviewer_id text,
  add column if not exists reviewer_name text,
  add column if not exists review_note text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_channel_id text,
  add column if not exists review_message_id text,
  -- Set by the website when the moderator changes a case; the bot refreshes the review post.
  add column if not exists review_dirty boolean not null default false,
  add column if not exists undo_result text;
alter table public.modbot_cases drop constraint if exists modbot_cases_review_status_check;
alter table public.modbot_cases add constraint modbot_cases_review_status_check
  check (review_status is null or review_status in ('pending', 'changes_requested', 'approved', 'declined'));
create index if not exists modbot_cases_review_idx on public.modbot_cases(review_status)
  where review_status is not null;
create index if not exists modbot_cases_moderator_idx on public.modbot_cases(moderator_id, created_at desc);
create index if not exists modbot_cases_dirty_idx on public.modbot_cases(review_dirty) where review_dirty;



-- =====================================================================
-- v9: Plan limit fallback and guest support messages.
-- =====================================================================
-- An account on a plan with no row in plan_limits (or with no profile yet) falls back
-- to the Free plan limit instead of a zero limit.
create or replace function public.mantra_workspace_limit(u uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare o int; p text; lim int;
begin
  select workspace_limit_override, plan into o, p from public.profiles where id = u;
  if o is not null then return o; end if;
  select max_workspaces into lim from public.plan_limits where plan = coalesce(p, 'free');
  if not found then
    select max_workspaces into lim from public.plan_limits where plan = 'free';
    if not found then return null; end if;
  end if;
  return lim;
end $$;

-- Support messages from people who cannot log in. Written by the website server only.
create table if not exists public.support_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  email text not null check (char_length(email) between 3 and 160),
  topic text not null default 'general' check (topic in ('account', 'workspace', 'bot', 'report', 'billing', 'general')),
  subject text not null check (char_length(subject) between 2 and 120),
  message text not null check (char_length(message) between 5 and 4000),
  status text not null default 'new' check (status in ('new', 'replied', 'closed')),
  created_at timestamptz not null default now()
);
create index if not exists support_requests_created_idx on public.support_requests(created_at desc);
alter table public.support_requests enable row level security;
grant all on public.support_requests to service_role;

-- ------------------------------------------------------------------ Mantra Moderation v2: profile pictures
-- The moderation bot saves the member's and moderator's Discord picture with each case,
-- so the website's moderation pages show real faces. Older cases fall back to Discord's
-- default picture for that ID.
alter table public.modbot_cases
  add column if not exists user_avatar text,
  add column if not exists moderator_avatar text;

-- =====================================================================
-- v10: Integrations. Roblox group verification, the Roblox API key for ranking,
-- and weekly activity report settings.
-- =====================================================================
alter table public.workspaces
  add column if not exists roblox_verify_code text,
  add column if not exists roblox_verified_at timestamptz,
  add column if not exists roblox_api_key_cipher text,
  add column if not exists roblox_api_key_hint text,
  add column if not exists roblox_synced_at timestamptz;

-- The Roblox API key is encrypted by the website with MANTRA_TOKEN_KEY, like custom bot tokens.
-- Nobody can read it back from the website.

create table if not exists public.workspace_reports (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  enabled boolean not null default false,
  channel_id text,
  weekday int not null default 1 check (weekday between 0 and 6),
  last_posted_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.workspace_reports enable row level security;
grant select on public.workspace_reports to authenticated;
grant all on public.workspace_reports to service_role;
drop policy if exists workspace_reports_read on public.workspace_reports;
create policy workspace_reports_read on public.workspace_reports for select to authenticated
  using (public.mantra_has_role(workspace_id, 'admin'));

-- =====================================================================
-- Final privileges. Run last so every function above gets the same rules,
-- including when this file is run again.
-- =====================================================================
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;

-- Server-only functions (never callable from the browser).
revoke execute on function public.mantra_claim_first_admin(uuid) from authenticated;
revoke execute on function public.mantra_api_check(text) from authenticated;
revoke execute on function public.mantra_add_messages(jsonb) from public, anon, authenticated;
grant execute on function public.mantra_add_messages(jsonb) to service_role;

-- Trigger functions are only run by their triggers.
revoke execute on function public.mantra_updated_at() from public, anon, authenticated;
revoke execute on function public.mantra_create_profile() from public, anon, authenticated;
revoke execute on function public.mantra_add_owner_member() from public, anon, authenticated;
revoke execute on function public.mantra_check_workspace_limit() from public, anon, authenticated;
revoke execute on function public.mantra_auto_flag_text() from public, anon, authenticated;
revoke execute on function public.mantra_auto_flag_mass_action() from public, anon, authenticated;
revoke execute on function public.mantra_flag_report_ticket() from public, anon, authenticated;
revoke execute on function public.mantra_notify_support_reply() from public, anon, authenticated;
revoke execute on function public.mantra_notify_announcement() from public, anon, authenticated;
revoke execute on function public.mantra_notify_notice() from public, anon, authenticated;
revoke execute on function public.mantra_notify_staff_action() from public, anon, authenticated;
revoke execute on function public.mantra_workspace_plan_from_owner() from public, anon, authenticated;

-- Public entry points used with a Roblox game key or before sign-in.
grant execute on function public.mantra_admin_exists() to anon;
grant execute on function public.mantra_log_activity(text, bigint, text, timestamptz, timestamptz) to anon;
grant execute on function public.mantra_log_adonis(text, bigint, text, int, int, text, text, text, text, bigint) to anon;
grant execute on function public.mantra_log_adonis(text, bigint, text, int, int, text, text, text, text, bigint, bigint, text) to anon;
grant execute on function public.mantra_pull_game_actions(text) to anon;
grant execute on function public.mantra_finish_game_action(text, bigint, boolean, text) to anon;

-- =====================================================================
-- v11: Security lockdown. Nobody but the website's server and the bots may touch the tables.
-- ---------------------------------------------------------------------
-- The project address and publishable key are public, so anyone with an email account could call
-- the database directly and skip the website's checks (change their own plan, for example).
-- The website now does all its work on the server, so browsers need no rights here at all.
--
-- Run this only after the website version that goes with it is live. Older versions used these
-- rights for email sign-ins. New tables after this block must take browser rights back themselves.
-- =====================================================================
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- What a signed-out visitor may read: prices, notices, the team page and the legal pages.
grant select on public.site_settings, public.plan_limits, public.site_announcements,
  public.site_team, public.site_pages to anon, authenticated;
drop policy if exists site_announcements_read on public.site_announcements;
create policy site_announcements_read on public.site_announcements for select to anon, authenticated
  using (active);
-- Only the server writes these now.
drop policy if exists site_announcements_write on public.site_announcements;
drop policy if exists site_team_write on public.site_team;
drop policy if exists site_pages_write on public.site_pages;
grant execute on function public.mantra_admin_exists() to anon, authenticated;

-- What Roblox games call. Each one checks the workspace's game key itself.
grant execute on function public.mantra_log_activity(text, bigint, text, timestamptz, timestamptz) to anon, authenticated;
grant execute on function public.mantra_log_adonis(text, bigint, text, int, int, text, text, text, text, bigint) to anon, authenticated;
grant execute on function public.mantra_log_adonis(text, bigint, text, int, int, text, text, text, text, bigint, bigint, text) to anon, authenticated;
grant execute on function public.mantra_pull_game_actions(text) to anon, authenticated;
grant execute on function public.mantra_finish_game_action(text, bigint, boolean, text) to anon, authenticated;

-- =====================================================================
-- v12: Workspace roles. Roles a workspace makes itself (Trainer, Host, Event Team), given by
-- Roblox rank or by hand, with extra permissions on the website and a matching Discord role.
-- Only the website's server and the bots use these tables, so browsers get no rights (see v11).
-- =====================================================================
create table if not exists public.workspace_roles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  color int not null default 0 check (color between 0 and 16777215),
  hoist boolean not null default false,
  ranks int[] not null default '{}',
  perms text[] not null default '{}',
  in_discord boolean not null default true,
  discord_role_id text,
  created_by_mantra boolean not null default false,
  sync_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists workspace_roles_name_idx on public.workspace_roles(workspace_id, lower(name));

create table if not exists public.workspace_role_members (
  role_id uuid not null references public.workspace_roles(id) on delete cascade,
  workspace_id uuid not null,
  user_id uuid not null,
  added_by uuid,
  created_at timestamptz not null default now(),
  primary key (role_id, user_id),
  -- Leaving the workspace takes the role away too.
  foreign key (workspace_id, user_id)
    references public.workspace_members(workspace_id, user_id) on delete cascade
);
create index if not exists workspace_role_members_person_idx on public.workspace_role_members(workspace_id, user_id);

alter table public.workspace_roles enable row level security;
alter table public.workspace_role_members enable row level security;
revoke all on public.workspace_roles, public.workspace_role_members from anon, authenticated;
grant all on public.workspace_roles, public.workspace_role_members to service_role;

alter table public.bot_jobs drop constraint if exists bot_jobs_kind_check;
alter table public.bot_jobs add constraint bot_jobs_kind_check
  check (kind in ('sync_all', 'announce_session', 'refresh_guild', 'mod_action', 'announce_post',
    'rank_roles', 'sync_commands', 'reverse_case', 'sync_staff', 'workspace_roles', 'import_roles',
    'staff_of_week'));

-- =====================================================================
-- v13: Mantra team ranks (Junior Staff to Staffing Lead, Junior Moderator to Moderation Lead).
-- "role" stays the wide role every older check uses. "rank" is the exact rank; empty means plain
-- Staff or Moderator, so everyone already on the team keeps what they had.
-- =====================================================================
alter table public.site_staff add column if not exists rank text;
alter table public.site_staff drop constraint if exists site_staff_rank_check;
alter table public.site_staff add constraint site_staff_rank_check
  check (rank in ('junior_staff', 'staff', 'senior_staff', 'staffing_lead',
    'junior_moderator', 'moderator', 'senior_moderator', 'moderation_lead'));

-- =====================================================================
-- v14: Several ranks per person on the Mantra team. The single rank from v13 moves into a list.
-- "role" stays the widest role among them. An empty list means plain Staff or Moderator.
-- =====================================================================
alter table public.site_staff add column if not exists ranks text[] not null default '{}';
update public.site_staff set ranks = array[rank] where rank is not null and ranks = '{}';
alter table public.site_staff drop column if exists rank;
alter table public.site_staff drop constraint if exists site_staff_ranks_check;
alter table public.site_staff add constraint site_staff_ranks_check
  check (ranks <@ array['junior_staff', 'staff', 'senior_staff', 'staffing_lead',
    'junior_moderator', 'moderator', 'senior_moderator', 'moderation_lead']::text[]);

-- =====================================================================
-- v15: Roles copied from Discord. Discord decides who has them: the bot copies the role and the
-- people in it, and never gives or takes these roles itself. They are saved with in_discord = false
-- so that a bot from before this update leaves them alone too.
-- =====================================================================
alter table public.workspace_roles add column if not exists from_discord boolean not null default false;
alter table public.workspace_roles add column if not exists discord_count int;
create unique index if not exists workspace_roles_from_discord_idx
  on public.workspace_roles(workspace_id, discord_role_id) where from_discord;

create table if not exists public.workspace_role_holders (
  role_id uuid not null references public.workspace_roles(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  discord_id text not null,
  name text not null,
  avatar_url text,
  primary key (role_id, discord_id)
);
create index if not exists workspace_role_holders_person_idx
  on public.workspace_role_holders(workspace_id, discord_id);

alter table public.workspace_role_holders enable row level security;
revoke all on public.workspace_role_holders from anon, authenticated;
grant all on public.workspace_role_holders to service_role;

alter table public.bot_jobs drop constraint if exists bot_jobs_kind_check;
alter table public.bot_jobs add constraint bot_jobs_kind_check
  check (kind in ('sync_all', 'announce_session', 'refresh_guild', 'mod_action', 'announce_post',
    'rank_roles', 'sync_commands', 'reverse_case', 'sync_staff', 'workspace_roles', 'import_roles',
    'staff_of_week'));

-- =====================================================================
-- v16: Working on tickets together. Who is handling a ticket, private staff notes on a ticket or an
-- account, quick answers the team writes itself, and a thumbs up or down once a ticket is solved.
-- =====================================================================
alter table public.support_tickets
  add column if not exists claimed_by uuid references auth.users(id) on delete set null,
  add column if not exists claimed_name text,
  add column if not exists rating smallint check (rating in (-1, 1));

create table if not exists public.staff_notes (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid references public.support_tickets(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  author_name text not null,
  content text not null check (char_length(content) between 1 and 2000),
  created_at timestamptz not null default now(),
  -- A note is about a ticket or about an account, never both.
  check (num_nonnulls(ticket_id, user_id) = 1)
);
create index if not exists staff_notes_ticket_idx on public.staff_notes(ticket_id, created_at);
create index if not exists staff_notes_user_idx on public.staff_notes(user_id, created_at);

create table if not exists public.saved_replies (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 40),
  content text not null check (char_length(content) between 1 and 2000),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.staff_notes enable row level security;
alter table public.saved_replies enable row level security;
revoke all on public.staff_notes, public.saved_replies from anon, authenticated;
grant all on public.staff_notes, public.saved_replies to service_role;

-- =====================================================================
-- v17: Running the team. Trainings, attendance (also from inside the game), promotion suggestions,
-- tasks with proof, channels, voice and private messages, polls, staff of the week, the
-- workspace's own rules and a checklist for new staff.
-- =====================================================================
alter table public.workspaces
  add column if not exists rules_text text,
  add column if not exists rules_version int not null default 0,
  add column if not exists rules_updated_at timestamptz,
  add column if not exists staff_week_enabled boolean not null default false;

-- People are stored by "person": r<Roblox id>, d<Discord id> or u<Mantra account id>, because staff
-- can be on the team without ever having signed in to the website.
create table if not exists public.trainings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  description text check (char_length(description) <= 500),
  required boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists trainings_ws_idx on public.trainings(workspace_id, created_at);

create table if not exists public.training_results (
  training_id uuid not null references public.trainings(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  person text not null,
  name text not null,
  status text not null check (status in ('passed', 'failed')),
  marked_by_name text,
  marked_at timestamptz not null default now(),
  primary key (training_id, person)
);
create index if not exists training_results_ws_idx on public.training_results(workspace_id);

create table if not exists public.session_attendance (
  session_id uuid not null references public.sessions(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  person text not null,
  name text not null,
  status text not null check (status in ('present', 'late', 'absent', 'excused')),
  -- 'self' is someone's own /here in the game. A host's mark always wins over it.
  source text not null default 'web' check (source in ('web', 'game', 'self')),
  marked_by_name text,
  marked_at timestamptz not null default now(),
  primary key (session_id, person)
);
create index if not exists session_attendance_ws_idx on public.session_attendance(workspace_id, marked_at);

create table if not exists public.promotion_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  from_rank text,
  to_rank text,
  weeks int not null default 0 check (weeks between 0 and 12),
  clean_days int not null default 0 check (clean_days between 0 and 365),
  training_ids uuid[] not null default '{}',
  min_attended int not null default 0 check (min_attended between 0 and 100),
  created_at timestamptz not null default now()
);
create index if not exists promotion_rules_ws_idx on public.promotion_rules(workspace_id, created_at);

create table if not exists public.promotion_decisions (
  rule_id uuid not null references public.promotion_rules(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  person text not null,
  decision text not null check (decision in ('approved', 'later')),
  decided_by_name text,
  decided_at timestamptz not null default now(),
  primary key (rule_id, person)
);

-- Tasks are finished with proof, and somebody else approves it.
create table if not exists public.staff_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 120),
  details text check (char_length(details) <= 2000),
  assignee_id uuid not null references auth.users(id) on delete cascade,
  assignee_name text not null,
  due_at timestamptz,
  status text not null default 'open' check (status in ('open', 'review', 'done', 'returned')),
  proof jsonb not null default '[]',
  proof_note text check (char_length(proof_note) <= 1000),
  sent_at timestamptz,
  review_note text check (char_length(review_note) <= 1000),
  reviewed_by_name text,
  reviewed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists staff_tasks_ws_idx on public.staff_tasks(workspace_id, status, created_at);
create index if not exists staff_tasks_person_idx on public.staff_tasks(assignee_id, status);

-- Text channels, voice channels and private messages. A private message is a channel for two.
create table if not exists public.channels (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind in ('text', 'voice', 'dm')),
  name text not null check (char_length(name) between 1 and 40),
  topic text check (char_length(topic) <= 200),
  min_role text not null default 'staff' check (min_role in ('staff', 'manager', 'admin')),
  read_only boolean not null default false,
  user_limit int not null default 0 check (user_limit between 0 and 99),
  dm_key text,
  dm_users uuid[] not null default '{}',
  dm_names text[] not null default '{}',
  last_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (kind <> 'dm' or (dm_key is not null and cardinality(dm_users) = 2))
);
create index if not exists channels_ws_idx on public.channels(workspace_id, created_at);
create unique index if not exists channels_dm_idx on public.channels(workspace_id, dm_key) where dm_key is not null;

create table if not exists public.channel_messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  author_name text not null,
  content text not null check (char_length(content) between 1 and 2000),
  mentions uuid[] not null default '{}',
  reply_to uuid,
  reply_name text,
  reply_text text,
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index if not exists channel_messages_idx on public.channel_messages(channel_id, created_at desc);
create index if not exists channel_messages_ws_idx on public.channel_messages(workspace_id, created_at desc);

create table if not exists public.channel_reads (
  channel_id uuid not null references public.channels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  notify text not null default 'all' check (notify in ('all', 'mentions', 'none')),
  primary key (channel_id, user_id)
);

create table if not exists public.voice_presence (
  user_id uuid primary key references auth.users(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  avatar_url text,
  muted boolean not null default false,
  joined_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create index if not exists voice_presence_ws_idx on public.voice_presence(workspace_id, seen_at);

-- Polls on the team wall. The answers are part of the post, votes are one per person.
alter table public.wall_posts
  add column if not exists poll_options jsonb,
  add column if not exists poll_closes_at timestamptz;
create table if not exists public.poll_votes (
  post_id uuid not null references public.wall_posts(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  choice int not null check (choice between 0 and 9),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.staff_of_week (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  week date not null,
  person text not null,
  name text not null,
  points int not null default 0,
  note text check (char_length(note) <= 300),
  -- Empty when Mantra picked the person with the most points.
  picked_by_name text,
  post_id uuid references public.wall_posts(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, week)
);

-- The workspace's own rules (not Mantra's terms): who agreed, and to which version.
create table if not exists public.rules_agreements (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  version int not null,
  name text not null,
  agreed_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table if not exists public.checklist_steps (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind in ('guide', 'training', 'session')),
  title text not null check (char_length(title) between 2 and 80),
  body text check (char_length(body) <= 5000),
  document_id uuid references public.documents(id) on delete cascade,
  training_id uuid references public.trainings(id) on delete cascade,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists checklist_steps_ws_idx on public.checklist_steps(workspace_id, position);

create table if not exists public.checklist_done (
  step_id uuid not null references public.checklist_steps(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  done_at timestamptz not null default now(),
  primary key (step_id, user_id)
);

do $$
declare t text;
begin
  foreach t in array array['trainings', 'training_results', 'session_attendance', 'promotion_rules',
    'promotion_decisions', 'staff_tasks', 'channels', 'channel_messages', 'channel_reads',
    'voice_presence', 'poll_votes', 'staff_of_week', 'rules_agreements', 'checklist_steps',
    'checklist_done']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

alter table public.bot_jobs drop constraint if exists bot_jobs_kind_check;
alter table public.bot_jobs add constraint bot_jobs_kind_check
  check (kind in ('sync_all', 'announce_session', 'refresh_guild', 'mod_action', 'announce_post',
    'rank_roles', 'sync_commands', 'reverse_case', 'sync_staff', 'workspace_roles', 'import_roles',
    'staff_of_week'));

-- Attendance from inside the game. The script proves itself with the workspace's game key; who may
-- mark other people is decided here, never by the script.
create or replace function public.mantra_game_attendance(
  p_key text, p_caller bigint, p_caller_name text, p_action text, p_players jsonb default '[]'
) returns json
language plpgsql security definer set search_path = public as $$
declare
  w public.workspaces; m public.workspace_members; s public.sessions;
  can_mark boolean := false; is_host boolean := false; n int := 0; skipped int := 0;
  p record; people json;
begin
  select * into w from public.workspaces
    where game_key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex');
  if w.id is null then raise exception 'Invalid game key'; end if;
  if w.suspended_at is not null then
    return json_build_object('ok', false, 'message', 'This workspace is suspended.');
  end if;
  if p_action not in ('here', 'present', 'late', 'absent', 'excused', 'list') then
    raise exception 'Unknown action';
  end if;

  select * into m from public.workspace_members
    where workspace_id = w.id and roblox_user_id = p_caller limit 1;

  -- The session that is on now. A session the caller hosts goes first.
  select * into s from public.sessions x
    where x.workspace_id = w.id and x.status in ('scheduled', 'live', 'completed')
      and x.starts_at < now() + interval '30 minutes'
      and (x.status = 'live' or x.starts_at + make_interval(mins => x.duration_minutes + 60) > now())
      and x.starts_at > now() - interval '24 hours'
    order by (m.user_id is not null and x.host_user_id = m.user_id) desc nulls last,
      (x.status = 'live') desc, abs(extract(epoch from (x.starts_at - now())))
    limit 1;
  if s.id is null then
    return json_build_object('ok', false, 'message', 'There is no session on right now.');
  end if;

  if p_action = 'here' then
    if m.user_id is null and not exists (select 1 from public.staff_members
        where workspace_id = w.id and roblox_user_id = p_caller and status <> 'inactive') then
      return json_build_object('ok', false, 'message', 'You are not on the staff team.');
    end if;
    insert into public.session_attendance as a
      (session_id, workspace_id, person, name, status, source, marked_by_name)
      values (s.id, w.id, 'r' || p_caller, left(p_caller_name, 60), 'present', 'self', left(p_caller_name, 60))
      on conflict (session_id, person) do update set status = 'present', marked_at = now()
        where a.source = 'self';
    if not found then
      return json_build_object('ok', true, 'message', 'The host already marked you for ' || s.title || '.');
    end if;
    return json_build_object('ok', true, 'message', 'You are checked in for ' || s.title || '.');
  end if;

  -- Same rules as "Plan sessions" on the website, and the host of the session can always mark.
  if m.user_id is not null then
    is_host := s.host_user_id is not distinct from m.user_id;
    can_mark := is_host or m.role in ('owner', 'admin') or w.owner_id = m.user_id
      or coalesce((w.rank_access -> m.roblox_rank::text -> 'perms' ->> 'admin')::boolean, false)
      or coalesce((w.rank_access -> m.roblox_rank::text -> 'perms' ->> 'sessions')::boolean, m.role = 'manager')
      or exists (select 1 from public.workspace_roles r
          where r.workspace_id = w.id and r.perms && array['sessions', 'admin']
            and (m.roblox_rank = any(r.ranks)
              or exists (select 1 from public.workspace_role_members rm
                where rm.role_id = r.id and rm.user_id = m.user_id)));
  end if;
  if not coalesce(can_mark, false) then
    return json_build_object('ok', false, 'message', 'Only the host can do that. Say /here to check in.');
  end if;

  if p_action = 'list' then
    select coalesce(json_agg(json_build_object('name', name, 'status', status) order by name), '[]'::json)
      into people from public.session_attendance where session_id = s.id;
    return json_build_object('ok', true, 'message', s.title, 'people', people);
  end if;

  if jsonb_typeof(p_players) <> 'array' or jsonb_array_length(p_players) > 100 then
    raise exception 'Too many players';
  end if;
  for p in select (e ->> 'id')::bigint as id, left(e ->> 'name', 60) as name
      from jsonb_array_elements(p_players) e loop
    if p.id is null or p.name is null or not (
      exists (select 1 from public.staff_members
        where workspace_id = w.id and roblox_user_id = p.id and status <> 'inactive')
      or exists (select 1 from public.workspace_members
        where workspace_id = w.id and roblox_user_id = p.id)) then
      skipped := skipped + 1;
      continue;
    end if;
    insert into public.session_attendance
      (session_id, workspace_id, person, name, status, source, marked_by_name)
      values (s.id, w.id, 'r' || p.id, p.name, p_action, 'game', left(p_caller_name, 60))
      on conflict (session_id, person) do update set status = excluded.status, source = 'game',
        marked_by_name = excluded.marked_by_name, marked_at = now();
    n := n + 1;
  end loop;
  return json_build_object('ok', true, 'marked', n, 'skipped', skipped,
    'message', n || ' marked ' || p_action || ' for ' || s.title || '.'
      || case when skipped > 0 then ' ' || skipped || ' not on the staff team.' else '' end);
end $$;
revoke execute on function public.mantra_game_attendance(text, bigint, text, text, jsonb) from public;
grant execute on function public.mantra_game_attendance(text, bigint, text, text, jsonb) to anon, authenticated, service_role;

commit;

-- v18: Moderation for channels. Hosts can mute or deafen someone in voice, take them out, move them,
-- or time them out from every channel. Slow mode, and a log of what hosts did.
begin;

alter table public.channels
  add column if not exists slow_seconds int not null default 0 check (slow_seconds between 0 and 3600);
alter table public.voice_presence
  add column if not exists deafened boolean not null default false,
  add column if not exists move_to uuid references public.channels(id) on delete set null;

-- What a host has switched off for someone. One row per person per workspace.
create table if not exists public.channel_limits (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  voice_muted boolean not null default false,
  voice_deafened boolean not null default false,
  timeout_until timestamptz,
  reason text check (char_length(reason) <= 300),
  by_name text,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table if not exists public.channel_actions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  name text not null,
  action text not null,
  detail text,
  by_id uuid references auth.users(id) on delete set null,
  by_name text not null,
  created_at timestamptz not null default now()
);
create index if not exists channel_actions_ws_idx on public.channel_actions(workspace_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['channel_limits', 'channel_actions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

commit;

-- v19: Reviews on the home page, the workspace's games with who is in them, and "Coming up".
begin;

-- What people say about Mantra. Only shown once the person themselves said yes.
create table if not exists public.site_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  avatar_url text,
  title text check (char_length(title) <= 80),
  body text not null default '' check (char_length(body) <= 400),
  status text not null default 'asked' check (status in ('asked', 'live', 'hidden', 'declined')),
  position int not null default 0,
  asked_by uuid references auth.users(id) on delete set null,
  answered_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists site_reviews_user_idx on public.site_reviews(user_id);

-- A workspace's Roblox games: the main game, the training center, the application center.
create table if not exists public.game_places (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  universe_id bigint not null,
  place_id bigint not null,
  name text not null check (char_length(name) between 1 and 100),
  kind text not null default 'other' check (kind in ('main', 'training', 'application', 'other')),
  script_seen_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (workspace_id, universe_id)
);

-- One row per running game server. Only staff are kept by name; everyone else is just a number.
create table if not exists public.game_servers (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  server_id text not null check (char_length(server_id) between 1 and 64),
  universe_id bigint not null,
  place_id bigint not null,
  total int not null default 0,
  staff bigint[] not null default '{}',
  is_private boolean not null default false,
  seen_at timestamptz not null default now(),
  primary key (workspace_id, server_id)
);
create index if not exists game_servers_seen_idx on public.game_servers(workspace_id, seen_at);

create table if not exists public.coming_up (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  body text check (char_length(body) <= 300),
  at timestamptz,
  all_day boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists coming_up_ws_idx on public.coming_up(workspace_id, at);

do $$
declare t text;
begin
  foreach t in array array['site_reviews', 'game_places', 'game_servers', 'coming_up'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- Called by the activity script in each game server, about once a minute. The game key proves
-- which workspace it is. Names of people who aren't on the staff team are never stored.
create or replace function public.mantra_game_presence(
  p_key text, p_universe bigint, p_place bigint, p_name text, p_server text,
  p_total int, p_players jsonb default '[]', p_private boolean default false
) returns boolean
language plpgsql security definer set search_path = public as $$
declare ws uuid; ids bigint[];
begin
  select id into ws from public.workspaces
    where game_key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex') and suspended_at is null;
  if ws is null then raise exception 'Invalid game key'; end if;
  if coalesce(p_universe, 0) <= 0 or coalesce(p_place, 0) <= 0
    or char_length(coalesce(p_server, '')) not between 1 and 64 then return false; end if;

  update public.game_places set script_seen_at = now()
    where workspace_id = ws and universe_id = p_universe;
  if not found then
    if (select count(*) from public.game_places where workspace_id = ws) >= 30 then return false; end if;
    insert into public.game_places (workspace_id, universe_id, place_id, name, script_seen_at)
      values (ws, p_universe, p_place, left(coalesce(nullif(trim(p_name), ''), 'Roblox game'), 100), now())
      on conflict do nothing;
  end if;

  delete from public.game_servers
    where workspace_id = ws and (seen_at < now() - interval '10 minutes'
      or (server_id = p_server and coalesce(p_total, 0) <= 0));
  if coalesce(p_total, 0) <= 0 then return true; end if;
  if not exists (select 1 from public.game_servers where workspace_id = ws and server_id = p_server)
    and (select count(*) from public.game_servers where workspace_id = ws) >= 500 then return false; end if;

  if jsonb_typeof(p_players) = 'array' and jsonb_array_length(p_players) <= 200 then
    select array_agg(distinct x.id) into ids from (
      select (e #>> '{}')::bigint as id from jsonb_array_elements(p_players) e
      where (e #>> '{}') ~ '^[0-9]{1,15}$'
    ) x where exists (select 1 from public.staff_members s
        where s.workspace_id = ws and s.roblox_user_id = x.id and s.status <> 'inactive')
      or exists (select 1 from public.workspace_members m
        where m.workspace_id = ws and m.roblox_user_id = x.id);
  end if;
  insert into public.game_servers as g
      (workspace_id, server_id, universe_id, place_id, total, staff, is_private)
    values (ws, p_server, p_universe, p_place, least(p_total, 1000), coalesce(ids, '{}'), coalesce(p_private, false))
    on conflict (workspace_id, server_id) do update set total = excluded.total,
      staff = excluded.staff, place_id = excluded.place_id, is_private = excluded.is_private, seen_at = now();
  return true;
end $$;
revoke execute on function public.mantra_game_presence(text, bigint, bigint, text, text, int, jsonb, boolean) from public;
grant execute on function public.mantra_game_presence(text, bigint, bigint, text, text, int, jsonb, boolean) to anon, authenticated, service_role;

commit;

-- v20: Interviews for the Mantra team. An admin adds a person, they read the guides, take an exam and
-- answer example tickets, and an admin sets the score. The bot gives and takes the Discord roles.
begin;

-- The guides, questions and example tickets per department. No row means the built-in ones.
create table if not exists public.interview_content (
  department text primary key check (department in ('staff', 'moderator')),
  content jsonb not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.interviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  department text not null check (department in ('staff', 'moderator')),
  name text not null check (char_length(name) between 1 and 60),
  avatar_url text,
  discord_id text not null,
  status text not null default 'training'
    check (status in ('training', 'waiting', 'passed', 'failed', 'stopped')),
  attempt int not null default 1,
  docs_read text[] not null default '{}',
  -- What they were asked and what they answered, kept as it was when they handed it in.
  exam jsonb,
  exam_score int check (exam_score between 0 and 100),
  exam_at timestamptz,
  tickets jsonb,
  tickets_at timestamptz,
  score int check (score between 0 and 100),
  feedback text check (char_length(feedback) <= 1000),
  added_by uuid references auth.users(id) on delete set null,
  added_by_name text,
  decided_by_name text,
  decided_at timestamptz,
  -- For the bot: roles still to change, how that went, and what to message them about.
  role_state text not null default 'pending' check (role_state in ('pending', 'running', 'done', 'failed')),
  role_message text,
  tell text check (tell in ('added', 'again', 'result')),
  created_at timestamptz not null default now()
);
-- One running interview per person.
create unique index if not exists interviews_running_idx on public.interviews(user_id)
  where status in ('training', 'waiting');
create index if not exists interviews_user_idx on public.interviews(user_id, created_at desc);
create index if not exists interviews_roles_idx on public.interviews(role_state) where role_state = 'pending';

do $$
declare t text;
begin
  foreach t in array array['interview_content', 'interviews'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

commit;

-- v21: The team agreement. Everyone who passes their Mantra training signs it before they start.
-- Also: a Robux price and a Roblox link for each plan.
begin;

-- Every saved text is a new version. No rows means the built-in text (version 1).
create table if not exists public.team_agreement_docs (
  version int primary key check (version > 1),
  title text not null check (char_length(title) between 1 and 100),
  body text not null check (char_length(body) between 1 and 30000),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.team_agreements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  avatar_url text,
  discord_id text,
  role text not null check (char_length(role) between 1 and 120),
  status text not null default 'waiting'
    check (status in ('waiting', 'signed', 'declined', 'cancelled')),
  interview_id uuid references public.interviews(id) on delete set null,
  -- The Mantra rank they get the moment they sign.
  rank_after text,
  asked_by uuid references auth.users(id) on delete set null,
  asked_by_name text,
  -- The text exactly as it was when they signed.
  version int,
  title text,
  body text,
  signed_name text check (char_length(signed_name) between 2 and 80),
  signature jsonb,
  ticks text[],
  answered_at timestamptz,
  -- What the bot still has to tell them, and how that went.
  tell text check (tell in ('ask', 'remind', 'signed')),
  dm_state text not null default 'waiting' check (dm_state in ('waiting', 'sent', 'closed', 'none')),
  created_at timestamptz not null default now(),
  constraint team_agreements_signed_check check (
    status <> 'signed' or (version is not null and title is not null and body is not null
      and signed_name is not null and signature is not null and ticks is not null and answered_at is not null)
  )
);
-- One open agreement per person.
create unique index if not exists team_agreements_open_idx on public.team_agreements(user_id)
  where status = 'waiting';
create index if not exists team_agreements_user_idx on public.team_agreements(user_id, created_at desc);
create index if not exists team_agreements_tell_idx on public.team_agreements(created_at) where tell is not null;

-- Nobody can change a signed copy afterwards, not even the website.
create or replace function public.mantra_keep_signed() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status = 'signed' and
    (new.user_id, new.name, new.role, new.status, new.version, new.title, new.body, new.signed_name,
      new.signature, new.ticks, new.answered_at)
    is distinct from
    (old.user_id, old.name, old.role, old.status, old.version, old.title, old.body, old.signed_name,
      old.signature, old.ticks, old.answered_at) then
    raise exception 'A signed agreement can''t be changed.';
  end if;
  return new;
end $$;
revoke execute on function public.mantra_keep_signed() from public;
drop trigger if exists team_agreements_keep_signed on public.team_agreements;
create trigger team_agreements_keep_signed before update on public.team_agreements
  for each row execute function public.mantra_keep_signed();

do $$
declare t text;
begin
  foreach t in array array['team_agreement_docs', 'team_agreements'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- Everyone who already passed is asked too. Running this again never asks anyone twice.
insert into public.team_agreements (user_id, name, avatar_url, discord_id, role, interview_id, asked_by_name, tell)
select distinct on (i.user_id) i.user_id, i.name, i.avatar_url, i.discord_id,
  case i.department when 'moderator' then 'Trial Moderator' else 'Trial Staff Member' end,
  i.id, i.decided_by_name, 'ask'
from public.interviews i
where i.status = 'passed'
  and not exists (select 1 from public.team_agreements a where a.user_id = i.user_id)
order by i.user_id, i.created_at desc;

alter table public.plan_limits
  add column if not exists robux_price int,
  add column if not exists robux_link text;
alter table public.plan_limits drop constraint if exists plan_limits_robux_check;
alter table public.plan_limits add constraint plan_limits_robux_check
  check (robux_price > 0 and robux_price <= 10000000 and robux_link ~ '^https://(www\.)?roblox\.com/');

commit;
