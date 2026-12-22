import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { dropFromRoster } from "./sync.server";
import { requireMantraAuth } from "../mantra-auth.server";
import { fetchUserByName, fetchRobloxGroup } from "./roblox.server";
import { encryptSecret } from "./crypto.server";
import { loadTrello, trelloCard, trelloFetch } from "./trello.server";
import { serviceClient } from "./service.server";
import { memberPerms } from "./access.server";
import type { Perm } from "./perms";
import type { AdonisLog } from "./types";
import type { PlanLimits } from "./site.functions";

// Workspace features that need more than the generic record functions:
// plan limits, staff by Roblox username, invite codes, API keys, announcements and custom bots.

type PgError = { code?: string; message?: string } | null;
function fail(error: PgError, fallback = "That did not work. Try again."): never {
  const code = error?.code ?? "";
  if (code === "42P01" || code === "PGRST205" || code === "PGRST202" || code === "42883")
    throw new Error("Mantra database update pending: apply docs/database.sql.");
  if (error?.message === "Not allowed" || code === "42501")
    throw new Error("You don't have permission to do that.");
  if (code === "P0001" && error?.message) throw new Error(error.message);
  throw new Error(fallback);
}
const id = z.string().uuid();

type Ctx = { supabase: ReturnType<typeof serviceClient>; userId: string };
/** Checked in code, so it works for website logins (service-role client) and Supabase logins. */
async function requireRole(ctx: Ctx, ws: string, role: "staff" | "manager" | "admin" | Perm) {
  const { role: mine, perms } = await memberPerms(ctx.supabase, ws, ctx.userId);
  if (!mine) throw new Error("Workspace not found, or you are not a member.");
  if (role === "staff") return;
  // "manager" means the old manager-level actions: any of the manager permissions will do.
  const ok =
    role === "manager"
      ? perms.sessions || perms.records || perms.announce || perms.leave_review
      : perms[role];
  if (!ok) throw new Error("You don't have permission to do that.");
}
async function planHas(ctx: Ctx, ws: string, feature: keyof PlanLimits) {
  const { data } = await ctx.supabase.rpc("mantra_plan_has", { ws, feature });
  return data === true;
}

// ------------------------------------------------------------------------------- limits
export const getWorkspacePlan = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "staff");
    const { data: ws, error } = await context.supabase
      .from("workspaces")
      .select("plan, member_limit_override, suspended_at, suspended_reason")
      .eq("id", data.id)
      .single();
    if (error) fail(error);
    const w = ws as {
      plan: PlanLimits["plan"];
      member_limit_override: number | null;
      suspended_at: string | null;
      suspended_reason: string | null;
    };
    const [{ data: limits }, { count }, { data: usage }] = await Promise.all([
      context.supabase.from("plan_limits").select("*").eq("plan", w.plan).maybeSingle(),
      context.supabase
        .from("workspace_members")
        .select("user_id", { count: "exact", head: true })
        .eq("workspace_id", data.id),
      context.supabase
        .from("api_usage")
        .select("count")
        .eq("workspace_id", data.id)
        .eq("day", new Date().toISOString().slice(0, 10))
        .maybeSingle(),
    ]);
    const l = (limits as PlanLimits | null) ?? null;
    return {
      plan: w.plan,
      limits: l,
      members: count ?? 0,
      memberLimit: w.member_limit_override ?? l?.max_members ?? null,
      apiUsedToday: (usage as { count: number } | null)?.count ?? 0,
      suspendedAt: w.suspended_at,
      suspendedReason: w.suspended_reason,
    };
  });

