import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { requireSiteCan, requireSiteRole, siteRanksOf } from "./access.server";
import { siteCan } from "./site-ranks";
import { serviceClient } from "./service.server";
import type { Evidence } from "./types";

// Mantra Moderation: the moderation bot for Mantra's own Discord server
// (github.com/Mantra-Workspace/moderationbot). Site moderators and admins change its
// settings, read its cases and write feature updates here; the bot reads the same rows.
// Every function checks the site role first, and the database rules check it again.

type PgError = { code?: string; message?: string } | null;
function fail(error: PgError): never {
  const code = error?.code ?? "";
  if (code === "42P01" || code === "PGRST205" || code === "PGRST202")
    throw new Error("Mantra database update pending: apply the v7 part of docs/database.sql.");
  if (code === "42501") throw new Error("You don't have permission to do that.");
  throw new Error("That did not work. Try again.");
}

export type ModAction = "delete" | "warn" | "timeout" | "kick" | "ban";
export interface AutomationRule {
  enabled: boolean;
  action: ModAction;
  minutes?: number;
  messages?: number;
  seconds?: number;
  max?: number;
  list?: string[];
  percent?: number;
  min_length?: number;
  min_days?: number;
}
export type AutomationId = "spam" | "invites" | "mentions" | "words" | "caps" | "new_accounts";
export type Automations = Record<AutomationId, AutomationRule>;
export interface DiscordRef {
  id: string;
  name: string;
  /** Only on reviewer roles: who has the role, sent by the bot. */
  member_ids?: string[];
}
/** One server Mantra Moderation looks after, with its own settings. */
export interface ModBotServer {
  guild_id: string;
  name: string | null;
  icon_url: string | null;
  member_count: number | null;
  is_main: boolean;
  enabled: boolean;
  log_channel_id: string | null;
  updates_channel_id: string | null;
  mod_role_ids: string[];
  automations: Automations;
  discord_channels: DiscordRef[];
  discord_roles: DiscordRef[];
  review_enabled?: boolean;
  review_channel_id?: string | null;
  reviewer_role_ids?: string[];
}
export interface ModBotInfo {
  last_seen: string | null;
  client_id: string | null;
  name: string | null;
  avatar: string | null;
}
export interface ModBotCase {
  id: string;
  guild_id?: string | null;
  number: number;
  user_id: string;
  user_name: string | null;
  /** Saved by the bot when the case is made (needs the v2 columns in docs/database.sql). */
  user_avatar?: string | null;
  moderator_name: string | null;
  action: "warn" | "timeout" | "kick" | "ban" | "unban" | "delete";
  reason: string | null;
  duration_minutes: number | null;
  source: "command" | "automation";
  automation: string | null;
  created_at: string;
  review_status?: ReviewStatus | null;
  evidence?: Evidence[];
  moderator_note?: string | null;
  reviewer_name?: string | null;
  review_note?: string | null;
  reviewed_at?: string | null;
  undo_result?: string | null;
}
export type ReviewStatus = "pending" | "changes_requested" | "approved" | "declined";
export interface MantraUpdate {
  id: string;
  title: string;
  body: string;
  kind: "new" | "improved" | "fixed";
  status: "draft" | "queued" | "posted" | "failed";
  message_url: string | null;
  error: string | null;
  created_at: string;
  posted_at: string | null;
  posted_count?: number;
}

const missing = (e: PgError) =>
  !!e && ["PGRST205", "42P01", "PGRST204", "42703"].includes(e.code ?? "");

