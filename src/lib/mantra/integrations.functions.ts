import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { fetchGroupRank, fetchRobloxGroup } from "./roblox.server";
import { decryptSecret, encryptSecret } from "./crypto.server";
import { serviceClient } from "./service.server";
import { memberPerms } from "./access.server";

// Integrations: Roblox group linking, group verification, the Roblox Open Cloud API key
// used for ranking, and the weekly activity report settings.

type PgError = { code?: string; message?: string } | null;
function fail(error: PgError, fallback = "That did not work. Try again."): never {
  const code = error?.code ?? "";
  if (code === "42P01" || code === "PGRST205" || code === "PGRST202" || code === "42883")
    throw new Error("Mantra database update pending: apply docs/database.sql.");
  if (error?.message === "Not allowed" || code === "42501")
    throw new Error("You don't have permission to do that.");
  throw new Error(fallback);
}
const id = z.string().uuid();
type Ctx = { supabase: ReturnType<typeof serviceClient>; userId: string };

async function requireAdmin(ctx: Ctx, ws: string) {
  const { role, perms } = await memberPerms(ctx.supabase, ws, ctx.userId);
  if (!role) throw new Error("Workspace not found, or you are not a member.");
  if (!perms.admin) throw new Error("You don't have permission to do that.");
}

function code(length = 8) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
}

/** Accepts a group ID or any Roblox group link and returns the number as text. */
export function parseGroupId(input: string) {
  const text = input.trim();
  const fromUrl = text.match(/groups\/(\d{1,15})/i);
  const raw = fromUrl?.[1] ?? text.replace(/[^\d]/g, "");
  if (!raw || !/^\d{1,15}$/.test(raw)) {
    throw new Error("Enter a Roblox group ID or paste a link to the group.");
  }
  return raw;
}

interface GroupRow {
  roblox_group_id: string | null;
  roblox_group_name: string | null;
  roblox_group_icon: string | null;
  roblox_verify_code: string | null;
  roblox_verified_at: string | null;
  roblox_api_key_cipher: string | null;
  roblox_api_key_hint: string | null;
  roblox_synced_at: string | null;
  plan: string;
}

const isMissingColumn = (error: PgError) =>
  ["42703", "PGRST204"].includes(error?.code ?? "") ||
  /column .* does not exist/i.test(error?.message ?? "");

async function groupRow(db: Ctx["supabase"], ws: string): Promise<GroupRow> {
  const { data, error } = await db
    .from("workspaces")
    .select(
      "roblox_group_id, roblox_group_name, roblox_group_icon, roblox_verify_code, roblox_verified_at, roblox_api_key_cipher, roblox_api_key_hint, roblox_synced_at, plan",
    )
    .eq("id", ws)
    .maybeSingle();
  if (error && isMissingColumn(error)) {
    // The v10 database update has not been applied yet: show what exists so far.
    const base = await db
      .from("workspaces")
      .select("roblox_group_id, roblox_group_name, roblox_group_icon, plan")
      .eq("id", ws)
      .maybeSingle();
    if (base.error) fail(base.error, "The workspace could not be loaded.");
    if (!base.data) throw new Error("Workspace not found, or you are not a member.");
    return {
      ...(base.data as unknown as GroupRow),
      roblox_verify_code: null,
      roblox_verified_at: null,
      roblox_api_key_cipher: null,
      roblox_api_key_hint: null,
      roblox_synced_at: null,
    };
  }
  if (error) fail(error, "The workspace could not be loaded.");
  if (!data) throw new Error("Workspace not found, or you are not a member.");
  return data as unknown as GroupRow;
}

export interface LiveGroup {
  name: string;
  ownerName: string | null;
  memberCount: number;
  iconUrl: string | null;
  roles: number;
}

