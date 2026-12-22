import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { hasSiteRole, memberPerms, requirePerm, requireRole } from "./access.server";
import { permsFor, roleForRank, type Perm, type RankAccess } from "./perms";
import { serviceClient } from "./service.server";
import {
  fetchHeadshots,
  fetchRobloxGroup,
  fetchRoleMembers,
  fetchUserGroups,
} from "./roblox.server";
import { POINTS_PER_MESSAGE, POINTS_PER_MINUTE } from "./points";
import { trelloCard } from "./trello.server";
import { DEFAULT_SESSION_TYPES } from "./types";
import type {
  ActivityLog,
  MemberRole,
  QuotaMode,
  StaffMember,
  Workspace,
  WorkspaceMember,
  WorkspaceSummary,
} from "./types";
import { onePerPerson } from "./roster";

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------
type PgError = { code?: string; message?: string } | null;

/** Turns a Supabase error into a message a person can act on. */
function fail(error: PgError, fallback: string): never {
  const code = error?.code ?? "";
  if (code === "42P01" || code === "PGRST205" || code === "PGRST202" || code === "42703") {
    throw new Error("Mantra database update pending: apply docs/database.sql through Lovable.");
  }
  if (code === "42501" || code === "PGRST301") {
    // Say which rule refused it (e.g. "row-level security policy for table workspaces").
    const detail = error?.message?.match(
      /(row-level security policy for table "?\w+"?|permission denied for \w+ \w+)/,
    )?.[1];
    throw new Error(`You don't have permission to do that${detail ? ` (${detail})` : ""}.`);
  }
  if (error?.message && code === "P0001") throw new Error(error.message);
  throw new Error(fallback);
}

const id = z.string().uuid();
const snowflake = z.string().regex(/^\d{17,20}$/, "Enter a valid Discord ID (17 to 20 digits).");
const groupId = z.string().regex(/^\d{1,12}$/, "Enter a numeric Roblox group ID.");

// ---------------------------------------------------------------------------------------------
// Workspaces
// ---------------------------------------------------------------------------------------------
export const listMyWorkspaces = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("workspace_members")
      .select("*, workspace:workspaces(*)")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false });
    if (error) {
      // Before the v2 schema exists, fall back to owned workspaces.
      const owned = await context.supabase
        .from("workspaces")
        .select("*")
        .eq("owner_id", context.userId);
      if (owned.error) fail(owned.error, "Your workspaces could not be loaded.");
      return (owned.data as Workspace[]).map((w) => ({
        ...w,
        my_role: "owner" as const,
        my_rank: null,
        my_perms: permsFor("owner", null, null),
      }));
    }
    return (
      data as unknown as {
        role: MemberRole;
        roblox_rank?: number | null;
        workspace: Workspace | null;
      }[]
    )
      .filter((r) => r.workspace)
      .map((r) => ({
        ...(r.workspace as Workspace),
        my_role: r.role,
        my_rank: r.roblox_rank ?? null,
        my_perms: permsFor(r.role, r.roblox_rank ?? null, r.workspace?.rank_access ?? {}),
      })) satisfies WorkspaceSummary[];
  });

export const getWorkspace = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const { data: ws, error } = await context.supabase
      .from("workspaces")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (error) fail(error, "This workspace could not be loaded.");
    if (!ws) throw new Error("Workspace not found, or you are not a member.");
    const workspace = ws as Workspace;
    const member = await context.supabase
      .from("workspace_members")
      .select("*")
      .eq("workspace_id", data.id)
      .eq("user_id", context.userId)
      .maybeSingle();
    const m = member.data as { role: MemberRole; roblox_rank?: number | null } | null;
    const role: MemberRole | null =
      workspace.owner_id === context.userId ? "owner" : m ? m.role : null;
    if (!role) throw new Error("Workspace not found, or you are not a member.");
    return {
      ...workspace,
      discord_roles: workspace.discord_roles ?? [],
      discord_channels: workspace.discord_channels ?? [],
      rank_access: workspace.rank_access ?? {},
      join_min_rank: workspace.join_min_rank ?? 0,
      session_types: workspace.session_types?.length
        ? workspace.session_types
        : DEFAULT_SESSION_TYPES,
      session_reminder_minutes: workspace.session_reminder_minutes ?? 15,
      command_rules: workspace.command_rules ?? {},
      command_log_enabled: workspace.command_log_enabled ?? true,
      adonis_enabled: workspace.adonis_enabled ?? false,
      adonis_min_rank: workspace.adonis_min_rank ?? 0,
      adonis_commands: workspace.adonis_commands ?? [],
      adonis_review_enabled: workspace.adonis_review_enabled ?? true,
      adonis_review_commands: workspace.adonis_review_commands ?? [],
      appeals_enabled: workspace.appeals_enabled ?? true,
      staff_source: workspace.staff_source ?? (workspace.roblox_group_id ? "roblox" : "discord"),
      staff_role_ids: workspace.staff_role_ids ?? [],
      music_enabled: workspace.music_enabled ?? true,
      music_tracks: workspace.music_tracks ?? [],
      my_role: role,
      my_rank: m?.roblox_rank ?? null,
      my_perms: permsFor(role, m?.roblox_rank ?? null, (workspace.rank_access ?? {}) as RankAccess),
    } as WorkspaceSummary;
  });

export const createWorkspaceInput = z.object({
  name: z.string().trim().min(2, "Use at least 2 characters.").max(60),
  description: z.string().trim().max(200).optional(),
  /** roblox: group only, discord: server only, both: group now and server via /setup. */
  kind: z.enum(["roblox", "discord", "both"]).default("both"),
  roblox_group_id: groupId.optional(),
  discord_server_id: snowflake.optional().or(z.literal("")),
});