export const getModBot = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ guild_id: z.string().max(25).optional() }))
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "moderator");
    const db = context.supabase;
    const settings = await db.from("modbot_settings").select("*").eq("id", 1).maybeSingle();
    if (settings.error) fail(settings.error);
    const row = (settings.data ?? {}) as Record<string, unknown>;
    const bot: ModBotInfo = {
      last_seen: (row["bot_last_seen"] as string | null) ?? null,
      client_id: (row["client_id"] as string | null) ?? null,
      name: (row["bot_name"] as string | null) ?? null,
      avatar: (row["bot_avatar"] as string | null) ?? null,
    };
    // v8: one row per server. Before v8: the single settings row is the main server.
    const list = await db
      .from("modbot_servers")
      .select("*")
      .order("is_main", { ascending: false })
      .order("name");
    const multi = !missing(list.error);
    if (list.error && multi) fail(list.error);
    const servers: ModBotServer[] = multi
      ? ((list.data ?? []) as ModBotServer[])
      : row["guild_id"]
        ? [
            {
              guild_id: row["guild_id"] as string,
              name: (row["guild_name"] as string | null) ?? "Mantra",
              icon_url: null,
              member_count: null,
              is_main: true,
              enabled: true,
              log_channel_id: row["log_channel_id"] as string | null,
              updates_channel_id: row["updates_channel_id"] as string | null,
              mod_role_ids: (row["mod_role_ids"] as string[]) ?? [],
              automations: row["automations"] as Automations,
              discord_channels: (row["discord_channels"] as DiscordRef[]) ?? [],
              discord_roles: (row["discord_roles"] as DiscordRef[]) ?? [],
            },
          ]
        : [];
    const recent = () =>
      db.from("modbot_cases").select("*").order("created_at", { ascending: false }).limit(50);
    const cases =
      multi && data.guild_id ? await recent().eq("guild_id", data.guild_id) : await recent();
    if (cases.error) fail(cases.error);
    return { multi, bot, servers, cases: (cases.data ?? []) as ModBotCase[] };
  });

const action = z.enum(["delete", "warn", "timeout", "kick", "ban"]);
const rule = z.object({
  enabled: z.boolean(),
  action,
  minutes: z.number().int().min(1).max(40320).optional(),
  messages: z.number().int().min(2).max(50).optional(),
  seconds: z.number().int().min(2).max(120).optional(),
  max: z.number().int().min(1).max(50).optional(),
  list: z.array(z.string().trim().min(1).max(60)).max(300).optional(),
  percent: z.number().int().min(30).max(100).optional(),
  min_length: z.number().int().min(4).max(200).optional(),
  min_days: z.number().int().min(1).max(365).optional(),
});
const snowflake = z.string().regex(/^\d{17,20}$/);

export const saveModBot = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      guild_id: snowflake,
      enabled: z.boolean().optional(),
      /** Remove the server: the bot leaves it within a minute. */
      leave: z.boolean().optional(),
      log_channel_id: snowflake.nullable().optional(),
      updates_channel_id: snowflake.nullable().optional(),
      mod_role_ids: z.array(snowflake).max(20).optional(),
      review_enabled: z.boolean().optional(),
      review_channel_id: snowflake.nullable().optional(),
      reviewer_role_ids: z.array(snowflake).max(20).optional(),
      automations: z
        .object({
          spam: rule,
          invites: rule,
          mentions: rule,
          words: rule,
          caps: rule,
          new_accounts: rule,
        })
        .optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteCan(context.supabase, context.userId, "decide");
    const { guild_id, leave, enabled, ...values } = data;
    const now = new Date().toISOString();
    const multi = await context.supabase
      .from("modbot_servers")
      .update({
        ...values,
        ...(enabled === undefined ? {} : { enabled }),
        ...(leave ? { leave_requested: true } : {}),
        updated_at: now,
      })
      .eq("guild_id", guild_id);
    if (!missing(multi.error)) {
      if (multi.error) fail(multi.error);
      return { ok: true };
    }
    // Before v8 there is one server and nothing to switch off or remove.
    if (leave || enabled !== undefined)
      throw new Error("Apply the v8 database update to manage more than one server.");
    const { error } = await context.supabase
      .from("modbot_settings")
      .update({ ...values, updated_at: now })
      .eq("id", 1);
    if (error) fail(error);
    return { ok: true };
  });

export const listMantraUpdates = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    await requireSiteCan(context.supabase, context.userId, "decide");
    const { data, error } = await context.supabase
      .from("mantra_updates")
      .select("id, title, body, kind, status, message_url, error, created_at, posted_at")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) fail(error);
    return (data ?? []) as MantraUpdate[];
  });