export const getIntegrations = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireAdmin({ supabase: context.supabase, userId: context.userId }, data.id);
    const row = await groupRow(context.supabase, data.id);
    let live: LiveGroup | null = null;
    let liveError: string | null = null;
    if (row.roblox_group_id) {
      try {
        const g = await fetchRobloxGroup(row.roblox_group_id);
        live = {
          name: g.name,
          ownerName: g.ownerName,
          memberCount: g.memberCount,
          iconUrl: g.iconUrl,
          roles: g.roles.filter((r) => r.rank > 0).length,
        };
      } catch (e) {
        liveError = e instanceof Error ? e.message : "Roblox could not be reached.";
      }
    }
    return {
      group: {
        id: row.roblox_group_id,
        name: row.roblox_group_name,
        icon: row.roblox_group_icon,
        verifyCode: row.roblox_verify_code,
        verifiedAt: row.roblox_verified_at,
        apiKeyHint: row.roblox_api_key_hint,
        hasApiKey: !!row.roblox_api_key_cipher,
        syncedAt: row.roblox_synced_at,
      },
      live,
      liveError,
    };
  });

export const linkRobloxGroup = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, group: z.string().trim().min(1).max(200) }))
  .handler(async ({ context, data }) => {
    const db = serviceClient();
    await requireAdmin({ supabase: db, userId: context.userId }, data.id);
    const groupId = parseGroupId(data.group);
    const g = await fetchRobloxGroup(groupId);
    const verifyCode = code();
    const { error } = await db
      .from("workspaces")
      .update({
        roblox_group_id: groupId,
        roblox_group_name: g.name,
        roblox_group_icon: g.iconUrl,
        roblox_verify_code: verifyCode,
        roblox_verified_at: null,
        roblox_api_key_cipher: null,
        roblox_api_key_hint: null,
        roblox_synced_at: new Date().toISOString(),
      })
      .eq("id", data.id);
    if (error) fail(error, "The Roblox group could not be linked.");
    return { name: g.name, id: groupId };
  });

export const newRobloxVerifyCode = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const db = serviceClient();
    await requireAdmin({ supabase: db, userId: context.userId }, data.id);
    const row = await groupRow(db, data.id);
    if (!row.roblox_group_id) throw new Error("Link a Roblox group first.");
    const verifyCode = code();
    const { error } = await db
      .from("workspaces")
      .update({ roblox_verify_code: verifyCode })
      .eq("id", data.id);
    if (error) fail(error);
    return { verifyCode };
  });

export const verifyRobloxGroup = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const db = serviceClient();
    await requireAdmin({ supabase: db, userId: context.userId }, data.id);
    const row = await groupRow(db, data.id);
    if (!row.roblox_group_id) throw new Error("Link a Roblox group first.");
    if (!row.roblox_verify_code) throw new Error("Press New code to get a code first.");
    const g = await fetchRobloxGroup(row.roblox_group_id);
    if (!(g.description ?? "").includes(row.roblox_verify_code)) {
      throw new Error(
        "We didn't find the code in your group description yet. Save it on Roblox, then press Verify again.",
      );
    }
    const now = new Date().toISOString();
    const { error } = await db
      .from("workspaces")
      .update({
        roblox_verified_at: now,
        roblox_synced_at: now,
        roblox_group_name: g.name,
        roblox_group_icon: g.iconUrl,
      })
      .eq("id", data.id);
    if (error) fail(error);
    return { ok: true, name: g.name };
  });

export const setRobloxApiKey = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      apiKey: z.string().trim().min(20).max(500),
    }),
  )
  .handler(async ({ context, data }) => {
    const db = serviceClient();
    await requireAdmin({ supabase: db, userId: context.userId }, data.id);
    const row = await groupRow(db, data.id);
    if (!row.roblox_group_id) throw new Error("Link your Roblox group first.");
    // Check the key with Roblox before saving it. Reading group roles needs group:read.
    const res = await fetch(
      `https://apis.roblox.com/cloud/v2/groups/${row.roblox_group_id}/roles?maxPageSize=5`,
      { headers: { "x-api-key": data.apiKey, accept: "application/json" } },
    ).catch(() => null);
    if (!res)
      throw new Error("Roblox could not be reached right now. Try again in a moment.");
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        "Roblox didn't accept that key. Check that it has group:read and group:write for this group.",
      );
    }
    if (!res.ok && res.status !== 404) {
      throw new Error(`Roblox could not check that key (status ${res.status}). Try again.`);
    }
    const cipher = await encryptSecret(data.apiKey);
    const hint = `ends in ${data.apiKey.slice(-4)}`;
    const { error } = await db
      .from("workspaces")
      .update({ roblox_api_key_cipher: cipher, roblox_api_key_hint: hint })
      .eq("id", data.id);
    if (error) fail(error, "The API key could not be saved.");
    return { hint };
  });