export const createWorkspace = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(createWorkspaceInput)
  .handler(async ({ context, data }) => {
    const { data: settings } = await context.supabase
      .from("site_settings")
      .select("workspace_creation_enabled")
      .eq("id", 1)
      .maybeSingle();
    if (
      (settings as { workspace_creation_enabled?: boolean } | null)?.workspace_creation_enabled ===
        false &&
      !(await hasSiteRole(context.supabase, context.userId, "admin"))
    )
      throw new Error("New workspaces are paused right now. Check back soon.");
    if (data.kind !== "discord" && !data.roblox_group_id)
      throw new Error("Pick your Roblox group first.");
    const groupId = data.kind === "discord" ? null : (data.roblox_group_id ?? null);
    const group = groupId ? await fetchRobloxGroup(groupId).catch(() => null) : null;
    const base = {
      owner_id: context.userId,
      name: data.name,
      roblox_group_id: groupId,
      discord_server_id: data.discord_server_id || null,
    };
    const extended = {
      ...base,
      description: data.description ?? null,
      roblox_group_name: group?.name ?? null,
      roblox_group_icon: group?.iconUrl ?? null,
    };
    // Insert without asking for the row back, then read it in a second query. Asking for it in
    // the same statement makes Postgres check the read rule before the owner's membership row
    // exists, which some databases reject as a row-level security error.
    const newId = crypto.randomUUID();
    let ins = await context.supabase.from("workspaces").insert({ id: newId, ...extended });
    if (ins.error?.code === "PGRST204" || ins.error?.code === "42703") {
      // v2 columns are not there yet: save the basics.
      ins = await context.supabase.from("workspaces").insert({ id: newId, ...base });
    }
    if (ins.error) fail(ins.error, "Your workspace could not be created.");
    // Discord-only groups take their staff list from Discord roles. Ignored on older databases.
    if (data.kind === "discord") {
      await context.supabase.from("workspaces").update({ staff_source: "discord" }).eq("id", newId);
    }
    const { data: row, error } = await context.supabase
      .from("workspaces")
      .select("*")
      .eq("id", newId)
      .maybeSingle();
    if (error) fail(error, "Your workspace was created but could not be loaded.");
    return (row ?? { id: newId, ...base }) as Workspace;
  });

const rankRule = z.object({
  role: z.enum(["none", "staff", "manager", "admin"]),
  perms: z.record(z.string(), z.boolean()).optional(),
});
const sessionTypeSchema = z.object({
  name: z.string().trim().min(1).max(40),
  color: z.enum(["blue", "green", "violet", "amber", "red", "grey"]),
  slots: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(30),
        count: z.number().int().min(1).max(20),
      }),
    )
    .max(8),
});
const commandRule = z.object({
  enabled: z.boolean().optional(),
  min_rank: z.number().int().min(0).max(255).optional(),
  roles: z.array(snowflake).max(25).optional(),
  log: z.boolean().optional(),
});

const workspacePatch = z
  .object({
    name: z.string().trim().min(2).max(60),
    description: z.string().trim().max(200).nullable(),
    roblox_group_id: groupId,
    discord_server_id: snowflake.nullable(),
    min_staff_rank: z.number().int().min(0).max(255),
    activity_quota_minutes: z.number().int().min(0).max(10080),
    quota_mode: z.enum(["game", "discord", "both"]),
    quota_points: z.number().int().min(0).max(100000),
    nickname_template: z.string().trim().min(1).max(60),
    verification_enabled: z.boolean(),
    role_sync_enabled: z.boolean(),
    welcome_enabled: z.boolean(),
    verified_role_id: snowflake.nullable(),
    unverified_role_id: snowflake.nullable(),
    welcome_channel_id: snowflake.nullable(),
    welcome_message: z.string().trim().min(1).max(500),
    log_channel_id: snowflake.nullable(),
    session_channel_id: snowflake.nullable(),
    alt_lock_enabled: z.boolean(),
    alt_min_discord_days: z.number().int().min(0).max(3650),
    alt_min_roblox_days: z.number().int().min(0).max(3650),
    alt_require_verified: z.boolean(),
    moderation_commands_enabled: z.boolean(),
    alt_action: z.enum(["kick", "quarantine"]),
    alt_quarantine_role_id: snowflake.nullable(),
    auto_flag_enabled: z.boolean(),
    flag_words: z.array(z.string().trim().min(2).max(40)).max(50),
    announce_channel_id: snowflake.nullable(),
    rank_access: z.record(z.string().regex(/^\d{1,3}$/), rankRule),
    join_min_rank: z.number().int().min(0).max(255),
    session_types: z.array(sessionTypeSchema).min(1).max(20),
    session_reminder_minutes: z.number().int().min(0).max(1440),
    command_rules: z.record(z.string().regex(/^[a-z0-9_-]{1,32}$/), commandRule),
    command_log_enabled: z.boolean(),
    command_log_channel_id: snowflake.nullable(),
    quota_report_enabled: z.boolean(),
    quota_report_channel_id: snowflake.nullable(),
    adonis_enabled: z.boolean(),
    adonis_channel_id: snowflake.nullable(),
    adonis_min_rank: z.number().int().min(0).max(255),
    adonis_commands: z
      .array(
        z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z0-9_:!-]{1,40}$/),
      )
      .max(100),
    adonis_review_enabled: z.boolean(),
    adonis_review_commands: z
      .array(
        z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z0-9_:!-]{1,40}$/),
      )
      .max(100),
    appeals_enabled: z.boolean(),
    staff_source: z.enum(["roblox", "discord", "both"]),
    staff_role_ids: z.array(snowflake).max(25),
    appeal_message: z.string().trim().max(500).nullable(),
    music_enabled: z.boolean(),
    music_tracks: z
      .array(
        z.object({
          title: z.string().trim().min(1).max(100),
          artist: z.string().trim().min(1).max(100),
          url: z.string().trim().url().max(500).nullable(),
          line: z.string().trim().max(200).nullable(),
          cover: z.string().trim().url().max(500).nullable(),
        }),
      )
      .max(60),
  })
  .partial();

