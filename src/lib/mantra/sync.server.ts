import { roleForRank, type RankAccess } from "./perms";
import { fetchGroupRank, fetchRobloxGroup, fetchRoleMembers } from "./roblox.server";
import type { serviceClient } from "./service.server";
import { nextRole, onePerPerson, type SyncMode } from "./roster";
import type { MemberRole, StaffMember, Workspace } from "./types";

// Keeps a workspace in step with its Roblox group: who is on the team, their rank, and the
// workspace role that rank gives them. Runs by itself when someone opens the workspace.

type Db = ReturnType<typeof serviceClient>;

export type SyncWorkspace = {
  id: string;
  name: string;
  owner_id: string;
  icon_url: string | null;
  roblox_group_id: string | null;
  roblox_group_name: string | null;
  roblox_group_icon: string | null;
  rank_access: RankAccess | null;
  join_min_rank: number | null;
  min_staff_rank: number | null;
  staff_source: Workspace["staff_source"] | null;
  staff_role_ids: string[] | null;
  bot_connected_at: string | null;
  suspended_at: string | null;
};

type RosterRow = Omit<StaffMember, "id" | "status" | "notes" | "display_name"> & {
  display_name?: string | null;
};

const lowestStaffRank = (ws: SyncWorkspace) => Math.max(1, ws.min_staff_rank ?? 1);

/** The workspace rules, without the person: which rank gets in, and as what. */
export async function joinCheck(ws: SyncWorkspace, robloxUserId: string | null) {
  const access = ws.rank_access ?? {};
  const min = ws.join_min_rank ?? 0;
  const ruled = Object.keys(access).length > 0;
  const none = { rank: null, roleName: null };
  if (!ws.roblox_group_id) return { ok: true as const, role: "staff" as const, ...none };
  if (!min && !ruled) {
    // Anyone may join. Their rank is only for show, so Roblox being down doesn't stop them.
    const found = robloxUserId
      ? await fetchGroupRank(ws.roblox_group_id, robloxUserId).catch(() => none)
      : none;
    return { ok: true as const, role: "staff" as const, ...found };
  }
  if (!robloxUserId) {
    return {
      ok: false as const,
      reason: "Link your Roblox account first, so we can check your rank in the group.",
      ...none,
    };
  }
  const { rank, roleName } = await fetchGroupRank(ws.roblox_group_id, robloxUserId);
  const group = ws.roblox_group_name ?? "the group";
  if (rank < min) {
    const need = (await fetchRobloxGroup(ws.roblox_group_id).catch(() => null))?.roles.find(
      (r) => r.rank >= min,
    );
    return {
      ok: false as const,
      reason:
        rank === 0
          ? `You need to be in ${group} to join this workspace.`
          : `You're ${roleName} in ${group}. This workspace needs ${need?.name ?? `rank ${min}`} or higher.`,
      rank,
      roleName,
    };
  }
  const role = roleForRank(rank, access);
  if (role === "none") {
    return {
      ok: false as const,
      reason: `Your rank in ${group} (${roleName}) doesn't have access to this workspace.`,
      rank,
      roleName,
    };
  }
  return { ok: true as const, role, rank, roleName };
}

/** Puts someone who just joined on the Team page, with their Roblox rank. */
export async function addToRoster(
  svc: Db,
  ws: SyncWorkspace,
  p: { robloxId: string; username: string; rank: number | null; roleName: string | null },
) {
  const row = rosterRow(ws, p, new Date().toISOString());
  const { error } = await svc.from("staff_members").upsert(row, {
    onConflict: "workspace_id,roblox_user_id",
    // When staff come from Discord, a rank that is already there is a Discord role: leave it.
    ignoreDuplicates: ws.staff_source === "discord",
  });
  if (error) return console.error("[sync] could not add a new member:", error.message);
  await svc
    .from("staff_members")
    .update({ status: "active" })
    .eq("workspace_id", ws.id)
    .eq("roblox_user_id", Number(p.robloxId))
    .eq("status", "inactive");
}

/** Someone left or was removed: off the team too, unless their Roblox rank makes them staff. */
export async function dropFromRoster(svc: Db, workspaceId: string, userId: string) {
  const [{ data: ws }, { data: link }] = await Promise.all([
    svc.from("workspaces").select("min_staff_rank").eq("id", workspaceId).maybeSingle(),
    svc.from("verified_accounts").select("roblox_user_id").eq("user_id", userId).limit(1),
  ]);
  const robloxId = ((link ?? []) as { roblox_user_id: number }[])[0]?.roblox_user_id;
  if (!ws || !robloxId) return;
  await svc
    .from("staff_members")
    .update({ status: "inactive" })
    .eq("workspace_id", workspaceId)
    .eq("roblox_user_id", robloxId)
    .eq("source", "roblox")
    .lt("rank_number", lowestStaffRank(ws as SyncWorkspace));
}

