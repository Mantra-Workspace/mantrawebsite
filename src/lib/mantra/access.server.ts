import type { MemberRole } from "./types";
import { permsFor, type Perm, type PermSet, type RankAccess } from "./perms";
import { withRolePerms } from "./roles";
import {
  ranksFromRow,
  siteCan,
  widestRole,
  type SiteCan,
  type SiteRank,
  type SiteRoleName,
  type StaffRow,
} from "./site-ranks";

// Workspace permission checks for first-party sessions. Those sessions use the Supabase
// service-role client (row level security is bypassed), so every server function that
// touches a workspace must check membership and role here.

type Db = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: string) => any;
};

const RANK: Record<MemberRole, number> = { owner: 4, admin: 3, manager: 2, staff: 1 };

export async function workspaceRole(
  supabase: Db,
  workspaceId: string,
  userId: string,
): Promise<MemberRole | null> {
  const { data: ws } = await supabase
    .from("workspaces")
    .select("owner_id")
    .eq("id", workspaceId)
    .maybeSingle();
  if (!ws) return null;
  if ((ws as { owner_id: string }).owner_id === userId) return "owner";
  const { data: member } = await supabase
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .maybeSingle();
  return member ? (member as { role: MemberRole }).role : null;
}

export async function requireRole(
  supabase: Db,
  workspaceId: string,
  userId: string,
  min: MemberRole,
): Promise<MemberRole> {
  const role = await workspaceRole(supabase, workspaceId, userId);
  if (!role) throw new Error("Workspace not found, or you are not a member.");
  if (RANK[role] < RANK[min]) throw new Error("You don't have permission to do that.");
  return role;
}

export async function isPlatformAdmin(supabase: Db, userId: string): Promise<boolean> {
  const { data } = await supabase
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  return !!data;
}

// ------------------------------------------------------------------ site roles (Mantra team)
export type { SiteRoleName };
const SITE_RANK: Record<SiteRoleName, number> = { staff: 1, moderator: 2, admin: 3 };

/** Every rank the person has on the Mantra team, lowest first. Empty when not on it. */
export async function siteRanksOf(supabase: Db, userId: string): Promise<SiteRank[]> {
  const [admin, { data }] = await Promise.all([
    isPlatformAdmin(supabase, userId),
    // Everything, because the ranks column only exists after the v14 update.
    supabase.from("site_staff").select("*").eq("user_id", userId).maybeSingle(),
  ]);
  const ranks = ranksFromRow(data as StaffRow | null);
  return admin ? [...ranks, "admin"] : ranks;
}

/** The widest role behind their ranks. */
export async function siteRoleOf(supabase: Db, userId: string): Promise<SiteRoleName | null> {
  return widestRole(await siteRanksOf(supabase, userId));
}

export async function hasSiteCan(supabase: Db, userId: string, what: SiteCan) {
  return siteCan(await siteRanksOf(supabase, userId), what);
}

export async function requireSiteCan(supabase: Db, userId: string, what: SiteCan) {
  if (!(await hasSiteCan(supabase, userId, what)))
    throw new Error("Your ranks on the Mantra team don't allow that.");
}

export async function hasSiteRole(supabase: Db, userId: string, min: SiteRoleName) {
  const role = await siteRoleOf(supabase, userId);
  return !!role && SITE_RANK[role] >= SITE_RANK[min];
}

export async function requireSiteRole(supabase: Db, userId: string, min: SiteRoleName) {
  if (!(await hasSiteRole(supabase, userId, min)))
    throw new Error("You don't have access to this page.");
}

// ------------------------------------------------------------ per-rank permissions
/** What this person can do in the workspace (role defaults plus their Roblox rank's switches). */
export async function memberPerms(
  supabase: Db,
  workspaceId: string,
  userId: string,
): Promise<{ role: MemberRole | null; perms: PermSet }> {
  const { data: ws } = await supabase
    .from("workspaces")
    .select("owner_id, rank_access")
    .eq("id", workspaceId)
    .maybeSingle();
  if (!ws) return { role: null, perms: permsFor(null, null, null) };
  const w = ws as { owner_id: string; rank_access?: RankAccess | null };
  if (w.owner_id === userId) return { role: "owner", perms: permsFor("owner", null, null) };
  const { data: member } = await supabase
    .from("workspace_members")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .maybeSingle();
  const m = member as { role: MemberRole; roblox_rank?: number | null } | null;
  if (!m) return { role: null, perms: permsFor(null, null, null) };
  const perms = permsFor(m.role, m.roblox_rank ?? null, w.rank_access ?? {});
  if (perms.admin) return { role: m.role, perms };
  const extra = await rolePerms(supabase, workspaceId, userId, m.roblox_rank ?? null);
  return { role: m.role, perms: withRolePerms(perms, extra) };
}

/** What someone's workspace roles (Trainer, Host...) let them do on top of their rank. */
export async function rolePerms(
  supabase: Db,
  workspaceId: string,
  userId: string,
  rank: number | null,
): Promise<string[]> {
  const [roles, given] = await Promise.all([
    // Everything, because from_discord only exists after the v15 update.
    supabase.from("workspace_roles").select("*").eq("workspace_id", workspaceId),
    supabase
      .from("workspace_role_members")
      .select("role_id")
      .eq("workspace_id", workspaceId)
      .eq("user_id", userId),
  ]);
  // Not set up yet, or not readable: no extras. This can only ever give less.
  if (roles.error || given.error) return [];
  const mine = new Set(((given.data ?? []) as { role_id: string }[]).map((g) => g.role_id));
  const all = (roles.data ?? []) as {
    id: string;
    ranks: number[];
    perms: string[];
    from_discord?: boolean;
  }[];
  // Roles copied from Discord count for whoever has them there.
  if (all.some((r) => r.from_discord && r.perms.length)) {
    const { data: accounts } = await supabase
      .from("verified_accounts")
      .select("discord_id")
      .eq("user_id", userId);
    const discord = ((accounts ?? []) as { discord_id: string }[]).map((a) => a.discord_id);
    if (discord.length) {
      const { data: held } = await supabase
        .from("workspace_role_holders")
        .select("role_id")
        .eq("workspace_id", workspaceId)
        .in("discord_id", discord);
      for (const h of (held ?? []) as { role_id: string }[]) mine.add(h.role_id);
    }
  }
  return all
    .filter((r) => mine.has(r.id) || (!!rank && r.ranks.includes(rank)))
    .flatMap((r) => r.perms);
}

export async function requirePerm(supabase: Db, workspaceId: string, userId: string, perm: Perm) {
  const { role, perms } = await memberPerms(supabase, workspaceId, userId);
  if (!role) throw new Error("Workspace not found, or you are not a member.");
  if (!perms[perm]) throw new Error("You don't have permission to do that.");
  return { role, perms };
}