export const updateWorkspace = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, patch: workspacePatch }))
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "admin");
    const patch: Record<string, unknown> = { ...data.patch };
    if (data.patch.roblox_group_id) {
      const group = await fetchRobloxGroup(data.patch.roblox_group_id);
      patch["roblox_group_name"] = group.name;
      patch["roblox_group_icon"] = group.iconUrl;
    }
    const { data: ws, error } = await context.supabase
      .from("workspaces")
      .update(patch)
      .eq("id", data.id)
      .select()
      .single();
    if (error) fail(error, "Settings could not be saved.");
    return ws as Workspace;
  });

export const deleteWorkspace = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase
      .from("workspaces")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (error) fail(error, "The workspace could not be deleted.");
    return { ok: true };
  });

/** Turns "abc123", "/join/abc123" or a full invite link into the code. */
function inviteCodeFrom(input: string) {
  const t = input.trim();
  const m = /\/join\/([a-z0-9-]{4,32})/i.exec(t);
  return (m?.[1] ?? t).toLowerCase();
}

/** Someone's rank in a Roblox group (0 when they aren't in it). */
async function robloxRankIn(groupId: string, robloxUserId: string) {
  const groups = await fetchUserGroups(robloxUserId);
  const g = groups.find((x) => String(x.id) === String(groupId));
  return { rank: g?.rank ?? 0, roleName: g?.roleName ?? "Guest" };
}

type InviteWorkspace = {
  id: string;
  name: string;
  icon_url: string | null;
  roblox_group_id: string | null;
  roblox_group_name: string | null;
  roblox_group_icon: string | null;
  rank_access: RankAccess | null;
  join_min_rank: number | null;
  suspended_at: string | null;
};

/** Checks the person's Roblox rank against the workspace's join rules. */
async function joinCheck(ws: InviteWorkspace, robloxUserId: string | null) {
  const access = ws.rank_access ?? {};
  const min = ws.join_min_rank ?? 0;
  const ruled = Object.keys(access).length > 0;
  if (!ws.roblox_group_id || (!min && !ruled)) {
    return { ok: true as const, role: "staff" as const, rank: null, roleName: null };
  }
  if (!robloxUserId) {
    return {
      ok: false as const,
      reason: "Link your Roblox account first, so we can check your rank in the group.",
      rank: null,
      roleName: null,
    };
  }
  const { rank, roleName } = await robloxRankIn(ws.roblox_group_id, robloxUserId);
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

const robloxIdOf = (user: { user_metadata?: Record<string, unknown> }) => {
  const v = user.user_metadata?.["roblox_id"];
  return typeof v === "string" || typeof v === "number" ? String(v) : null;
};

/** What an invite link opens, and whether the signed-in person's rank lets them in. */
export const previewInvite = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ code: z.string().trim().min(4).max(200) }))
  .handler(async ({ context, data }) => {
    const code = inviteCodeFrom(data.code);
    const { data: row } = await serviceClient()
      .from("workspaces")
      .select("*")
      .eq("invite_code", code)
      .maybeSingle();
    if (!row) return { found: false as const };
    const ws = row as InviteWorkspace;
    const { data: mine } = await context.supabase
      .from("workspace_members")
      .select("role")
      .eq("workspace_id", ws.id)
      .eq("user_id", context.userId)
      .maybeSingle();
    const check = ws.suspended_at
      ? { ok: false as const, reason: "This workspace is suspended.", rank: null, roleName: null }
      : await joinCheck(ws, robloxIdOf(context.user)).catch(() => ({
          ok: false as const,
          reason: "We couldn't reach Roblox to check your rank. Try again in a minute.",
          rank: null,
          roleName: null,
        }));
    return {
      found: true as const,
      id: ws.id,
      name: ws.name,
      icon: ws.icon_url ?? ws.roblox_group_icon,
      group: ws.roblox_group_name,
      member: !!mine,
      ...check,
    };
  });

export const joinWorkspace = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ code: z.string().trim().min(4).max(200) }))
  .handler(async ({ context, data }) => {
    const code = inviteCodeFrom(data.code);
    const svc = serviceClient();
    const { data: row, error: findError } = await svc
      .from("workspaces")
      .select("*")
      .eq("invite_code", code)
      .maybeSingle();
    if (findError) fail(findError, "That invite code did not work.");
    if (!row) throw new Error("That invite code did not work.");
    const ws = row as InviteWorkspace;
    const { data: mine } = await svc
      .from("workspace_members")
      .select("role")
      .eq("workspace_id", ws.id)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (mine) return { id: ws.id };
    const robloxId = robloxIdOf(context.user);
    const check = await joinCheck(ws, robloxId);
    if (!check.ok) throw new Error(check.reason);
    // The database checks suspensions and the plan's member limit.
    const rpc = await serviceClient(context.userId).rpc("mantra_join_workspace", {
      p_code: code,
    });
    if (rpc.error) fail(rpc.error, "That invite code did not work.");
    const patch: Record<string, unknown> = { role: check.role };
    if (check.rank !== null) {
      patch["roblox_rank"] = check.rank;
      patch["roblox_user_id"] = robloxId ? Number(robloxId) : null;
      patch["rank_checked_at"] = new Date().toISOString();
    }
    await svc
      .from("workspace_members")
      .update(patch)
      .eq("workspace_id", ws.id)
      .eq("user_id", context.userId)
      .neq("role", "owner");
    return { id: ws.id };
  });

