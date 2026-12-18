import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { requireSiteRole } from "./access.server";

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
  moderator_name: string | null;
  action: "warn" | "timeout" | "kick" | "ban" | "unban" | "delete";
  reason: string | null;
  duration_minutes: number | null;
  source: "command" | "automation";
  automation: string | null;
  created_at: string;
}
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
    await requireSiteRole(context.supabase, context.userId, "moderator");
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
    await requireSiteRole(context.supabase, context.userId, "moderator");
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
    await requireSiteRole(context.supabase, context.userId, "moderator");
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