// ------------------------------------------------------------------- staff by username
export const addStaffByUsername = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      username: z.string().trim().min(3).max(20).regex(/^\w+$/, "That isn't a Roblox username."),
      rankName: z.string().trim().max(40).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "records");
    const user = await fetchUserByName(data.username);
    if (!user) throw new Error(`No Roblox user called ${data.username}.`);
    // Use their real group rank if they're in the workspace's group.
    let rankName = data.rankName || "Staff";
    let rankNumber = 0;
    const { data: ws } = await context.supabase
      .from("workspaces")
      .select("roblox_group_id")
      .eq("id", data.id)
      .single();
    const groupId = (ws as { roblox_group_id: string | null } | null)?.roblox_group_id;
    if (groupId && !data.rankName) {
      const res = await fetch(`https://groups.roblox.com/v2/users/${user.id}/groups/roles`).catch(
        () => null,
      );
      const body = res?.ok
        ? ((await res.json()) as {
            data: { group: { id: number }; role: { name: string; rank: number } }[];
          })
        : null;
      const entry = body?.data.find((g) => String(g.group.id) === groupId);
      if (entry) {
        rankName = entry.role.name;
        rankNumber = entry.role.rank;
      }
    }
    const { error } = await context.supabase.from("staff_members").upsert(
      {
        workspace_id: data.id,
        roblox_user_id: user.id,
        roblox_username: user.name,
        display_name: user.displayName,
        rank_name: rankName,
        rank_number: rankNumber,
        status: "active",
        synced_at: new Date().toISOString(),
      },
      { onConflict: "workspace_id,roblox_user_id" },
    );
    if (error) fail(error, "They could not be added.");
    return { name: user.name, rank: rankName };
  });

// ------------------------------------------------------------------ leave workspace
export const leaveWorkspace = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const { data: ws, error: wsError } = await context.supabase
      .from("workspaces")
      .select("owner_id")
      .eq("id", data.id)
      .maybeSingle();
    if (wsError) fail(wsError);
    if (!ws) throw new Error("Workspace not found, or you are not a member.");
    if ((ws as { owner_id: string }).owner_id === context.userId) {
      throw new Error("You own this workspace. Delete it in Settings instead of leaving.");
    }
    const { error } = await context.supabase
      .from("workspace_members")
      .delete()
      .eq("workspace_id", data.id)
      .eq("user_id", context.userId);
    if (error) fail(error, "You could not leave the workspace.");
    await dropFromRoster(serviceClient(), data.id, context.userId);
    return { ok: true };
  });

// ---------------------------------------------------------------------- invite codes
export const setInviteCode = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, code: z.string().trim().min(4).max(24) }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    const { data: code, error } = await context.supabase.rpc("mantra_set_invite_code", {
      ws: data.id,
      p_code: data.code,
    });
    if (error) fail(error);
    return { code: code as string };
  });

// --------------------------------------------------------------------------- API keys
export interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export const listApiKeys = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    const { data: rows, error } = await context.supabase
      .from("api_keys")
      .select("id, name, prefix, created_at, last_used_at, revoked_at")
      .eq("workspace_id", data.id)
      .order("created_at", { ascending: false });
    if (error) fail(error);
    return rows as ApiKey[];
  });

export const createApiKey = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, name: z.string().trim().min(1).max(60) }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    const { data: key, error } = await context.supabase.rpc("mantra_create_api_key", {
      ws: data.id,
      p_name: data.name,
    });
    if (error) fail(error);
    return { key: key as string };
  });

export const revokeApiKey = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, keyId: id }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    const { error } = await context.supabase
      .from("api_keys")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", data.keyId)
      .eq("workspace_id", data.id);
    if (error) fail(error);
    return { ok: true };
  });

// ---------------------------------------------------------------------- announcements
export interface Announcement {
  id: string;
  title: string;
  body: string;
  author_name: string | null;
  author_avatar_url: string | null;
  pinned: boolean;
  require_ack: boolean;
  posted_to_discord: boolean;
  created_at: string;
  read_by_me: boolean;
  read_count: number | null;
}

export const listAnnouncements = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "staff");
    const { data: rows, error } = await context.supabase
      .from("announcements")
      .select(
        "id, title, body, author_name, author_avatar_url, pinned, require_ack, posted_to_discord, created_at",
      )
      .eq("workspace_id", data.id)
      .order("pinned", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) fail(error);
    const list = rows as Omit<Announcement, "read_by_me" | "read_count">[];
    const ids = list.map((a) => a.id);
    // Managers can see every read; everyone else only sees their own.
    const { data: reads } = ids.length
      ? await context.supabase
          .from("announcement_reads")
          .select("announcement_id, user_id")
          .in("announcement_id", ids)
      : { data: [] };
    const r = (reads ?? []) as { announcement_id: string; user_id: string }[];
    const { data: isManager } = await context.supabase.rpc("mantra_has_role", {
      ws: data.id,
      min_role: "manager",
    });
    return list.map((a) => ({
      ...a,
      read_by_me: r.some((x) => x.announcement_id === a.id && x.user_id === context.userId),
      read_count: isManager === true ? r.filter((x) => x.announcement_id === a.id).length : null,
    })) satisfies Announcement[];
  });