export const saveMantraUpdate = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id: z.string().uuid().optional(),
      title: z.string().trim().min(2).max(120).optional(),
      body: z.string().trim().max(3500).optional(),
      kind: z.enum(["new", "improved", "fixed"]).optional(),
      /** Queue it for the bot to post in the updates channel. */
      post: z.boolean().optional(),
      remove: z.boolean().optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteCan(context.supabase, context.userId, "decide");
    const q = context.supabase.from("mantra_updates");
    const { id, post, remove, ...values } = data;
    const status = post ? { status: "queued", error: null } : {};
    const { error } =
      remove && id
        ? await q.delete().eq("id", id)
        : id
          ? await q.update({ ...values, ...status }).eq("id", id)
          : await q.insert({
              title: values.title ?? "Untitled update",
              body: values.body ?? "",
              kind: values.kind ?? "new",
              status: post ? "queued" : "draft",
            });
    if (error) fail(error);
    return { ok: true };
  });

// ------------------------------------------------------------------ moderators' own cases
// Anyone signed in can open /mod-cases, but only ever sees and changes the cases where they
// were the moderator, matched by the Discord account they signed in with.

const FILE_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
};

type Ctx = { userId: string; user: { user_metadata?: Record<string, unknown> } };

async function myDiscordId(ctx: Ctx) {
  const v = ctx.user.user_metadata?.["discord_id"];
  if (typeof v === "string" && v) return v;
  const { data } = await serviceClient()
    .from("verified_accounts")
    .select("discord_id")
    .eq("user_id", ctx.userId)
    .maybeSingle();
  return (data as { discord_id?: string } | null)?.discord_id ?? null;
}

async function signed(rows: ModBotCase[]) {
  const paths = rows.flatMap((r) => (r.evidence ?? []).filter((e) => e.path).map((e) => e.path!));
  if (!paths.length) return rows;
  const { data } = await serviceClient().storage.from("evidence").createSignedUrls(paths, 3600);
  const urls = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
  return rows.map((r) => ({
    ...r,
    evidence: (r.evidence ?? []).map((e) => (e.path ? { ...e, url: urls.get(e.path) ?? "" } : e)),
  }));
}

async function myCase(ctx: Ctx, id: string) {
  const discord = await myDiscordId(ctx);
  if (!discord) throw new Error("Sign in with the Discord account you moderate with.");
  const { data, error } = await serviceClient()
    .from("modbot_cases")
    .select("*")
    .eq("id", id)
    .eq("moderator_id", discord)
    .maybeSingle();
  if (error) fail(error);
  if (!data) throw new Error("That case isn't yours, or it's gone.");
  const c = data as ModBotCase;
  if (c.review_status === "approved" || c.review_status === "declined")
    throw new Error("This case was already reviewed, so it can't be changed.");
  return c;
}

/** After a change: the review post refreshes, and a held case goes back to the reviewers. */
function resubmit(c: ModBotCase, send: boolean) {
  return {
    review_dirty: true,
    ...(send && c.review_status === "changes_requested"
      ? { review_status: "pending", review_note: null }
      : {}),
  };
}

export const listMyModCases = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    const discord = await myDiscordId(context);
    if (!discord) return { linked: false, cases: [] as ModBotCase[] };
    const { data, error } = await serviceClient()
      .from("modbot_cases")
      .select("*")
      .eq("moderator_id", discord)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) fail(error);
    return { linked: true, cases: await signed((data ?? []) as ModBotCase[]) };
  });

