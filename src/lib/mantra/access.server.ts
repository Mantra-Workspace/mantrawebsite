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