export const saveAnnouncement = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      announcementId: id.optional(),
      title: z.string().trim().min(2).max(120).optional(),
      body: z.string().trim().min(1).max(5000).optional(),
      pinned: z.boolean().optional(),
      requireAck: z.boolean().optional(),
      postToDiscord: z.boolean().optional(),
      remove: z.boolean().optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "announce");
    const q = context.supabase.from("announcements");
    if (data.remove && data.announcementId) {
      const { error } = await q.delete().eq("id", data.announcementId).eq("workspace_id", data.id);
      if (error) fail(error);
      return { ok: true };
    }
    const m = context.user.user_metadata ?? {};
    const values: Record<string, unknown> = {};
    if (data.title !== undefined) values["title"] = data.title;
    if (data.body !== undefined) values["body"] = data.body;
    if (data.pinned !== undefined) values["pinned"] = data.pinned;
    if (data.requireAck !== undefined) values["require_ack"] = data.requireAck;
    let annId = data.announcementId;
    if (annId) {
      const { error } = await q.update(values).eq("id", annId).eq("workspace_id", data.id);
      if (error) fail(error);
    } else {
      annId = crypto.randomUUID();
      const { error } = await q.insert({
        id: annId,
        workspace_id: data.id,
        author_name: String(m["full_name"] ?? m["name"] ?? "Staff").slice(0, 60),
        author_avatar_url: (m["avatar_url"] as string | undefined) ?? null,
        ...values,
      });
      if (error) fail(error, "The announcement could not be posted.");
      await trelloCard(data.id, "announcements", {
        name: `Announcement: ${String(values["title"] ?? "")}`,
        desc: String(values["body"] ?? ""),
      });
    }
    if (data.postToDiscord) {
      const { error } = await context.supabase.from("bot_jobs").insert({
        workspace_id: data.id,
        kind: "announce_post",
        payload: { announcement_id: annId },
      });
      if (error) fail(error, "Posted here, but the bot could not be asked to post it in Discord.");
    }
    return { ok: true };
  });

export const markAnnouncementRead = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ announcementId: id }))
  .handler(async ({ context, data }) => {
    const { data: ann } = await context.supabase
      .from("announcements")
      .select("workspace_id")
      .eq("id", data.announcementId)
      .maybeSingle();
    if (!ann) throw new Error("Announcement not found.");
    await requireRole(context, (ann as { workspace_id: string }).workspace_id, "staff");
    const { error } = await context.supabase
      .from("announcement_reads")
      .upsert(
        { announcement_id: data.announcementId, user_id: context.userId },
        { ignoreDuplicates: true },
      );
    if (error) fail(error);
    return { ok: true };
  });

// ------------------------------------------------------------------------- custom bot
export const getCustomBot = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    const [{ data: row }, allowed] = await Promise.all([
      context.supabase
        .from("bot_tokens")
        .select("application_id, token_hint, status, status_message, updated_at")
        .eq("workspace_id", data.id)
        .maybeSingle(),
      planHas(context, data.id, "custom_bot_token"),
    ]);
    return {
      allowed,
      bot: row as {
        application_id: string | null;
        token_hint: string | null;
        status: "pending" | "online" | "error" | "off";
        status_message: string | null;
        updated_at: string;
      } | null,
    };
  });

export const setCustomBot = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      token: z
        .string()
        .trim()
        .min(50)
        .max(100)
        .regex(/^[\w-]+\.[\w-]+\.[\w-]+$/, "That doesn't look like a Discord bot token.")
        .nullable(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    const admin = serviceClient();
    if (data.token === null) {
      await admin.from("bot_tokens").delete().eq("workspace_id", data.id);
      return { ok: true, name: null };
    }
    if (!(await planHas(context, data.id, "custom_bot_token"))) {
      throw new Error("Your own bot is part of Pro and Ultra.");
    }
    // Check the token with Discord before saving it.
    const res = await fetch("https://discord.com/api/v10/users/@me", {
      headers: { Authorization: `Bot ${data.token}` },
    });
    if (!res.ok)
      throw new Error("Discord didn't accept that token. Copy it again from the Bot tab.");
    const me = (await res.json()) as { id: string; username: string };
    const { error } = await admin.from("bot_tokens").upsert({
      workspace_id: data.id,
      application_id: me.id,
      token_cipher: await encryptSecret(data.token),
      token_hint: `${me.username}, ends in ${data.token.slice(-4)}`,
      status: "pending",
      status_message: "Waiting for Mantra to start your bot.",
      updated_by: context.userId,
      updated_at: new Date().toISOString(),
    });
    if (error) fail(error, "The bot could not be saved.");
    return { ok: true, name: me.username };
  });

