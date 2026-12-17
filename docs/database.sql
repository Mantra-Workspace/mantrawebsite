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
create policy profiles_read on public.profiles for select to authenticated using ((select auth.uid()) = id);
drop policy if exists profiles_update on public.profiles;
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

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
    where m.workspace_id = ws and m.user_id = (select auth.uid())
      and public.mantra_role_rank(m.role) >= public.mantra_role_rank(min_role)
  ) or exists (
    select 1 from public.workspaces w where w.id = ws and w.owner_id = (select auth.uid())
  )
$$;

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
  using (owner_id = (select auth.uid()) or public.mantra_has_role(id, 'staff'));
drop policy if exists workspaces_insert on public.workspaces;
create policy workspaces_insert on public.workspaces for insert to authenticated
  with check ((select auth.uid()) = owner_id);
drop policy if exists workspaces_update on public.workspaces;
create policy workspaces_update on public.workspaces for update to authenticated
  using (public.mantra_has_role(id, 'admin')) with check (public.mantra_has_role(id, 'admin'));
drop policy if exists workspaces_delete on public.workspaces;
create policy workspaces_delete on public.workspaces for delete to authenticated
  using ((select auth.uid()) = owner_id);

alter table public.workspace_members enable row level security;
grant select, insert, update, delete on public.workspace_members to authenticated;
grant all on public.workspace_members to service_role;
drop policy if exists members_read on public.workspace_members;
create policy members_read on public.workspace_members for select to authenticated
  using (public.mantra_has_role(workspace_id, 'staff'));
drop policy if exists members_manage on public.workspace_members;
create policy members_manage on public.workspace_members for all to authenticated
  using (public.mantra_has_role(workspace_id, 'admin') and role <> 'owner')
  with check (public.mantra_has_role(workspace_id, 'admin') and role <> 'owner');
drop policy if exists members_leave on public.workspace_members;
create policy members_leave on public.workspace_members for delete to authenticated
  using (user_id = (select auth.uid()) and role <> 'owner');

-- Teammates can see each other's display name and avatar.
drop policy if exists profiles_teammates_read on public.profiles;
create policy profiles_teammates_read on public.profiles for select to authenticated using (
  exists (
    select 1 from public.workspace_members a
    join public.workspace_members b on a.workspace_id = b.workspace_id
    where a.user_id = (select auth.uid()) and b.user_id = profiles.id
  )
);

-- Join a workspace with its invite code.
create or replace function public.mantra_join_workspace(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  if (select auth.uid()) is null then raise exception 'Sign in first'; end if;
  select id into ws from public.workspaces where invite_code = lower(trim(p_code));
  if ws is null then raise exception 'That invite code does not exist'; end if;
  insert into public.workspace_members (workspace_id, user_id, role)
  values (ws, (select auth.uid()), 'staff') on conflict do nothing;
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
  using (user_id = (select auth.uid()));

-- Link the signed-in user's Discord and Roblox identities.
create or replace function public.mantra_verify_self() returns public.verified_accounts
language plpgsql security definer set search_path = public, auth as $$
declare d text; r text; rname text; rec public.verified_accounts;
begin
  select provider_id into d from auth.identities
    where user_id = (select auth.uid()) and provider = 'discord' limit 1;
  select provider_id,
         coalesce(identity_data->>'preferred_username', identity_data->>'nickname', identity_data->>'name')
    into r, rname
    from auth.identities
    where user_id = (select auth.uid()) and provider in ('custom:roblox', 'roblox') limit 1;
  if d is null or r is null then raise exception 'Link both your Discord and Roblox accounts first'; end if;
  insert into public.verified_accounts (discord_id, roblox_user_id, roblox_username, user_id, method, verified_at)
  values (d, r::bigint, coalesce(rname, 'Unknown'), (select auth.uid()), 'oauth', now())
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
  created_by uuid default auth.uid(),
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
  created_by uuid default auth.uid(),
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
  created_by uuid default auth.uid(),
  created_by_name text,
  created_at timestamptz not null default now()
);

-- Team wall.
create table if not exists public.wall_posts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  author_id uuid default auth.uid(),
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
  updated_by uuid default auth.uid(),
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
  created_by uuid default auth.uid(),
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
  check (kind in ('sync_all', 'announce_session', 'refresh_guild', 'mod_action'));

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
    execute format('create policy %I on public.%I for select to authenticated using (public.mantra_has_role(workspace_id, ''staff''))', t || '_read', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.mantra_has_role(workspace_id, %L)) with check (public.mantra_has_role(workspace_id, %L))', t || '_write', t, w, w);
  end loop;