/**
 * Re-checks everyone's Roblox rank and applies the rank access rules: roles follow ranks, and
 * (when remove is on) people whose rank has no access are taken out.
 */
export const syncMemberAccess = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, remove: z.boolean() }))
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "admin");
    const svc = serviceClient();
    const { data: row } = await svc.from("workspaces").select("*").eq("id", data.id).single();
    const ws = row as InviteWorkspace & { owner_id: string };
    if (!ws.roblox_group_id) throw new Error("Link a Roblox group first.");
    const { data: members } = await svc
      .from("workspace_members")
      .select("user_id, role")
      .eq("workspace_id", data.id);
    const list = ((members ?? []) as { user_id: string; role: MemberRole }[]).filter(
      (m) => m.role !== "owner" && m.user_id !== ws.owner_id,
    );
    const { data: links } = await svc
      .from("verified_accounts")
      .select("user_id, roblox_user_id")
      .in(
        "user_id",
        list.map((m) => m.user_id),
      );
    const robloxOf = new Map(
      ((links ?? []) as { user_id: string; roblox_user_id: number }[]).map((l) => [
        l.user_id,
        String(l.roblox_user_id),
      ]),
    );
    let changed = 0;
    let removed = 0;
    let skipped = 0;
    const queue = [...list];
    const work = async () => {
      for (let m = queue.shift(); m; m = queue.shift()) {
        const rid = robloxOf.get(m.user_id);
        if (!rid) {
          skipped++;
          continue;
        }
        const check = await joinCheck(ws, rid).catch(() => null);
        if (!check) {
          skipped++;
          continue;
        }
        const q = svc.from("workspace_members");
        if (!check.ok) {
          if (data.remove) {
            await q.delete().eq("workspace_id", data.id).eq("user_id", m.user_id);
            removed++;
          }
          continue;
        }
        const patch: Record<string, unknown> = {
          roblox_rank: check.rank,
          roblox_user_id: Number(rid),
          rank_checked_at: new Date().toISOString(),
        };
        if (check.role !== m.role) {
          patch["role"] = check.role;
          changed++;
        }
        await q.update(patch).eq("workspace_id", data.id).eq("user_id", m.user_id);
      }
    };
    await Promise.all([work(), work(), work(), work()]);
    return { checked: list.length, changed, removed, skipped };
  });

export const rotateCode = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, kind: z.enum(["invite", "game_key"]) }))
  .handler(async ({ context, data }) => {
    if (context.session === "cookie") {
      await requireRole(context.supabase, data.id, context.userId, "admin");
      const hex = (bytes: Uint8Array) =>
        [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
      if (data.kind === "invite") {
        const code = hex(crypto.getRandomValues(new Uint8Array(6))).slice(0, 8);
        const { error } = await context.supabase
          .from("workspaces")
          .update({ invite_code: code })
          .eq("id", data.id);
        if (error) fail(error, "A new code could not be generated.");
        return { code };
      }
      const key = "mk_" + hex(crypto.getRandomValues(new Uint8Array(24)));
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
      const hash = hex(new Uint8Array(digest));
      const { error } = await context.supabase
        .from("workspaces")
        .update({ game_key_hash: hash })
        .eq("id", data.id);
      if (error) fail(error, "A new code could not be generated.");
      return { code: key };
    }
    const fn = data.kind === "invite" ? "mantra_rotate_invite" : "mantra_rotate_game_key";
    const { data: code, error } = await context.supabase.rpc(fn, { ws: data.id });
    if (error) fail(error, "A new code could not be generated.");
    return { code: code as string };
  });

// ---------------------------------------------------------------------------------------------
// Team members (people with dashboard access)
// ---------------------------------------------------------------------------------------------
export const listMembers = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context.supabase, data.id, context.userId, "staff");
    const { data: rows, error } = await context.supabase
      .from("workspace_members")
      .select("*")
      .eq("workspace_id", data.id)
      .order("created_at");
    if (error) fail(error, "Members could not be loaded.");
    const members = rows as Omit<WorkspaceMember, "display_name" | "avatar_url">[];
    const { data: profiles } = await context.supabase
      .from("profiles")
      .select("*")
      .in(
        "id",
        members.map((m) => m.user_id),
      );
    type P = {
      id: string;
      display_name: string | null;
      avatar_url: string | null;
      roblox_username?: string | null;
    };
    const byId = new Map(((profiles ?? []) as P[]).map((p) => [p.id, p]));
    return members.map((m) => ({
      workspace_id: m.workspace_id,
      user_id: m.user_id,
      role: m.role,
      created_at: m.created_at,
      roblox_rank: m.roblox_rank ?? null,
      roblox_username: byId.get(m.user_id)?.roblox_username ?? null,
      display_name: byId.get(m.user_id)?.display_name ?? null,
      avatar_url: byId.get(m.user_id)?.avatar_url ?? null,
    })) satisfies WorkspaceMember[];
  });

export const setMemberRole = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({ id, userId: id, role: z.enum(["admin", "manager", "staff"]).nullable() }),
  )
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "admin");
    const q = context.supabase.from("workspace_members");
    const { error } =
      data.role === null
        ? await q
            .delete()
            .eq("workspace_id", data.id)
            .eq("user_id", data.userId)
            .neq("role", "owner")
        : await q
            .update({ role: data.role })
            .eq("workspace_id", data.id)
            .eq("user_id", data.userId)
            .neq("role", "owner");
    if (error) fail(error, "The member could not be updated.");
    return { ok: true };
  });

// ---------------------------------------------------------------------------------------------
// Roblox
// ---------------------------------------------------------------------------------------------
export const lookupRobloxGroup = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ groupId }))
  .handler(async ({ data }) => fetchRobloxGroup(data.groupId));