// Re-exported so the settings page can show the group's ranks when adding staff.
export const groupRanks = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ groupId: z.string().regex(/^\d{1,12}$/) }))
  .handler(async ({ data }) => (await fetchRobloxGroup(data.groupId)).roles);

// ------------------------------------------------------------------------- rank roles
export interface RankRoleRow {
  roblox_rank: number;
  roblox_role_name: string | null;
  name: string;
  color: number;
  hoist: boolean;
  enabled: boolean;
  discord_role_id: string | null;
  created_by_mantra: boolean;
}

/** The group's ranks merged with what the workspace saved for each one. */
export const getRankRoles = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "staff");
    const { data: ws, error } = await context.supabase
      .from("workspaces")
      .select("roblox_group_id, min_staff_rank")
      .eq("id", data.id)
      .single();
    if (error) fail(error);
    const w = ws as { roblox_group_id: string | null; min_staff_rank: number };
    if (!w.roblox_group_id) return { ranks: [] as RankRoleRow[], linked: false };
    const [group, saved] = await Promise.all([
      fetchRobloxGroup(w.roblox_group_id),
      context.supabase.from("rank_roles").select("*").eq("workspace_id", data.id),
    ]);
    if (saved.error) fail(saved.error);
    const byRank = new Map(
      ((saved.data ?? []) as RankRoleRow[]).map((r) => [r.roblox_rank, r] as const),
    );
    const ranks: RankRoleRow[] = group.roles
      .filter((r) => r.rank > 0)
      .sort((a, b) => b.rank - a.rank)
      .map(
        (r) =>
          byRank.get(r.rank) ?? {
            roblox_rank: r.rank,
            roblox_role_name: r.name,
            name: r.name,
            color: 0,
            hoist: false,
            enabled: r.rank >= w.min_staff_rank,
            discord_role_id: null,
            created_by_mantra: false,
          },
      );
    return { ranks, linked: true };
  });

/** Saves names and colours for each rank and asks the bot to build the roles. */
export const saveRankRoles = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      reuse: z.boolean(),
      rows: z
        .array(
          z.object({
            roblox_rank: z.number().int().min(1).max(255),
            roblox_role_name: z.string().max(100).nullable(),
            name: z.string().trim().min(1).max(100),
            color: z.number().int().min(0).max(16777215),
            hoist: z.boolean(),
            enabled: z.boolean(),
          }),
        )
        .max(255),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    // One row per rank: a postgres upsert refuses to touch the same key twice in one command.
    const byRank = new Map(data.rows.map((r) => [r.roblox_rank, r] as const));
    const rows = [...byRank.values()].map((r) => ({
      ...r,
      workspace_id: data.id,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await context.supabase
      .from("rank_roles")
      .upsert(rows, { onConflict: "workspace_id,roblox_rank" });
    if (error) fail(error, "Rank roles could not be saved.");
    const { error: jobError } = await context.supabase.from("bot_jobs").insert({
      workspace_id: data.id,
      kind: "rank_roles",
      payload: { reuse: data.reuse },
    });
    if (jobError) fail(jobError, "Saved, but the bot could not be asked to build the roles.");
    return { ok: true };
  });

// ------------------------------------------------------------------ workspace picture
const IMAGE_TYPES: Record<string, { ext: string; magic: (b: Uint8Array) => boolean }> = {
  "image/png": {
    ext: "png",
    magic: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  },
  "image/jpeg": { ext: "jpg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/webp": {
    ext: "webp",
    magic: (b) =>
      String.fromCharCode(b[0]!, b[1]!, b[2]!, b[3]!) === "RIFF" &&
      String.fromCharCode(b[8]!, b[9]!, b[10]!, b[11]!) === "WEBP",
  },
};

/**
 * Upload a picture for the workspace. It waits for the Mantra team to approve it before it shows;
 * until then the workspace keeps its current picture.
 */
export const uploadWorkspaceIcon = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      dataUrl: z.string().max(1_500_000, "Pick a picture under 1 MB."),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(data.dataUrl);
    if (!m) throw new Error("Use a PNG, JPG or WEBP picture.");
    const type = IMAGE_TYPES[m[1]!]!;
    const bytes = Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0));
    if (bytes.length > 1_048_576) throw new Error("Pick a picture under 1 MB.");
    if (!type.magic(bytes)) throw new Error("That file isn't a real picture.");
    const db = serviceClient();
    const path = `${data.id}/${crypto.randomUUID()}.${type.ext}`;
    const up = await db.storage
      .from("workspace-icons")
      .upload(path, bytes, { contentType: m[1], upsert: false, cacheControl: "31536000" });
    if (up.error)
      throw new Error(
        "The picture could not be uploaded. Run docs/database.sql if this keeps happening.",
      );
    const url = db.storage.from("workspace-icons").getPublicUrl(path).data.publicUrl;
    const { error } = await db
      .from("workspaces")
      .update({
        pending_icon_url: url,
        icon_status: "pending",
        icon_review_note: null,
        icon_submitted_at: new Date().toISOString(),
      })
      .eq("id", data.id);
    if (error) fail(error, "The picture could not be saved.");
    return { url };
  });