end $$;

-- Notices: any member can file one; managers review.
alter table public.notices enable row level security;
grant select, insert, update, delete on public.notices to authenticated;
grant all on public.notices to service_role;
drop policy if exists notices_read on public.notices;
create policy notices_read on public.notices for select to authenticated using (public.mantra_has_role(workspace_id, 'staff'));
drop policy if exists notices_insert on public.notices;
create policy notices_insert on public.notices for insert to authenticated
  with check (public.mantra_has_role(workspace_id, 'staff') and status = 'pending');
drop policy if exists notices_review on public.notices;
create policy notices_review on public.notices for update to authenticated
  using (public.mantra_has_role(workspace_id, 'manager')) with check (public.mantra_has_role(workspace_id, 'manager'));
drop policy if exists notices_delete on public.notices;
create policy notices_delete on public.notices for delete to authenticated
  using (public.mantra_has_role(workspace_id, 'manager') or created_by = (select auth.uid()));

-- Wall: members post; authors or managers remove.
alter table public.wall_posts enable row level security;
grant select, insert, update, delete on public.wall_posts to authenticated;
grant all on public.wall_posts to service_role;
drop policy if exists wall_read on public.wall_posts;
create policy wall_read on public.wall_posts for select to authenticated using (public.mantra_has_role(workspace_id, 'staff'));
drop policy if exists wall_insert on public.wall_posts;
create policy wall_insert on public.wall_posts for insert to authenticated
  with check (public.mantra_has_role(workspace_id, 'staff') and author_id = (select auth.uid()));
drop policy if exists wall_update on public.wall_posts;
create policy wall_update on public.wall_posts for update to authenticated
  using (public.mantra_has_role(workspace_id, 'manager')) with check (public.mantra_has_role(workspace_id, 'manager'));
drop policy if exists wall_delete on public.wall_posts;
create policy wall_delete on public.wall_posts for delete to authenticated
  using (author_id = (select auth.uid()) or public.mantra_has_role(workspace_id, 'manager'));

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
  select exists (select 1 from public.platform_admins where user_id = (select auth.uid()))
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
  if p_user = (select auth.uid()) and not p_admin then raise exception 'You cannot remove your own admin access'; end if;
  if p_admin then
    insert into public.platform_admins (user_id, added_by) values (p_user, (select auth.uid())) on conflict do nothing;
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


-- ---------------------------------------------------------------------
-- Website support (Support Central)
-- Anyone with an account can open a ticket. They see only their own tickets;
-- site admins see and answer all of them from the admin portal.
-- ---------------------------------------------------------------------
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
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
  author_id uuid default auth.uid() references auth.users(id) on delete set null,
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
  using (user_id = (select auth.uid()) or public.mantra_is_platform_admin());
drop policy if exists support_tickets_insert on public.support_tickets;
create policy support_tickets_insert on public.support_tickets for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'open');
drop policy if exists support_tickets_update on public.support_tickets;
create policy support_tickets_update on public.support_tickets for update to authenticated
  using (user_id = (select auth.uid()) or public.mantra_is_platform_admin())
  with check (user_id = (select auth.uid()) or public.mantra_is_platform_admin());

drop policy if exists support_messages_read on public.support_messages;
create policy support_messages_read on public.support_messages for select to authenticated using (
  exists (select 1 from public.support_tickets t where t.id = ticket_id
          and (t.user_id = (select auth.uid()) or public.mantra_is_platform_admin()))
);
drop policy if exists support_messages_insert on public.support_messages;
create policy support_messages_insert on public.support_messages for insert to authenticated with check (
  author_id = (select auth.uid()) and (
    -- the person who opened the ticket, writing as themselves
    (from_staff = false and exists (select 1 from public.support_tickets t
       where t.id = ticket_id and t.user_id = (select auth.uid()) and t.status <> 'closed'))
    -- or a site admin, writing as staff
    or (from_staff = true and public.mantra_is_platform_admin())
  )
);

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
grant execute on function public.mantra_admin_exists() to anon;
revoke execute on function public.mantra_add_owner_member() from authenticated;
revoke execute on function public.mantra_create_profile() from authenticated;
grant execute on function public.mantra_log_activity(text, bigint, text, timestamptz, timestamptz) to anon;
revoke execute on function public.mantra_add_owner_member() from public, anon, authenticated;
grant execute on function public.mantra_join_workspace(text) to authenticated;
grant execute on function public.mantra_rotate_invite(uuid) to authenticated;
grant execute on function public.mantra_rotate_game_key(uuid) to authenticated;
grant execute on function public.mantra_verify_self() to authenticated;

commit;