export const removeRobloxApiKey = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const db = serviceClient();
    await requireAdmin({ supabase: db, userId: context.userId }, data.id);
    const { error } = await db
      .from("workspaces")
      .update({ roblox_api_key_cipher: null, roblox_api_key_hint: null })
      .eq("id", data.id);
    if (error) fail(error);
    return { ok: true };
  });

export const syncRobloxGroup = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const db = serviceClient();
    await requireAdmin({ supabase: db, userId: context.userId }, data.id);
    const row = await groupRow(db, data.id);
    if (!row.roblox_group_id) throw new Error("Link a Roblox group first.");
    const g = await fetchRobloxGroup(row.roblox_group_id);
    const { error } = await db
      .from("workspaces")
      .update({
        roblox_group_name: g.name,
        roblox_group_icon: g.iconUrl,
        roblox_synced_at: new Date().toISOString(),
      })
      .eq("id", data.id);
    if (error) fail(error);
    return {
      name: g.name,
      memberCount: g.memberCount,
      roles: g.roles.filter((r) => r.rank > 0).length,
    };
  });

export const unlinkRobloxGroup = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const db = serviceClient();
    await requireAdmin({ supabase: db, userId: context.userId }, data.id);
    const { error } = await db
      .from("workspaces")
      .update({
        roblox_group_id: null,
        roblox_group_name: null,
        roblox_group_icon: null,
        roblox_verify_code: null,
        roblox_verified_at: null,
        roblox_api_key_cipher: null,
        roblox_api_key_hint: null,
        roblox_synced_at: null,
      })
      .eq("id", data.id);
    if (error) fail(error, "The Roblox group could not be unlinked.");
    return { ok: true };
  });

// ------------------------------------------------------------------ weekly activity report
export const getReportSettings = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireAdmin({ supabase: context.supabase, userId: context.userId }, data.id);
    const row = await groupRow(context.supabase, data.id);
    const { data: report, error } = await context.supabase
      .from("workspace_reports")
      .select("enabled, channel_id, weekday, last_posted_at")
      .eq("workspace_id", data.id)
      .maybeSingle();
    const pending =
      !!error &&
      ["42P01", "PGRST205", "PGRST202", "42883"].includes(error.code ?? "");
    if (error && !pending) fail(error);
    const r = report as
      | {
          enabled: boolean;
          channel_id: string | null;
          weekday: number;
          last_posted_at: string | null;
        }
      | null;
    return {
      ready: !pending,
      plan: row.plan,
      allowed: row.plan !== "free",
      report: {
        enabled: r?.enabled ?? false,
        channelId: r?.channel_id ?? null,
        weekday: r?.weekday ?? 1,
        lastPostedAt: r?.last_posted_at ?? null,
      },
    };
  });

export const saveReportSettings = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      enabled: z.boolean(),
      channelId: z
        .string()
        .regex(/^\d{15,22}$/)
        .nullable(),
      weekday: z.number().int().min(0).max(6),
    }),
  )
  .handler(async ({ context, data }) => {
    const db = serviceClient();
    await requireAdmin({ supabase: db, userId: context.userId }, data.id);
    const row = await groupRow(db, data.id);
    if (row.plan === "free") {
      throw new Error("Weekly activity reports are part of Pro and Ultra.");
    }
    if (data.enabled && !data.channelId) {
      throw new Error("Pick a Discord channel for the report.");
    }
    const { error } = await db.from("workspace_reports").upsert(
      {
        workspace_id: data.id,
        enabled: data.enabled,
        channel_id: data.channelId,
        weekday: data.weekday,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "workspace_id" },
    );
    if (error) fail(error, "The report settings could not be saved.");
    return { ok: true };
  });