export const removeWorkspaceIcon = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    const { error } = await serviceClient()
      .from("workspaces")
      .update({
        icon_url: null,
        pending_icon_url: null,
        icon_status: "none",
        icon_review_note: null,
      })
      .eq("id", data.id);
    if (error) fail(error);
    return { ok: true };
  });

// -------------------------------------------------------------------- Discord servers
export interface LinkedServer {
  guild_id: string;
  kind: "main" | "department";
  name: string | null;
  icon_url: string | null;
  member_count: number | null;
  linked_at: string;
}

/** The main server and any department servers linked to this workspace. */
export const listServers = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "staff");
    const { perms } = await memberPerms(context.supabase, data.id, context.userId);
    const [servers, ws] = await Promise.all([
      context.supabase
        .from("workspace_servers")
        .select("guild_id, kind, name, icon_url, member_count, linked_at")
        .eq("workspace_id", data.id)
        .order("kind", { ascending: false })
        .order("linked_at"),
      context.supabase.from("workspaces").select("department_code").eq("id", data.id).single(),
    ]);
    if (servers.error) fail(servers.error, "Linked servers could not be loaded.");
    return {
      servers: (servers.data ?? []) as LinkedServer[],
      // Whoever has this code can add a server, so only admins get it.
      departmentCode: perms.admin
        ? ((ws.data as { department_code?: string | null } | null)?.department_code ?? null)
        : null,
    };
  });

export const unlinkServer = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, guildId: z.string().regex(/^\d{17,20}$/) }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    const db = serviceClient();
    const { data: row } = await db
      .from("workspace_servers")
      .select("kind")
      .eq("guild_id", data.guildId)
      .eq("workspace_id", data.id)
      .maybeSingle();
    if (!row) throw new Error("That server isn't linked to this workspace.");
    await db.from("workspace_servers").delete().eq("guild_id", data.guildId);
    if ((row as { kind: string }).kind === "main") {
      await db
        .from("workspaces")
        .update({ discord_server_id: null, bot_connected_at: null })
        .eq("id", data.id)
        .eq("discord_server_id", data.guildId);
      // Roles copied from that server stop counting. The table is missing before the v15 update.
      await db.from("workspace_role_holders").delete().eq("workspace_id", data.id);
    }
    return { ok: true };
  });

export const rotateDepartmentCode = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    const hex = [...crypto.getRandomValues(new Uint8Array(6))]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const code = `D${hex.slice(0, 9)}`.toUpperCase();
    const { error } = await serviceClient()
      .from("workspaces")
      .update({ department_code: code })
      .eq("id", data.id);
    if (error) fail(error, "A new code could not be made.");
    return { code };
  });

