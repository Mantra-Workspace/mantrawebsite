import type { MemberRole } from "./types";

// What people can do in a workspace. Each Roblox rank gets a workspace role (which sets the
// defaults below), and admins can switch single permissions on or off for a rank on top.
// Shared by the server checks and the UI.

export type Perm =
  | "sessions"
  | "attend"
  | "leave_request"
  | "leave_review"
  | "records"
  | "moderation"
  | "review"
  | "announce"
  | "documents"
  | "wall"
  | "activity"
  | "trainings"
  | "tasks"
  | "message"
  | "channels"
  | "admin";

export const PERMS: { key: Perm; label: string; text: string }[] = [
  {
    key: "sessions",
    label: "Plan sessions",
    text: "Create shifts and trainings, and assign slots",
  },
  { key: "attend", label: "Sign up for slots", text: "Claim co-host and helper slots on sessions" },
  { key: "leave_request", label: "Request leave", text: "Ask for time off" },
  { key: "leave_review", label: "Review leave", text: "Approve or decline leave requests" },
  { key: "records", label: "Staff records", text: "Promotions, warnings and notes on staff" },
  { key: "moderation", label: "Moderation cases", text: "Open and close Discord moderation cases" },
  {
    key: "review",
    label: "Review punishments",
    text: "Approve or decline in-game punishments and appeals",
  },
  { key: "announce", label: "Announcements", text: "Post announcements and pin wall posts" },
  { key: "documents", label: "Documents", text: "Write and edit handbooks and guides" },
  { key: "wall", label: "Team wall", text: "Post on the team wall" },
  {
    key: "activity",
    label: "See everyone's activity",
    text: "Not just their own minutes and points",
  },
  { key: "trainings", label: "Trainings", text: "Add trainings and mark who passed or failed" },
  { key: "tasks", label: "Give out tasks", text: "Give people tasks and check their proof" },
  { key: "message", label: "Message staff", text: "Write privately to one person on the team" },
  {
    key: "channels",
    label: "Channels",
    text: "Make channels, delete messages, and mute or time out people in them",
  },
  { key: "admin", label: "Admin", text: "Full control: settings, bot, roles and plan" },
];

export type AccessRole = "none" | "staff" | "manager" | "admin";
export const ACCESS_ROLES: { value: AccessRole; label: string; hint: string }[] = [
  { value: "none", label: "No access", hint: "Can't join this workspace" },
  { value: "staff", label: "Staff", hint: "Sessions, leave and the wall" },
  { value: "manager", label: "Manager", hint: "Runs sessions, leave, records and posts" },
  { value: "admin", label: "Admin", hint: "Everything, including settings and the bot" },
];

const STAFF: Perm[] = ["attend", "leave_request", "wall"];
const MANAGER: Perm[] = [
  ...STAFF,
  "sessions",
  "leave_review",
  "records",
  "moderation",
  "announce",
  "documents",
  "activity",
  "trainings",
  "tasks",
  "message",
  "channels",
];
export const ROLE_DEFAULTS: Record<"staff" | "manager" | "admin", Perm[]> = {
  staff: STAFF,
  manager: MANAGER,
  admin: PERMS.map((p) => p.key),
};

export interface RankRule {
  role: AccessRole;
  perms?: Partial<Record<Perm, boolean>>;
}
/** Keyed by Roblox rank number (as a string, it's stored as JSON). */
export type RankAccess = Record<string, RankRule>;

export type PermSet = Record<Perm, boolean>;

const all = (v: boolean) => Object.fromEntries(PERMS.map((p) => [p.key, v])) as PermSet;

/** A role's permissions with a rank's switches on top. */
export function permsForRule(role: Exclude<AccessRole, "none">, rule?: RankRule | null): PermSet {
  if (role === "admin" || rule?.perms?.admin) return all(true);
  const out = all(false);
  for (const p of ROLE_DEFAULTS[role]) out[p] = true;
  for (const [k, v] of Object.entries(rule?.perms ?? {})) {
    if (k in out && typeof v === "boolean") out[k as Perm] = v;
  }
  return out;
}

/**
 * What one member can do. Owners and admins can do everything. Everyone else gets their
 * workspace role's defaults, plus any switches set on their Roblox rank.
 */
export function permsFor(
  role: MemberRole | null,
  robloxRank: number | null | undefined,
  access: RankAccess | null | undefined,
): PermSet {
  if (!role) return all(false);
  if (role === "owner" || role === "admin") return all(true);
  const rule = robloxRank != null ? access?.[String(robloxRank)] : undefined;
  return permsForRule(role, rule ?? null);
}

/** The workspace role a Roblox rank gets when someone joins or is re-checked. */
export function roleForRank(rank: number, access: RankAccess | null | undefined): AccessRole {
  return access?.[String(rank)]?.role ?? "staff";
}