/**
 * The signed-in user's Roblox groups, found automatically from their Roblox login
 * (or their verified account), so they can pick one instead of typing an ID.
 */
export const myRobloxGroups = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    const identity = (context.user.identities ?? []).find((i) => i.provider.includes("roblox"));
    let robloxId = (identity?.identity_data?.["sub"] as string | undefined) ?? identity?.id ?? null;
    if (!robloxId) {
      const { data } = await context.supabase
        .from("verified_accounts")
        .select("roblox_user_id")
        .eq("user_id", context.userId)
        .maybeSingle();
      robloxId = data ? String((data as { roblox_user_id: number }).roblox_user_id) : null;
    }
    if (!robloxId || !/^\d+$/.test(robloxId)) return { linked: false, groups: [] };
    return { linked: true, groups: await fetchUserGroups(robloxId) };
  });

export const robloxHeadshots = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ userIds: z.array(z.number().int().positive()).max(500) }))
  .handler(async ({ data }) => fetchHeadshots(data.userIds));

export const syncRoster = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context.supabase, data.id, context.userId, "manager");
    const { data: ws, error } = await context.supabase
      .from("workspaces")
      .select("roblox_group_id, min_staff_rank")
      .eq("id", data.id)
      .single();
    if (error) fail(error, "The workspace could not be loaded.");
    const { roblox_group_id, min_staff_rank } = ws as Pick<
      Workspace,
      "roblox_group_id" | "min_staff_rank"
    >;
    if (!roblox_group_id) throw new Error("Link a Roblox group first.");
    const group = await fetchRobloxGroup(roblox_group_id);
    // Every rank from the lowest staff rank up to and including the owner (255).
    const staffRoles = group.roles
      .filter((r) => r.rank >= Math.max(1, min_staff_rank) && r.memberCount > 0)
      .sort((a, b) => b.rank - a.rank);
    const rows: Omit<StaffMember, "id" | "status" | "notes">[] = [];
    const now = new Date().toISOString();
    // A few ranks at a time keeps it quick without tripping Roblox's rate limit.
    for (let i = 0; i < staffRoles.length && rows.length < 2000; i += 4) {
      const batch = staffRoles.slice(i, i + 4);
      const results = await Promise.all(
        batch.map((role) =>
          fetchRoleMembers(roblox_group_id, role.id, 500).then((users) => ({ role, users })),
        ),
      );
      for (const { role, users } of results) {
        for (const u of users) {
          rows.push({
            workspace_id: data.id,
            roblox_user_id: u.userId,
            roblox_username: u.username,
            display_name: u.displayName,
            rank_number: role.rank,
            rank_name: role.name,
            synced_at: now,
          });
        }
      }
    }
    const people = onePerPerson(rows);
    for (let i = 0; i < people.length; i += 500) {
      const up = await context.supabase
        .from("staff_members")
        .upsert(people.slice(i, i + 500), { onConflict: "workspace_id,roblox_user_id" });
      if (up.error) fail(up.error, "The roster could not be saved.");
    }
    // Everyone synced in this run carries this run's timestamp, so no ID lists go in the URL.
    // Back on a staff rank: active again. Not seen this run: no longer staff, so inactive.
    await context.supabase
      .from("staff_members")
      .update({ status: "active" })
      .eq("workspace_id", data.id)
      .eq("synced_at", now)
      .eq("status", "inactive");
    if (rows.length) {
      await context.supabase
        .from("staff_members")
        .update({ status: "inactive" })
        .eq("workspace_id", data.id)
        .eq("source", "roblox")
        .lt("synced_at", now)
        .neq("status", "inactive");
    }
    return { synced: people.length, roles: staffRoles.length };
  });