// ------------------------------------------------------------------------------ Trello
const TRELLO_EVENTS = ["sessions", "leave", "actions", "announcements"] as const;

/** What the Bot/Settings page needs to show: connected or not, and where cards go. */
export const getTrello = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    const t = await loadTrello(data.id).catch(() => null);
    if (!t) return { connected: false as const };
    const boards = await trelloFetch<
      {
        id: string;
        name: string;
        closed: boolean;
        lists: { id: string; name: string; closed: boolean }[];
      }[]
    >("/members/me/boards", t.auth, {
      params: { filter: "open", lists: "open", fields: "name,closed" },
    }).catch(() => null);
    return {
      connected: true as const,
      member: t.config.member ?? null,
      config: t.config,
      boards: (boards ?? []).map((b) => ({
        id: b.id,
        name: b.name,
        lists: (b.lists ?? []).filter((l) => !l.closed).map((l) => ({ id: l.id, name: l.name })),
      })),
      reachable: boards !== null,
    };
  });

export const connectTrello = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      key: z
        .string()
        .trim()
        .regex(/^[a-f0-9]{32}$/i, "That doesn't look like a Trello API key."),
      token: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9]{40,100}$/, "That doesn't look like a Trello token."),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    const auth = { key: data.key, token: data.token };
    const me = await trelloFetch<{ username: string; fullName: string }>("/members/me", auth, {
      params: { fields: "username,fullName" },
    });
    const { error } = await serviceClient()
      .from("workspace_integrations")
      .upsert(
        {
          workspace_id: data.id,
          provider: "trello",
          secret_cipher: await encryptSecret(JSON.stringify(auth)),
          config: { member: me.fullName || me.username, events: ["sessions", "leave", "actions"] },
          created_by: context.userId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,provider" },
      );
    if (error) fail(error, "Trello could not be connected.");
    return { member: me.fullName || me.username };
  });

export const setTrelloTarget = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      boardId: z.string().regex(/^[a-f0-9]{24}$/i),
      boardName: z.string().max(200),
      listId: z.string().regex(/^[a-f0-9]{24}$/i),
      listName: z.string().max(200),
      events: z.array(z.enum(TRELLO_EVENTS)).max(4),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    const t = await loadTrello(data.id);
    if (!t) throw new Error("Connect Trello first.");
    const { id: wsId, ...target } = data;
    const { error } = await serviceClient()
      .from("workspace_integrations")
      .update({ config: { ...t.config, ...target }, updated_at: new Date().toISOString() })
      .eq("workspace_id", wsId)
      .eq("provider", "trello");
    if (error) fail(error, "Your Trello settings could not be saved.");
    return { ok: true };
  });

export const testTrello = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    const t = await loadTrello(data.id);
    if (!t?.config.listId) throw new Error("Pick a board and list first.");
    await trelloFetch("/cards", t.auth, {
      method: "POST",
      params: {
        idList: t.config.listId,
        name: "Mantra is connected",
        desc: "Cards for the things you picked in Mantra will show up in this list.",
        pos: "top",
      },
    });
    return { ok: true };
  });

export const disconnectTrello = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    await serviceClient()
      .from("workspace_integrations")
      .delete()
      .eq("workspace_id", data.id)
      .eq("provider", "trello");
    return { ok: true };
  });

// ---------------------------------------------------------------------- bot commands
export interface CommandLog {
  id: number;
  command: string;
  options: string | null;
  user_name: string | null;
  user_discord_id: string | null;
  roblox_rank: number | null;
  allowed: boolean;
  note: string | null;
  created_at: string;
}

/** The latest uses of bot commands in this workspace's servers. */
export const listCommandLogs = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, command: z.string().max(32).optional() }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    let q = context.supabase
      .from("command_logs")
      .select(
        "id, command, options, user_name, user_discord_id, roblox_rank, allowed, note, created_at",
      )
      .eq("workspace_id", data.id)
      .order("created_at", { ascending: false })
      .limit(100);
    if (data.command) q = q.eq("command", data.command);
    const { data: rows, error } = await q;
    if (error) fail(error, "The command log could not be loaded.");
    return rows as CommandLog[];
  });

export interface CustomCommand {
  id: string;
  name: string;
  description: string;
  response: string;
  ephemeral: boolean;
  min_rank: number;
}

