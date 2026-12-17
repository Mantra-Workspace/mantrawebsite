// Row shapes for the Mantra v2 schema (docs/database.sql).
// Once Lovable applies the schema and regenerates src/integrations/supabase/types.ts,
// these can be swapped for the generated types.

export type Plan = "free" | "pro" | "ultra";
export type MemberRole = "owner" | "admin" | "manager" | "staff";

export interface DiscordRoleRef {
  id: string;
  name: string;
  color?: number;
  position?: number;
}
export interface DiscordChannelRef {
  id: string;
  name: string;
  type?: number;
}

export interface Workspace {
  id: string;
  owner_id: string;
  name: string;
  description: string | null;
  icon_url: string | null;
  plan: Plan;
  discord_server_id: string | null;
  roblox_group_id: string | null;
  roblox_group_name: string | null;
  roblox_group_icon: string | null;
  link_code: string | null;
  invite_code: string | null;
  min_staff_rank: number;
  activity_quota_minutes: number;
  nickname_template: string;
  verification_enabled: boolean;
  role_sync_enabled: boolean;
  welcome_enabled: boolean;
  verified_role_id: string | null;
  unverified_role_id: string | null;
  welcome_channel_id: string | null;
  welcome_message: string;
  log_channel_id: string | null;
  session_channel_id: string | null;
  discord_guild_name: string | null;
  discord_guild_icon: string | null;
  discord_roles: DiscordRoleRef[];
  discord_channels: DiscordChannelRef[];
  bot_connected_at: string | null;
  game_key_hash: string | null;
  alt_lock_enabled: boolean;
  alt_min_discord_days: number;
  alt_min_roblox_days: number;
  alt_require_verified: boolean;
  alt_action: "kick" | "quarantine";
  alt_quarantine_role_id: string | null;
  support_channel_id: string | null;
  support_role_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceSummary extends Workspace {
  my_role: MemberRole;
}

export interface WorkspaceMember {
  workspace_id: string;
  user_id: string;
  role: MemberRole;
  created_at: string;
  display_name: string | null;
  avatar_url: string | null;
}

export interface StaffMember {
  id: string;
  workspace_id: string;
  roblox_user_id: number;
  roblox_username: string;
  display_name: string | null;
  rank_number: number;
  rank_name: string;
  status: "active" | "loa" | "suspended" | "inactive";
  notes: string | null;
  synced_at: string;
}

export interface ActivityLog {
  id: number;
  workspace_id: string;
  roblox_user_id: number;
  roblox_username: string;
  started_at: string;
  ended_at: string;
  minutes: number;
}

export type SessionKind = "training" | "shift" | "interview" | "meeting" | "event";
export interface Session {
  id: string;
  workspace_id: string;
  title: string;
  kind: SessionKind;
  starts_at: string;
  duration_minutes: number;
  host_name: string | null;
  description: string | null;
  status: "scheduled" | "live" | "completed" | "cancelled";
  announced: boolean;
  created_at: string;
}

export interface Notice {
  id: string;
  workspace_id: string;
  member_name: string;
  reason: string;
  starts_on: string;
  ends_on: string;
  status: "pending" | "approved" | "denied";
  created_by: string | null;
  created_at: string;
}

export type ActionKind =
  "promotion" | "demotion" | "warning" | "strike" | "suspension" | "termination" | "note";
export interface StaffAction {
  id: string;
  workspace_id: string;
  target_name: string;
  target_roblox_id: number | null;
  kind: ActionKind;
  reason: string;
  from_rank: string | null;
  to_rank: string | null;
  created_by_name: string | null;
  created_at: string;
}

export interface WallPost {
  id: string;
  workspace_id: string;
  author_id: string | null;
  author_name: string;
  content: string;
  pinned: boolean;
  created_at: string;
}

export interface MantraDocument {
  id: string;
  workspace_id: string;
  title: string;
  category: string;
  content: string;
  updated_at: string;
}

export interface RoleBind {
  id: string;
  workspace_id: string;
  min_rank: number;
  max_rank: number;
  discord_role_id: string;
  discord_role_name: string | null;
}

export type BotJobKind = "sync_all" | "announce_session" | "refresh_guild" | "mod_action";
export interface BotJob {
  id: string;
  workspace_id: string;
  kind: BotJobKind;
  payload: Record<string, unknown>;
  status: "pending" | "running" | "done" | "failed";
  result: string | null;
  created_at: string;
  finished_at: string | null;
}

export interface RobloxGroupInfo {
  id: number;
  name: string;
  description: string;
  memberCount: number;
  ownerName: string | null;
  ownerId: number | null;
  iconUrl: string | null;
  roles: { id: number; name: string; rank: number; memberCount: number }[];
}

export type ModKind = "warn" | "timeout" | "kick" | "ban" | "unban" | "note" | "alt_lock";
export interface ModCase {
  id: string;
  number: number;
  workspace_id: string;
  kind: ModKind;
  target_name: string;
  target_discord_id: string | null;
  target_roblox_id: number | null;
  reason: string;
  duration_minutes: number | null;
  moderator_name: string | null;
  source: "discord" | "dashboard" | "auto";
  created_at: string;
}

export interface Ticket {
  id: string;
  number: number;
  workspace_id: string;
  subject: string;
  category: string;
  status: "open" | "answered" | "closed";
  opener_name: string;
  opener_discord_id: string | null;
  opener_avatar_url: string | null;
  discord_thread_id: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
}

export interface TicketMessage {
  id: string;
  ticket_id: string;
  author_name: string;
  author_avatar_url: string | null;
  from_staff: boolean;
  source: "discord" | "dashboard";
  content: string;
  created_at: string;
}