// ---------------------------------------------------------------------------------------------
// Activity
// ---------------------------------------------------------------------------------------------
export const activitySummary = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, days: z.number().int().min(1).max(90) }))
  .handler(async ({ context, data }) => {
    await requireRole(context.supabase, data.id, context.userId, "staff");
    const since = new Date(Date.now() - data.days * 86400000);
    const [logsRes, msgRes, wsRes] = await Promise.all([
      context.supabase
        .from("activity_logs")
        .select("roblox_user_id, roblox_username, started_at, ended_at, minutes")
        .eq("workspace_id", data.id)
        .gte("started_at", since.toISOString())
        .order("started_at", { ascending: false })
        .limit(5000),
      context.supabase
        .from("message_activity")
        .select("discord_id, roblox_user_id, roblox_username, day, messages")
        .eq("workspace_id", data.id)
        .gte("day", since.toISOString().slice(0, 10))
        .limit(5000),
      context.supabase.from("workspaces").select("quota_mode").eq("id", data.id).maybeSingle(),
    ]);
    if (logsRes.error) fail(logsRes.error, "Activity could not be loaded.");
    const mode = ((wsRes.data as { quota_mode?: QuotaMode } | null)?.quota_mode ??
      "game") as QuotaMode;
    // Before the points update is run in Supabase the message table is missing: treat it as empty.
    const msgs = (msgRes.error ? [] : msgRes.data) as {
      discord_id: string;
      roblox_user_id: number | null;
      roblox_username: string | null;
      day: string;
      messages: number;
    }[];
    const countGame = mode !== "discord";
    const countMessages = mode !== "game";
    const rows = (countGame ? logsRes.data : []) as Omit<ActivityLog, "id" | "workspace_id">[];

    type Person = {
      key: string;
      roblox_user_id: number | null;
      roblox_username: string;
      discord_id: string | null;
      minutes: number;
      messages: number;
      points: number;
      sessions: number;
      last_seen: string;
    };
    const people = new Map<string, Person>();
    const daily = new Map<string, { minutes: number; messages: number }>();
    for (let i = data.days - 1; i >= 0; i--)
      daily.set(new Date(Date.now() - i * 86400000).toISOString().slice(0, 10), {
        minutes: 0,
        messages: 0,
      });

    const personFor = (
      key: string,
      init: Omit<Person, "key" | "minutes" | "messages" | "points" | "sessions">,
    ) => {
      const p = people.get(key) ?? {
        key,
        minutes: 0,
        messages: 0,
        points: 0,
        sessions: 0,
        ...init,
      };
      people.set(key, p);
      return p;
    };
    for (const r of rows) {
      const p = personFor(`r${r.roblox_user_id}`, {
        roblox_user_id: r.roblox_user_id,
        roblox_username: r.roblox_username,
        discord_id: null,
        last_seen: r.ended_at,
      });
      p.minutes += r.minutes;
      p.sessions += 1;
      if (r.ended_at > p.last_seen) p.last_seen = r.ended_at;
      const d = daily.get(r.started_at.slice(0, 10));
      if (d) d.minutes += r.minutes;
    }
    if (countMessages) {
      for (const m of msgs) {
        const key = m.roblox_user_id ? `r${m.roblox_user_id}` : `d${m.discord_id}`;
        const p = personFor(key, {
          roblox_user_id: m.roblox_user_id,
          roblox_username: m.roblox_username ?? "Not verified",
          discord_id: m.discord_id,
          last_seen: `${m.day}T12:00:00Z`,
        });
        p.discord_id = m.discord_id;
        p.messages += m.messages;
        if (`${m.day}T12:00:00Z` > p.last_seen) p.last_seen = `${m.day}T12:00:00Z`;
        const d = daily.get(m.day);
        if (d) d.messages += m.messages;
      }
    }
    for (const p of people.values())
      p.points = p.minutes * POINTS_PER_MINUTE + p.messages * POINTS_PER_MESSAGE;
    const totalMinutes = rows.reduce((s, r) => s + r.minutes, 0);
    const totalMessages = countMessages ? msgs.reduce((s, m) => s + m.messages, 0) : 0;
    return {
      mode,
      totalMinutes,
      totalMessages,
      totalPoints: totalMinutes * POINTS_PER_MINUTE + totalMessages * POINTS_PER_MESSAGE,
      sessions: rows.length,
      people: [...people.values()].sort((a, b) => b.points - a.points),
      daily: [...daily.entries()].map(([day, d]) => ({
        day,
        minutes: d.minutes,
        messages: d.messages,
        points: d.minutes * POINTS_PER_MINUTE + d.messages * POINTS_PER_MESSAGE,
      })),
      recent: rows.slice(0, 15),
    };
  });

// ---------------------------------------------------------------------------------------------
// Generic workspace records. RLS decides who may read or write each table;
// zod decides what may be written.
// ---------------------------------------------------------------------------------------------
const iso = z.string().datetime({ offset: true });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const recordSchemas = {
  sessions: z.object({
    title: z.string().trim().min(2).max(80),
    kind: z.string().trim().min(1).max(40),
    starts_at: iso,
    duration_minutes: z.number().int().min(5).max(720),
    host_name: z.string().trim().max(40).nullable(),
    description: z.string().trim().max(1000).nullable(),
    status: z.enum(["scheduled", "live", "completed", "cancelled"]),
    host_user_id: z.string().uuid().nullable(),
    slots: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(30),
          user_id: z.string().uuid().nullable(),
          member_name: z.string().trim().max(60).nullable(),
        }),
      )
      .max(30),
  }),
  notices: z.object({
    member_name: z.string().trim().min(2).max(40),
    reason: z.string().trim().min(3).max(500),
    starts_on: day,
    ends_on: day,
    status: z.enum(["pending", "approved", "denied"]),
  }),
  staff_actions: z.object({
    target_name: z.string().trim().min(2).max(40),
    target_roblox_id: z.number().int().positive().nullable(),
    kind: z.enum([
      "promotion",
      "demotion",
      "warning",
      "strike",
      "suspension",
      "termination",
      "note",
    ]),
    reason: z.string().trim().min(3).max(1000),
    from_rank: z.string().trim().max(40).nullable(),
    to_rank: z.string().trim().max(40).nullable(),
    created_by_name: z.string().trim().max(60).nullable(),
  }),
  wall_posts: z.object({
    author_name: z.string().trim().min(1).max(60),
    content: z.string().trim().min(1).max(2000),
    pinned: z.boolean(),
  }),
  documents: z.object({
    title: z.string().trim().min(2).max(100),
    category: z.string().trim().min(2).max(40),
    content: z.string().max(50000),
  }),
  role_binds: z.object({
    min_rank: z.number().int().min(0).max(255),
    max_rank: z.number().int().min(0).max(255),
    discord_role_id: snowflake,
    discord_role_name: z.string().max(100).nullable(),
  }),
  bot_jobs: z.object({
    kind: z.enum([
      "sync_all",
      "announce_session",
      "refresh_guild",
      "mod_action",
      "sync_commands",
      "sync_staff",
    ]),
    payload: z.record(z.string(), z.unknown()),
  }),
  mod_cases: z.object({
    kind: z.enum(["warn", "timeout", "kick", "ban", "unban", "note"]),
    target_name: z.string().trim().min(1).max(60),
    target_discord_id: snowflake.nullable(),
    target_roblox_id: z.number().int().positive().nullable(),
    reason: z.string().trim().min(2).max(1000),
    duration_minutes: z.number().int().min(1).max(40320).nullable(),
    moderator_name: z.string().trim().max(60).nullable(),
    source: z.literal("dashboard"),
  }),
  staff_members: z.object({
    status: z.enum(["active", "loa", "suspended", "inactive"]),
    notes: z.string().max(1000).nullable(),
  }),
} as const;
type RecordTable = keyof typeof recordSchemas;
/** A loosely typed row; callers cast it to an interface from ./types. */
type Row = Record<string, string | number | boolean | null>;
const tableName = z.enum(Object.keys(recordSchemas) as [RecordTable, ...RecordTable[]]);