function rosterRow(
  ws: SyncWorkspace,
  p: { robloxId: string; username: string; rank: number | null; roleName: string | null },
  now: string,
): RosterRow {
  return {
    workspace_id: ws.id,
    roblox_user_id: Number(p.robloxId),
    roblox_username: p.username,
    rank_number: p.rank ?? 0,
    rank_name: p.rank ? (p.roleName ?? `Rank ${p.rank}`) : "No group rank",
    synced_at: now,
  };
}

/** Re-checks the Roblox rank of everyone with access, and gives them the role it should have. */
export async function syncMembers(svc: Db, ws: SyncWorkspace, mode: SyncMode) {
  const { data: rows, error } = await svc
    .from("workspace_members")
    .select("user_id, role, roblox_rank")
    .eq("workspace_id", ws.id)
    .order("rank_checked_at", { ascending: true, nullsFirst: true })
    .limit(500);
  if (error) throw new Error("Members could not be loaded.");
  type Member = { user_id: string; role: MemberRole; roblox_rank: number | null };
  const members = (rows ?? []) as Member[];
  const { data: links } = await svc
    .from("verified_accounts")
    .select("user_id, roblox_user_id, roblox_username")
    .in(
      "user_id",
      members.map((m) => m.user_id),
    );
  type Link = { user_id: string; roblox_user_id: number; roblox_username: string };
  const linkOf = new Map(((links ?? []) as Link[]).map((l) => [l.user_id, l]));
  const result = { checked: 0, changed: 0, removed: 0, skipped: 0 };
  const people: Parameters<typeof rosterRow>[1][] = [];
  const queue = [...members];
  const work = async () => {
    for (let m = queue.shift(); m; m = queue.shift()) {
      const owner = m.role === "owner" || m.user_id === ws.owner_id;
      if (!owner) result.checked++;
      const link = linkOf.get(m.user_id);
      const found =
        link && ws.roblox_group_id
          ? await fetchGroupRank(ws.roblox_group_id, String(link.roblox_user_id)).catch(() => null)
          : null;
      const person = link && {
        robloxId: String(link.roblox_user_id),
        username: link.roblox_username,
        rank: found?.rank ?? m.roblox_rank,
        roleName: found?.roleName ?? null,
      };
      if (!link || !found) {
        if (!owner) result.skipped++;
        // Without a group there is no rank to look up, but they are still on the team.
        if (person && !ws.roblox_group_id) people.push(person);
        continue;
      }
      const role = owner ? m.role : nextRole(m, found.rank, ws, mode);
      if (role === "remove") {
        const { error: gone } = await svc
          .from("workspace_members")
          .delete()
          .eq("workspace_id", ws.id)
          .eq("user_id", m.user_id);
        if (!gone) result.removed++;
        continue;
      }
      const { error: saved } = await svc
        .from("workspace_members")
        .update({
          roblox_rank: found.rank,
          roblox_user_id: link.roblox_user_id,
          rank_checked_at: new Date().toISOString(),
          ...(role !== m.role ? { role } : {}),
        })
        .eq("workspace_id", ws.id)
        .eq("user_id", m.user_id);
      if (saved) {
        result.skipped++;
        continue;
      }
      if (role !== m.role) result.changed++;
      people.push(person!);
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  return { ...result, people };
}

/**
 * Fills the Team page: everyone from the lowest staff rank up, plus everyone with access to the
 * workspace. `strict` also retires people added by hand who have no staff rank.
 */
export async function syncTeam(
  svc: Db,
  ws: SyncWorkspace,
  members: Awaited<ReturnType<typeof syncMembers>>["people"],
  strict: boolean,
) {
  const now = new Date().toISOString();
  const table = () => svc.from("staff_members");
  const save = async (rows: RosterRow[], ignoreDuplicates = false) => {
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await table().upsert(rows.slice(i, i + 500), {
        onConflict: "workspace_id,roblox_user_id",
        ignoreDuplicates,
      });
      if (error) {
        console.error("[sync] roster:", error.message);
        throw new Error("The roster could not be saved.");
      }
    }
  };
  const joined = onePerPerson(members.map((p) => rosterRow(ws, p, now)));
  if (ws.staff_source === "discord" || !ws.roblox_group_id) {
    await save(joined, true);
    return { synced: joined.length, roles: 0 };
  }
  const groupId = ws.roblox_group_id;
  const group = await fetchRobloxGroup(groupId);
  // Every rank from the lowest staff rank up to and including the owner (255).
  const staffRoles = group.roles
    .filter((r) => r.rank >= lowestStaffRank(ws) && r.memberCount > 0)
    .sort((a, b) => b.rank - a.rank);
  const rows: RosterRow[] = [];
  // A few ranks at a time keeps it quick without tripping Roblox's rate limit.
  for (let i = 0; i < staffRoles.length && rows.length < 2000; i += 4) {
    const results = await Promise.all(
      staffRoles
        .slice(i, i + 4)
        .map((role) => fetchRoleMembers(groupId, role.id, 500).then((users) => ({ role, users }))),
    );
    for (const { role, users } of results)
      for (const u of users)
        rows.push({
          workspace_id: ws.id,
          roblox_user_id: u.userId,
          roblox_username: u.username,
          display_name: u.displayName,
          rank_number: role.rank,
          rank_name: role.name,
          synced_at: now,
        });
  }
  const people = onePerPerson(rows);
  const ranked = new Set(people.map((p) => p.roblox_user_id));
  await save(people);
  // Saved on their own: they have no display name here, and an empty one would wipe a saved one.
  await save(joined.filter((p) => !ranked.has(p.roblox_user_id)));
  // Everyone synced in this run carries this run's timestamp, so no ID lists go in the URL.
  // Back on a staff rank: active again. Not seen this run: no longer staff, so inactive.
  await table()
    .update({ status: "active" })
    .eq("workspace_id", ws.id)
    .eq("synced_at", now)
    .eq("status", "inactive");
  if (rows.length) {
    let gone = table()
      .update({ status: "inactive" })
      .eq("workspace_id", ws.id)
      .eq("source", "roblox")
      .lt("synced_at", now)
      .neq("status", "inactive");
    if (!strict) gone = gone.gte("rank_number", lowestStaffRank(ws));
    await gone;
  }
  return {
    synced: new Set([...ranked, ...joined.map((p) => p.roblox_user_id)]).size,
    roles: staffRoles.length,
  };
}

export async function loadSyncWorkspace(svc: Db, workspaceId: string) {
  const { data } = await svc.from("workspaces").select("*").eq("id", workspaceId).maybeSingle();
  if (!data) throw new Error("Workspace not found, or you are not a member.");
  return data as unknown as SyncWorkspace;
}

export const SYNC_EVERY_MS = 10 * 60_000;

/** The sync nobody has to press a button for. Does nothing if one ran in the last ten minutes. */
export async function autoSync(svc: Db, workspaceId: string) {
  const ws = await loadSyncWorkspace(svc, workspaceId);
  if (ws.suspended_at) return { ran: false };
  // The owner never joins through an invite, so the time on their row is the last full sync.
  const { data: owner } = await svc
    .from("workspace_members")
    .select("rank_checked_at")
    .eq("workspace_id", ws.id)
    .eq("user_id", ws.owner_id)
    .maybeSingle();
  if (!owner) return { ran: false };
  const last = (owner as { rank_checked_at: string | null }).rank_checked_at;
  if (last && Date.now() - Date.parse(last) < SYNC_EVERY_MS) return { ran: false };
  // Taken before the work starts, so two people opening it together don't both sync.
  await svc
    .from("workspace_members")
    .update({ rank_checked_at: new Date().toISOString() })
    .eq("workspace_id", ws.id)
    .eq("user_id", ws.owner_id);
  const members = await syncMembers(svc, ws, "auto");
  await syncTeam(svc, ws, members.people, false);
  if (ws.staff_source !== "roblox" && ws.bot_connected_at && ws.staff_role_ids?.length) {
    // The bot reads Discord roles. One job at a time, so they don't pile up while it's offline.
    const { data: waiting } = await svc
      .from("bot_jobs")
      .select("id")
      .eq("workspace_id", ws.id)
      .eq("kind", "sync_staff")
      .eq("status", "pending")
      .limit(1);
    if (!waiting?.length)
      await svc.from("bot_jobs").insert({ workspace_id: ws.id, kind: "sync_staff", payload: {} });
  }
  return { ran: true };
}
