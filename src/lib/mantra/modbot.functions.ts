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
export interface ModBotSettings {
  guild_id: string | null;
  guild_name: string | null;
  log_channel_id: string | null;
  updates_channel_id: string | null;
  mod_role_ids: string[];
  automations: Automations;
  discord_channels: DiscordRef[];
  discord_roles: DiscordRef[];
  bot_last_seen: string | null;
}
export interface ModBotCase {
  id: string;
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
}

export const getModBot = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    await requireSiteRole(context.supabase, context.userId, "moderator");
    const [settings, cases] = await Promise.all([
      context.supabase.from("modbot_settings").select("*").eq("id", 1).maybeSingle(),
      context.supabase
        .from("modbot_cases")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50),
    ]);
    if (settings.error) fail(settings.error);
    if (cases.error) fail(cases.error);
    return {
      settings: settings.data as ModBotSettings | null,
      cases: (cases.data ?? []) as ModBotCase[],
    };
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
    const { error } = await context.supabase
      .from("modbot_settings")
      .update({ ...data, updated_at: new Date().toISOString() })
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