const orderBy: Record<RecordTable, { column: string; ascending: boolean }> = {
  sessions: { column: "starts_at", ascending: true },
  notices: { column: "created_at", ascending: false },
  staff_actions: { column: "created_at", ascending: false },
  wall_posts: { column: "created_at", ascending: false },
  documents: { column: "title", ascending: true },
  role_binds: { column: "min_rank", ascending: true },
  bot_jobs: { column: "created_at", ascending: false },
  staff_members: { column: "rank_number", ascending: false },
  mod_cases: { column: "created_at", ascending: false },
};

/** Which permission writing to a table needs. Creating leave and wall posts is open to staff. */
function writePerm(table: RecordTable, creating: boolean, values: Record<string, unknown>): Perm {
  switch (table) {
    case "sessions":
      return "sessions";
    case "notices":
      return creating ? "leave_request" : "leave_review";
    case "wall_posts":
      return creating ? "wall" : "announce";
    case "staff_actions":
    case "staff_members":
      return "records";
    case "documents":
      return "documents";
    case "mod_cases":
      return "moderation";
    case "bot_jobs":
      return values["kind"] === "announce_session"
        ? "sessions"
        : values["kind"] === "mod_action"
          ? "moderation"
          : "admin";
    default:
      return "admin";
  }
}

export const listRecords = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      table: tableName,
      workspaceId: id,
      limit: z.number().int().min(1).max(1000).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireRole(context.supabase, data.workspaceId, context.userId, "staff");
    const o = orderBy[data.table];
    const { data: rows, error } = await context.supabase
      .from(data.table)
      .select("*")
      .eq("workspace_id", data.workspaceId)
      .order(o.column, { ascending: o.ascending })
      .limit(data.limit ?? 200);
    if (error) fail(error, "Records could not be loaded.");
    return rows as Row[];
  });

export const saveRecord = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      table: tableName,
      workspaceId: id,
      recordId: id.optional(),
      values: z.record(z.string(), z.unknown()),
    }),
  )
  .handler(async ({ context, data }) => {
    await requirePerm(
      context.supabase,
      data.workspaceId,
      context.userId,
      writePerm(data.table, !data.recordId, data.values),
    );
    const schema = recordSchemas[data.table];
    const parsed = data.recordId
      ? schema.partial().safeParse(data.values)
      : schema.safeParse(data.values);
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the form.");
    const values = parsed.data as Record<string, unknown>;
    if (data.table === "staff_members" && !data.recordId)
      throw new Error("Staff are added by syncing the Roblox group.");
    if (data.table === "notices" && !data.recordId) values["status"] = "pending";
    if (data.table === "wall_posts" && !data.recordId) values["author_id"] = context.userId;
    if (data.table === "documents") values["updated_at"] = new Date().toISOString();
    if (data.table === "documents") values["updated_by"] = context.userId;
    if (
      !data.recordId &&
      (data.table === "sessions" ||
        data.table === "notices" ||
        data.table === "staff_actions" ||
        data.table === "bot_jobs")
    ) {
      values["created_by"] = context.userId;
    }
    const q = context.supabase.from(data.table);
    const { data: row, error } = data.recordId
      ? await q
          .update(values)
          .eq("id", data.recordId)
          .eq("workspace_id", data.workspaceId)
          .select()
          .single()
      : await q
          .insert({ ...values, workspace_id: data.workspaceId })
          .select()
          .single();
    if (error) fail(error, "That could not be saved.");
    if (!data.recordId)
      await cardForNewRecord(data.workspaceId, data.table, row as Record<string, unknown>);
    return row as Row;
  });

/** New sessions, leave requests and staff record entries can show up as Trello cards. */
async function cardForNewRecord(workspaceId: string, table: string, r: Record<string, unknown>) {
  const s = (k: string) => (r[k] === null || r[k] === undefined ? "" : String(r[k]));
  const cap = (t: string) => t.replace(/^./, (c) => c.toUpperCase());
  if (table === "sessions") {
    await trelloCard(workspaceId, "sessions", {
      name: `${cap(s("kind"))}: ${s("title")}`,
      desc: [
        s("description"),
        `Host: ${s("host_name") || "to be announced"}`,
        `Length: ${s("duration_minutes")} minutes`,
      ]
        .filter(Boolean)
        .join("\n\n"),
      due: s("starts_at") || null,
    });
  } else if (table === "notices") {
    await trelloCard(workspaceId, "leave", {
      name: `Leave: ${s("member_name")} (${s("starts_on")} to ${s("ends_on")})`,
      desc: s("reason"),
    });
  } else if (table === "staff_actions") {
    const rank = s("to_rank") ? ` to ${s("to_rank")}` : "";
    await trelloCard(workspaceId, "actions", {
      name: `${cap(s("kind"))}: ${s("target_name")}${rank}`,
      desc: [s("reason"), s("created_by_name") && `Logged by ${s("created_by_name")}`]
        .filter(Boolean)
        .join("\n\n"),
    });
  }
}

