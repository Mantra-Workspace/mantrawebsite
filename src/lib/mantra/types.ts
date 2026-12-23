// Row shapes for the Mantra v2 schema (docs/database.sql).
// Once Lovable applies the schema and regenerates src/integrations/supabase/types.ts,
// these can be swapped for the generated types.

/** A plan id: free, pro, ultra or a custom plan made in the admin portal. */
export type Plan = string;
import type { PermSet, RankAccess } from "./perms";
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
  pending_icon_url?: string | null;
  icon_status?: "none" | "pending" | "approved" | "rejected";
  icon_review_note?: string | null;
  plan: Plan;
  discord_server_id: string | null;
  roblox_group_id: string | null;
  roblox_group_name: string | null;
  roblox_group_icon: string | null;
  roblox_verify_code?: string | null;
  roblox_verified_at?: string | null;
  roblox_api_key_hint?: string | null;
  roblox_synced_at?: string | null;
  link_code: string | null;
  invite_code: string | null;
  min_staff_rank: number;
  activity_quota_minutes: number;
  quota_mode: QuotaMode;
  moderation_commands_enabled: boolean;
  quota_points: number;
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
  auto_flag_enabled: boolean;
  flag_words: string[];
  announce_channel_id: string | null;
  suspended_at: string | null;
  suspended_reason: string | null;
  rank_access: RankAccess;
  join_min_rank: number;
  session_types: SessionType[];
  session_reminder_minutes: number;
  command_rules: CommandRules;
  command_log_enabled: boolean;
  command_log_channel_id: string | null;
  quota_report_enabled: boolean;
  quota_report_channel_id: string | null;
  adonis_enabled: boolean;
  adonis_channel_id: string | null;
  adonis_min_rank: number;
  adonis_commands: string[];
  music_enabled: boolean;
  music_tracks: MusicTrack[];
  staff_source: "roblox" | "discord" | "both";
  staff_role_ids: string[];
  adonis_review_enabled: boolean;
  adonis_review_commands: string[];
  appeals_enabled: boolean;
  appeal_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceSummary extends Workspace {
  my_role: MemberRole;
  /** Your Roblox group rank when you last joined or were re-checked. */
  my_rank: number | null;
  my_perms: PermSet;
}

/** A kind of session the workspace runs, with the slots people can fill. */
export interface SessionType {
  name: string;
  color: SessionColor;
  slots: { name: string; count: number }[];
}
export type SessionColor = "blue" | "green" | "violet" | "amber" | "red" | "grey";
export const DEFAULT_SESSION_TYPES: SessionType[] = [
  {
    name: "Training",
    color: "blue",
    slots: [
      { name: "Co-host", count: 1 },
      { name: "Helper", count: 2 },
    ],
  },
  {
    name: "Shift",
    color: "green",
    slots: [
      { name: "Co-host", count: 1 },
      { name: "Helper", count: 3 },
    ],
  },
  { name: "Interview", color: "violet", slots: [{ name: "Interviewer", count: 1 }] },
  { name: "Meeting", color: "amber", slots: [] },
  { name: "Event", color: "red", slots: [{ name: "Helper", count: 4 }] },
];

/** A song in the workspace's Music Corner. */
export interface MusicTrack {
  title: string;
  artist: string;
  url: string | null;
  line: string | null;
  cover: string | null;
}

/** One Adonis admin command run in the game. */
export interface AdonisLog {
  id: number;
  roblox_user_id: number;
  roblox_username: string;
  roblox_rank: number | null;
  admin_level: number | null;
  command: string;
  args: string | null;
  message: string | null;
  server_id: string | null;
  created_at: string;
  posted_at: string | null;
  target_user_id?: number | null;
  target_username?: string | null;
  is_punishment?: boolean;
  review_status?: ReviewStatus;
  evidence?: Evidence[];
  evidence_note?: string | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  review_note?: string | null;
  reversal_status?: "none" | "queued" | "done" | "failed" | "not_needed";
  reversal_result?: string | null;
}

export type ReviewStatus = "none" | "needs_evidence" | "pending" | "approved" | "declined";
/** A file in the private evidence bucket (url is a short-lived signed link) or a pasted link. */
export interface Evidence {
  kind: "file" | "link";
  name: string;
  path?: string;
  type?: string;
  url: string;
  added_by?: string;
  added_at?: string;
}

export interface Appeal {
  id: string;
  workspace_id: string;
  adonis_log_id: number | null;
  mod_case_id: string | null;
  roblox_user_id: number | null;
  roblox_username: string | null;
  discord_id: string | null;
  reason: string;
  status: "pending" | "accepted" | "declined";
  decided_by_name: string | null;
  decision_note: string | null;
  created_at: string;
  decided_at: string | null;
}

/** Per-command bot rules: who may use it and whether it is logged. */
export interface CommandRule {
  enabled?: boolean;
  min_rank?: number;
  roles?: string[];
  log?: boolean;
}
export type CommandRules = Record<string, CommandRule>;

export interface WorkspaceMember {
  workspace_id: string;
  user_id: string;
  role: MemberRole;
  roblox_rank?: number | null;
  roblox_user_id?: number | null;
  roblox_username?: string | null;
  created_at: string;
  display_name: string | null;
  avatar_url: string | null;
}

export interface StaffMember {
  id: string;
  workspace_id: string;
  /** Null for Discord staff who never linked Roblox. */
  roblox_user_id: number | null;
  /** Their Roblox username, or their Discord username if they never linked Roblox. */
  roblox_username: string;
  discord_id?: string | null;
  discord_username?: string | null;
  discord_avatar?: string | null;
  source?: "roblox" | "discord";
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

export type QuotaMode = "game" | "discord" | "both";

/** A session type name from the workspace's session types (Training, Shift...). */
export type SessionKind = string;
export interface SessionSlot {
  name: string;
  user_id: string | null;
  member_name: string | null;
}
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
  host_user_id: string | null;
  slots: SessionSlot[];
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
  /** Set on polls: the answers to pick from. */
  poll_options?: string[] | null;
  poll_closes_at?: string | null;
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

export type BotJobKind =
  | "sync_all"
  | "announce_session"
  | "refresh_guild"
  | "mod_action"
  | "sync_commands"
  | "workspace_roles"
  | "import_roles";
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