export const updateMyModCase = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id: z.string().uuid(),
      link: z.string().trim().url().max(500).optional(),
      file: z
        .object({
          name: z.string().trim().min(1).max(120),
          dataUrl: z.string().max(11_500_000, "Pick a file under 8 MB."),
        })
        .optional(),
      /** Remove the evidence at this position. */
      remove: z.number().int().min(0).max(20).optional(),
      note: z.string().trim().max(1000).optional(),
      /** Send a case that has changes requested back to the reviewers. */
      send: z.boolean().optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const c = await myCase(context, data.id);
    const db = serviceClient();
    const list = [...(c.evidence ?? [])];
    const by = String(context.user.user_metadata?.["full_name"] ?? "Moderator");
    const at = new Date().toISOString();
    if ((data.link || data.file) && list.length >= 10)
      throw new Error("10 pieces of evidence at most.");
    if (data.link) {
      if (!/^https:\/\//.test(data.link)) throw new Error("Links have to start with https://");
      list.push({
        kind: "link",
        name: data.link.replace(/^https:\/\//, "").slice(0, 80),
        url: data.link,
        added_by: by,
        added_at: at,
      });
    }
    if (data.file) {
      const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(data.file.dataUrl);
      const ext = m ? FILE_TYPES[m[1]!] : undefined;
      if (!m || !ext) throw new Error("Use a picture (PNG, JPG, WEBP, GIF) or a clip (MP4, WEBM).");
      const bytes = Uint8Array.from(atob(m[2]!), (ch) => ch.charCodeAt(0));
      if (bytes.length > 8 * 1_048_576) throw new Error("Pick a file under 8 MB.");
      const path = `modbot/${c.id}/${crypto.randomUUID()}.${ext}`;
      const up = await db.storage
        .from("evidence")
        .upload(path, bytes, { contentType: m[1]!, upsert: false });
      if (up.error) throw new Error("The file couldn't be uploaded. Try again.");
      list.push({
        kind: "file",
        name: data.file.name,
        path,
        type: m[1]!,
        url: "",
        added_by: by,
        added_at: at,
      });
    }
    if (data.remove !== undefined) {
      const [gone] = list.splice(data.remove, 1);
      if (gone?.path) await db.storage.from("evidence").remove([gone.path]);
    }
    const patch: Record<string, unknown> = {
      evidence: list.map(({ url, ...e }) => (e.path ? e : { ...e, url })),
      ...resubmit(c, !!data.send),
    };
    if (data.note !== undefined) patch["moderator_note"] = data.note || null;
    const { error } = await db.from("modbot_cases").update(patch).eq("id", c.id);
    if (error) fail(error);
    return { ok: true };
  });

// ------------------------------------------------------------------ reviewers
// Reviewers are people with a reviewer role in that Discord server (the bot sends the
// members of those roles), plus Mantra site moderators. Reviewers can also decide their own cases.

async function reviewerOf(ctx: Ctx & { supabase: Parameters<typeof siteRanksOf>[0] }) {
  const [discord, ranks, servers] = await Promise.all([
    myDiscordId(ctx),
    siteRanksOf(ctx.supabase, ctx.userId),
    serviceClient()
      .from("modbot_servers")
      .select("guild_id, name, reviewer_role_ids, discord_roles"),
  ]);
  const names = new Map<string, string>();
  const guilds = new Set<string>();
  /** Servers where they can also approve and decline. Junior Moderators only look. */
  const decides = new Set<string>();
  for (const row of (servers.data ?? []) as {
    guild_id: string;
    name: string | null;
    reviewer_role_ids: string[] | null;
    discord_roles: DiscordRef[] | null;
  }[]) {
    names.set(row.guild_id, row.name ?? "Server");
    const roles = new Set(row.reviewer_role_ids ?? []);
    const hit = (row.discord_roles ?? []).some(
      (r) => roles.has(r.id) && !!discord && (r.member_ids ?? []).includes(discord),
    );
    if (hit || siteCan(ranks, "look")) guilds.add(row.guild_id);
    if (hit || siteCan(ranks, "decide")) decides.add(row.guild_id);
  }
  return { discord, guilds, decides, names };
}

export type ReviewCase = ModBotCase & {
  server: string;
  mine: boolean;
  /** Set in the review queue: this person may approve or decline it. */
  can_decide?: boolean;
};