export const deleteRecord = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ table: tableName, workspaceId: id, recordId: id }))
  .handler(async ({ context, data }) => {
    const { role, perms } = await memberPerms(context.supabase, data.workspaceId, context.userId);
    if (!role) throw new Error("Workspace not found, or you are not a member.");
    if (data.table === "notices" || data.table === "wall_posts") {
      const reviewer = data.table === "notices" ? perms.leave_review : perms.announce;
      if (!reviewer) {
        const column = data.table === "notices" ? "created_by" : "author_id";
        const { data: row } = await context.supabase
          .from(data.table)
          .select(column)
          .eq("id", data.recordId)
          .eq("workspace_id", data.workspaceId)
          .maybeSingle();
        if (!row || (row as Record<string, string | null>)[column] !== context.userId) {
          throw new Error("You don't have permission to do that.");
        }
      }
    } else if (!perms[writePerm(data.table, false, {})]) {
      throw new Error("You don't have permission to do that.");
    }
    const { error } = await context.supabase
      .from(data.table)
      .delete()
      .eq("id", data.recordId)
      .eq("workspace_id", data.workspaceId);
    if (error) fail(error, "That could not be deleted.");
    return { ok: true };
  });

// ---------------------------------------------------------------------------------------------
// Verification (Discord <-> Roblox)
// ---------------------------------------------------------------------------------------------
export const getMyVerification = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    const identities = (context.user.identities ?? []).map((i) => ({
      provider: i.provider,
      id: i.id,
      name:
        (i.identity_data?.["preferred_username"] as string | undefined) ??
        (i.identity_data?.["full_name"] as string | undefined) ??
        (i.identity_data?.["name"] as string | undefined) ??
        null,
    }));
    const { data } = await context.supabase
      .from("verified_accounts")
      .select("*")
      .eq("user_id", context.userId)
      .maybeSingle();
    return {
      discord: identities.find((i) => i.provider === "discord") ?? null,
      roblox: identities.find((i) => i.provider.includes("roblox")) ?? null,
      verified:
        (data as { roblox_username: string; roblox_user_id: number; verified_at: string } | null) ??
        null,
    };
  });

export const verifySelf = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    if (context.session === "cookie") {
      const m = (context.user.user_metadata ?? {}) as Record<string, string | undefined>;
      const discordId = m["discord_id"];
      const robloxId = m["roblox_id"];
      if (!discordId || !robloxId) {
        throw new Error("Link both your Discord and Roblox accounts first.");
      }
      const row = {
        discord_id: discordId,
        roblox_user_id: Number(robloxId),
        roblox_username: m["roblox_username"] ?? m["roblox_name"] ?? "Unknown",
        user_id: context.userId,
        method: "oauth",
        verified_at: new Date().toISOString(),
      };
      const { data, error } = await context.supabase
        .from("verified_accounts")
        .upsert(row, { onConflict: "discord_id" })
        .select()
        .single();
      if (error) fail(error, "Verification failed.");
      return data as { roblox_username: string; roblox_user_id: number };
    }
    const { data, error } = await context.supabase.rpc("mantra_verify_self");
    if (error) fail(error, "Verification failed.");
    return data as { roblox_username: string; roblox_user_id: number };
  });

// ---------------------------------------------------------------------------------------------
// Session slots (co-host, helper...). Staff with "Sign up for slots" claim open ones for
// themselves; people who plan sessions can put anyone in any slot.
// ---------------------------------------------------------------------------------------------
export const updateSessionSlot = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      workspaceId: id,
      sessionId: id,
      index: z.number().int().min(0).max(29),
      action: z.enum(["claim", "leave", "assign"]),
      userId: id.nullable().optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const { perms } = await requirePerm(
      context.supabase,
      data.workspaceId,
      context.userId,
      data.action === "assign" ? "sessions" : "attend",
    );
    const { data: row, error } = await context.supabase
      .from("sessions")
      .select("id, slots, status, starts_at")
      .eq("id", data.sessionId)
      .eq("workspace_id", data.workspaceId)
      .maybeSingle();
    if (error) fail(error, "That session could not be loaded.");
    if (!row) throw new Error("That session doesn't exist any more.");
    const session = row as {
      slots: { name: string; user_id: string | null; member_name: string | null }[];
      status: string;
    };
    const slots = [...(session.slots ?? [])];
    const slot = slots[data.index];
    if (!slot) throw new Error("That slot doesn't exist any more.");
    const nameOf = async (uid: string) => {
      const { data: p } = await context.supabase
        .from("profiles")
        .select("display_name, roblox_username")
        .eq("id", uid)
        .maybeSingle();
      const prof = p as { display_name: string | null; roblox_username?: string | null } | null;
      return prof?.roblox_username ?? prof?.display_name ?? "Member";
    };
    if (data.action === "claim") {
      if (session.status === "cancelled" || session.status === "completed")
        throw new Error("This session is over.");
      if (slot.user_id && slot.user_id !== context.userId)
        throw new Error("Someone just took that slot.");
      if (slots.some((s, i) => i !== data.index && s.user_id === context.userId))
        throw new Error("You already have a slot on this session.");
      slots[data.index] = {
        ...slot,
        user_id: context.userId,
        member_name: await nameOf(context.userId),
      };
    } else if (data.action === "leave") {
      if (slot.user_id !== context.userId && !perms.sessions)
        throw new Error("That isn't your slot.");
      slots[data.index] = { ...slot, user_id: null, member_name: null };
    } else {
      const uid = data.userId ?? null;
      if (uid) {
        const { data: m } = await context.supabase
          .from("workspace_members")
          .select("user_id")
          .eq("workspace_id", data.workspaceId)
          .eq("user_id", uid)
          .maybeSingle();
        if (!m) throw new Error("They aren't in this workspace.");
        for (let i = 0; i < slots.length; i++) {
          const other = slots[i];
          if (i !== data.index && other?.user_id === uid)
            slots[i] = { ...other, user_id: null, member_name: null };
        }
      }
      slots[data.index] = { ...slot, user_id: uid, member_name: uid ? await nameOf(uid) : null };
    }
    const { error: upError } = await context.supabase
      .from("sessions")
      .update({ slots })
      .eq("id", data.sessionId)
      .eq("workspace_id", data.workspaceId);
    if (upError) fail(upError, "The slot could not be saved.");
    return { slots };
  });