export const listCustomCommands = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "staff");
    const [{ data: rows, error }, { data: ws }] = await Promise.all([
      context.supabase
        .from("custom_commands")
        .select("*")
        .eq("workspace_id", data.id)
        .order("name"),
      context.supabase.from("workspaces").select("plan").eq("id", data.id).single(),
    ]);
    if (error) fail(error, "Custom commands could not be loaded.");
    const { data: limits } = await context.supabase
      .from("plan_limits")
      .select("custom_commands, max_custom_commands")
      .eq("plan", (ws as { plan: string } | null)?.plan ?? "free")
      .maybeSingle();
    const l = limits as { custom_commands?: boolean; max_custom_commands?: number } | null;
    return {
      allowed: !!l?.custom_commands,
      max: l?.max_custom_commands ?? 0,
      commands: rows as CustomCommand[],
    };
  });

/** Tells the bot to re-register this server's commands. */
async function queueCommandSync(ctx: Ctx, ws: string) {
  await ctx.supabase
    .from("bot_jobs")
    .insert({ workspace_id: ws, kind: "sync_commands", payload: {}, created_by: ctx.userId });
}

export const saveCustomCommand = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      commandId: id.optional(),
      name: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9_-]{1,32}$/, "Use up to 32 lowercase letters, numbers, - or _."),
      description: z.string().trim().min(1).max(100),
      response: z.string().trim().min(1).max(2000),
      ephemeral: z.boolean(),
      min_rank: z.number().int().min(0).max(255),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    if (!(await planHas(context, data.id, "custom_commands")))
      throw new Error("Custom commands are part of Ultra.");
    const { RESERVED_COMMANDS } = await import("./commands");
    if (RESERVED_COMMANDS.has(data.name))
      throw new Error(`/${data.name} is one of Mantra's own commands. Pick another name.`);
    if (!data.commandId) {
      const [{ count }, { data: ws }] = await Promise.all([
        context.supabase
          .from("custom_commands")
          .select("id", { count: "exact", head: true })
          .eq("workspace_id", data.id),
        context.supabase.from("workspaces").select("plan").eq("id", data.id).single(),
      ]);
      const { data: limits } = await context.supabase
        .from("plan_limits")
        .select("max_custom_commands")
        .eq("plan", (ws as { plan: string } | null)?.plan ?? "free")
        .maybeSingle();
      const max = (limits as { max_custom_commands?: number } | null)?.max_custom_commands ?? 0;
      if ((count ?? 0) >= max) throw new Error(`Your plan allows ${max} custom commands.`);
    }
    const values = {
      name: data.name,
      description: data.description,
      response: data.response,
      ephemeral: data.ephemeral,
      min_rank: data.min_rank,
    };
    const q = context.supabase.from("custom_commands");
    const { error } = data.commandId
      ? await q.update(values).eq("id", data.commandId).eq("workspace_id", data.id)
      : await q.insert({ ...values, workspace_id: data.id });
    if (error) {
      if (error.code === "23505") throw new Error(`You already have a /${data.name} command.`);
      fail(error, "The command could not be saved.");
    }
    await queueCommandSync(context, data.id);
    return { ok: true };
  });

export const deleteCustomCommand = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, commandId: id }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "admin");
    const { error } = await context.supabase
      .from("custom_commands")
      .delete()
      .eq("id", data.commandId)
      .eq("workspace_id", data.id);
    if (error) fail(error, "The command could not be removed.");
    await queueCommandSync(context, data.id);
    return { ok: true };
  });

// ------------------------------------------------------------------- Adonis command logs
/** Adonis admin commands from the game, newest first. */
export const listAdonisLogs = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, search: z.string().trim().max(60).optional() }))
  .handler(async ({ context, data }) => {
    await requireRole(context, data.id, "moderation");
    let q = context.supabase
      .from("adonis_logs")
      .select("*")
      .eq("workspace_id", data.id)
      .order("created_at", { ascending: false })
      .limit(200);
    const term = data.search?.replace(/[%,()]/g, "");
    if (term)
      q = q.or(`roblox_username.ilike.%${term}%,command.ilike.%${term}%,args.ilike.%${term}%`);
    const { data: rows, error } = await q;
    if (error) fail(error, "The in-game command log could not be loaded.");
    return rows as AdonisLog[];
  });