export const listReviewQueue = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    const r = await reviewerOf(context);
    if (!r.guilds.size) return { reviewer: false, cases: [] as ReviewCase[] };
    const { data, error } = await serviceClient()
      .from("modbot_cases")
      .select("*")
      .in("guild_id", [...r.guilds])
      .in("review_status", ["pending", "changes_requested", "approved", "declined"])
      .order("created_at", { ascending: false })
      .limit(150);
    if (error) fail(error);
    const rows = await signed((data ?? []) as ModBotCase[]);
    return {
      reviewer: true,
      cases: rows.map((c): ReviewCase => ({
        ...c,
        can_decide: r.decides.has(c.guild_id ?? ""),
        server: r.names.get(c.guild_id ?? "") ?? "Server",
        mine: !!r.discord && (c as { moderator_id?: string }).moderator_id === r.discord,
      })),
    };
  });

export const reviewModCase = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id: z.string().uuid(),
      decision: z.enum(["approve", "changes", "decline"]),
      note: z.string().trim().max(500).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const r = await reviewerOf(context);
    const db = serviceClient();
    const { data: row, error } = await db
      .from("modbot_cases")
      .select("id, guild_id, moderator_id, review_status")
      .eq("id", data.id)
      .maybeSingle();
    if (error) fail(error);
    const c = row as {
      id: string;
      guild_id: string | null;
      moderator_id: string | null;
      review_status: string;
    } | null;
    if (!c || !c.guild_id || !r.decides.has(c.guild_id))
      throw new Error("You can't review this case.");
    if (c.review_status !== "pending")
      throw new Error("Someone already reviewed it, or it's waiting for changes.");
    if (data.decision === "changes" && !data.note) throw new Error("Say what should change.");
    const status = { approve: "approved", changes: "changes_requested", decline: "declined" }[
      data.decision
    ];
    const { error: upErr } = await db
      .from("modbot_cases")
      .update({
        review_status: status,
        review_note: data.note || null,
        reviewer_id: r.discord,
        reviewer_name: String(context.user.user_metadata?.["full_name"] ?? "Reviewer"),
        reviewed_at: new Date().toISOString(),
        review_dirty: true,
      })
      .eq("id", c.id)
      .eq("review_status", "pending");
    if (upErr) fail(upErr);
    return { ok: true };
  });

/** Player history: every case for a member, by name or Discord ID, in servers you review. */
export const searchModHistory = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ query: z.string().trim().min(2).max(40) }))
  .handler(async ({ context, data }) => {
    const r = await reviewerOf(context);
    if (!r.guilds.size) throw new Error("Only reviewers can look players up.");
    const q = serviceClient()
      .from("modbot_cases")
      .select("*")
      .in("guild_id", [...r.guilds])
      .order("created_at", { ascending: false })
      .limit(50);
    const like = data.query.replace(/[%_,()]/g, "");
    const { data: rows, error } = /^\d{17,20}$/.test(data.query)
      ? await q.eq("user_id", data.query)
      : await q.ilike("user_name", `%${like}%`);
    if (error) fail(error);
    const list = await signed((rows ?? []) as ModBotCase[]);
    return list.map((c): ReviewCase => ({
      ...c,
      server: r.names.get(c.guild_id ?? "") ?? "Server",
      mine: !!r.discord && (c as { moderator_id?: string }).moderator_id === r.discord,
    }));
  });

/** Every recent case in the servers you review, for the Cases page. */
export const listModCases = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    const r = await reviewerOf(context);
    if (!r.guilds.size) return [] as ReviewCase[];
    const { data, error } = await serviceClient()
      .from("modbot_cases")
      .select("*")
      .in("guild_id", [...r.guilds])
      .order("created_at", { ascending: false })
      .limit(300);
    if (error) fail(error);
    return ((data ?? []) as ModBotCase[]).map((c): ReviewCase => ({
      ...c,
      server: r.names.get(c.guild_id ?? "") ?? "Server",
      mine: !!r.discord && (c as { moderator_id?: string }).moderator_id === r.discord,
    }));
  });
