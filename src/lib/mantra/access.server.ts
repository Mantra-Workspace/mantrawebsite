import type { MemberRole } from "./types";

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
export type SiteRoleName = "admin" | "moderator" | "staff";
const SITE_RANK: Record<SiteRoleName, number> = { staff: 1, moderator: 2, admin: 3 };

/** The signed-in person's role on the Mantra team, or null. */
export async function siteRoleOf(supabase: Db, userId: string): Promise<SiteRoleName | null> {
  if (await isPlatformAdmin(supabase, userId)) return "admin";
  const { data } = await supabase
    .from("site_staff")
    .select("role")
    .eq("user_id", userId)
    .maybeSingle();
  const role = (data as { role?: string } | null)?.role;
  return role === "moderator" || role === "staff" ? role : null;
}

export async function hasSiteRole(supabase: Db, userId: string, min: SiteRoleName) {
  const role = await siteRoleOf(supabase, userId);
  return !!role && SITE_RANK[role] >= SITE_RANK[min];
}

export async function requireSiteRole(supabase: Db, userId: string, min: SiteRoleName) {
  if (!(await hasSiteRole(supabase, userId, min)))
    throw new Error("You don't have access to this page.");
}