// ------------------------------------------------------------- change a Roblox rank (Open Cloud)
/** Changes a member's rank in the linked Roblox group with the saved Open Cloud API key. */
export const applyRobloxRank = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      robloxUserId: z.number().int().positive(),
      role: z.string().trim().min(1).max(100),
    }),
  )
  .handler(async ({ context, data }) => {
    const db = serviceClient();
    const { role, perms } = await memberPerms(db, data.id, context.userId);
    if (!role) throw new Error("Workspace not found, or you are not a member.");
    if (!perms.records && !perms.admin) throw new Error("You don't have permission to do that.");
    // A rank decides what people can do here, so managers can't hand out their own level or higher.
    let below = 256;
    if (!perms.admin) {
      const { data: me } = await db
        .from("workspace_members")
        .select("roblox_rank, roblox_user_id")
        .eq("workspace_id", data.id)
        .eq("user_id", context.userId)
        .maybeSingle();
      const m = me as { roblox_rank: number | null; roblox_user_id: number | null } | null;
      below = m?.roblox_rank ?? 0;
      if (Number(m?.roblox_user_id) === data.robloxUserId)
        throw new Error("You can't change your own rank.");
    }
    const row = await groupRow(db, data.id);
    if (!row.roblox_group_id) throw new Error("No Roblox group is linked. Link one in Roblox & servers.");
    if (!row.roblox_verified_at) throw new Error("Verify your Roblox group in Roblox & servers first.");
    if (!row.roblox_api_key_cipher) {
      throw new Error("No Roblox API key is saved. Add one in Roblox & servers.");
    }
    const apiKey = await decryptSecret(row.roblox_api_key_cipher);
    const gid = row.roblox_group_id;
    const headers = { "x-api-key": apiKey, accept: "application/json" };
    const rolesRes = await fetch(
      `https://apis.roblox.com/cloud/v2/groups/${gid}/roles?maxPageSize=100`,
      { headers },
    ).catch(() => null);
    if (!rolesRes)
      throw new Error("Roblox could not be reached right now. Try again in a moment.");
    if (!rolesRes.ok)
      throw new Error(`Roblox rejected the API key or group (status ${rolesRes.status}).`);
    const rolesBody = (await rolesRes.json().catch(() => ({}))) as {
      groupRoles?: { id: string | number; displayName?: string; name?: string; rank?: number }[];
    };
    const wanted = data.role.toLowerCase();
    const match = (rolesBody.groupRoles ?? []).find(
      (r) => String(r.displayName ?? r.name ?? "").toLowerCase() === wanted,
    );
    if (!match) throw new Error(`Roblox has no rank called "${data.role}".`);
    if (!perms.admin) {
      const current = await fetchGroupRank(gid, String(data.robloxUserId));
      if ((match.rank ?? 256) >= below || current.rank >= below)
        throw new Error("You can only change people below your own rank, to a rank below yours.");
    }
    const filter = encodeURIComponent(`user=='users/${data.robloxUserId}'`);
    const memRes = await fetch(
      `https://apis.roblox.com/cloud/v2/groups/${gid}/memberships?maxPageSize=10&filter=${filter}`,
      { headers },
    ).catch(() => null);
    if (!memRes || !memRes.ok)
      throw new Error(
        `Roblox could not look up this member (status ${memRes?.status ?? "offline"}).`,
      );
    const memBody = (await memRes.json().catch(() => ({}))) as {
      groupMemberships?: { path?: string }[];
    };
    const membership = memBody.groupMemberships?.[0];
    if (!membership?.path) throw new Error("That person is not in the Roblox group.");
    const membershipId = String(membership.path).split("/").pop();
    const patchRes = await fetch(
      `https://apis.roblox.com/cloud/v2/groups/${gid}/memberships/${membershipId}`,
      {
        method: "PATCH",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ role: `groups/${gid}/roles/${match.id}` }),
      },
    ).catch(() => null);
    if (!patchRes || !patchRes.ok) {
      const errBody = (await patchRes?.json().catch(() => null)) as { message?: string } | null;
      throw new Error(
        errBody?.message ?? `Roblox did not change the rank (status ${patchRes?.status ?? "offline"}).`,
      );
    }
    return { rank: String(match.displayName ?? match.name ?? data.role) };
  });
