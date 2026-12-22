import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { memberPerms } from "./access.server";
import { fetchHeadshots, fetchUserByName } from "./roblox.server";
import { serviceClient } from "./service.server";
import type { Perm } from "./perms";
import type { AdonisLog, Appeal, Evidence, ModCase } from "./types";

// In-game punishments from Adonis: the moderator adds evidence, a reviewer approves (keeps it) or
// declines (undoes it in the game). Punished players can appeal (Pro), and moderators can look
// up everything that happened to any player (Pro).

type PgError = { code?: string; message?: string } | null;
function fail(error: PgError, fallback = "That did not work. Try again."): never {
  const code = error?.code ?? "";
  if (["42P01", "PGRST205", "PGRST202", "42703", "PGRST204", "42883"].includes(code))
    throw new Error("Mantra database update pending: apply docs/database.sql through Lovable.");
  if (code === "P0001" && error?.message) throw new Error(error.message);
  throw new Error(fallback);
}
const id = z.string().uuid();
type Db = ReturnType<typeof serviceClient>;
type Ctx = {
  supabase: Db;
  userId: string;
  user: { user_metadata?: Record<string, unknown> };
};

const robloxIdOf = (ctx: Ctx) => {
  const v = ctx.user.user_metadata?.["roblox_id"];
  return typeof v === "string" || typeof v === "number" ? Number(v) : null;
};
const discordIdOf = (ctx: Ctx) => {
  const v = ctx.user.user_metadata?.["discord_id"];
  return typeof v === "string" ? v : null;
};
const nameOf = (ctx: Ctx) =>
  String(
    ctx.user.user_metadata?.["roblox_username"] ??
      ctx.user.user_metadata?.["full_name"] ??
      ctx.user.user_metadata?.["name"] ??
      "Staff",
  );

async function need(ctx: Ctx, ws: string, perm: Perm) {
  const r = await memberPerms(ctx.supabase, ws, ctx.userId);
  if (!r.role) throw new Error("Workspace not found, or you are not a member.");
  if (!r.perms[perm]) throw new Error("You don't have permission to do that.");
  return r;
}

async function planHas(db: Db, ws: string, feature: "appeals" | "player_history") {
  const { data } = await db.rpc("mantra_plan_has", { ws, feature });
  return data === true;
}

/** Swaps stored file paths for short-lived links the browser can open. */
async function signEvidence<T extends { evidence?: Evidence[] | null }>(rows: T[]): Promise<T[]> {
  const paths = rows.flatMap((r) => (r.evidence ?? []).filter((e) => e.path).map((e) => e.path!));
  if (!paths.length) return rows;
  const { data } = await serviceClient().storage.from("evidence").createSignedUrls(paths, 3600);
  const urls = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
  return rows.map((r) => ({
    ...r,
    evidence: (r.evidence ?? []).map((e) => (e.path ? { ...e, url: urls.get(e.path) ?? "" } : e)),
  }));
}

// ------------------------------------------------------------------ undoing actions
const REVERSAL: [RegExp, "unban" | "unmute" | "unjail"][] = [
  [/^(p|perm|temp|time|game|server)?ban$/, "unban"],
  [/^(mute|silence)$/, "unmute"],
  [/^jail$/, "unjail"],
];
/** What undoes a command in the game. Kicks and warnings have nothing to undo. */
export function reversalFor(command: string) {
  return REVERSAL.find(([re]) => re.test(command))?.[1] ?? null;
}

/** A name that is safe to put in a game command. Anything else could smuggle in a second one. */
export const safeUsername = (name: string | null | undefined) =>
  name && /^\w{3,20}$/.test(name) ? name : null;

async function queueReversal(db: Db, log: AdonisLog & { workspace_id: string }) {
  const kind = reversalFor(log.command);
  const username = safeUsername(log.target_username);
  if (!kind || (!log.target_user_id && !username)) {
    await db.from("adonis_logs").update({ reversal_status: "not_needed" }).eq("id", log.id);
    return "Nothing to undo in the game for this one.";
  }
  const { error } = await db.from("game_actions").insert({
    workspace_id: log.workspace_id,
    adonis_log_id: log.id,
    kind,
    source_command: log.command,
    target_user_id: log.target_user_id ?? null,
    target_username: username,
  });
  if (error) fail(error, "The undo could not be queued.");
  await db.from("adonis_logs").update({ reversal_status: "queued" }).eq("id", log.id);
  return `Queued: the game will ${kind} ${log.target_username ?? "them"} within a minute.`;
}

async function notify(
  db: Db,
  userId: string | null,
  ws: string,
  title: string,
  body: string,
  link: string,
) {
  if (!userId) return;
  await db
    .from("notifications")
    .insert({ user_id: userId, workspace_id: ws, kind: "workspace", title, body, link })
    .then(
      () => {},
      () => {},
    );
}

/** The Mantra account behind a Roblox user, if they ever signed in. */
async function accountForRoblox(db: Db, robloxId: number | null | undefined) {
  if (!robloxId) return null;
  const { data } = await db
    .from("verified_accounts")
    .select("user_id")
    .eq("roblox_user_id", robloxId)
    .limit(1)
    .maybeSingle();
  return (data as { user_id: string | null } | null)?.user_id ?? null;
}

// ------------------------------------------------------------------ summary
/** Counts for the home page and nav: what needs this person's attention. */
export const moderationSummary = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const { role, perms } = await memberPerms(context.supabase, data.id, context.userId);
    if (!role) throw new Error("Workspace not found, or you are not a member.");
    const db = context.supabase;
    const rid = robloxIdOf(context);
    const logs = () =>
      db
        .from("adonis_logs")
        .select("id", { count: "exact", head: true })
        .eq("workspace_id", data.id);
    const [mine, pending, appeals] = await Promise.all([
      rid ? logs().eq("roblox_user_id", rid).eq("review_status", "needs_evidence") : null,
      perms.review ? logs().eq("review_status", "pending") : null,
      perms.review
        ? db
            .from("appeals")
            .select("id", { count: "exact", head: true })
            .eq("workspace_id", data.id)
            .eq("status", "pending")
        : null,
    ]);
    return {
      needsEvidence: mine?.count ?? 0,
      pendingReview: pending?.count ?? 0,
      pendingAppeals: appeals?.count ?? 0,
      canReview: perms.review,
    };
  });

// ------------------------------------------------------------------ overview
/** Workspace-wide punishment totals and the latest few, for the moderation home page. */
export const moderationOverview = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const { role, perms } = await memberPerms(context.supabase, data.id, context.userId);
    if (!role) throw new Error("Workspace not found, or you are not a member.");
    if (!perms.moderation && !perms.review)
      throw new Error("You don't have permission to see moderation.");
    const db = context.supabase;
    const count = (status?: ReviewStatusValue) => {
      let q = db
        .from("adonis_logs")
        .select("id", { count: "exact", head: true })
        .eq("workspace_id", data.id)
        .eq("is_punishment", true);
      if (status) q = q.eq("review_status", status);
      return q;
    };
    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
    const [total, needsEvidence, pending, approved, declined, week, recent] = await Promise.all([
      count(),
      count("needs_evidence"),
      count("pending"),
      count("approved"),
      count("declined"),
      count().gte("created_at", weekAgo),
      db
        .from("adonis_logs")
        .select(
          "id, command, args, target_username, target_user_id, roblox_username, review_status, created_at, evidence",
        )
        .eq("workspace_id", data.id)
        .eq("is_punishment", true)
        .order("created_at", { ascending: false })
        .limit(6),
    ]);
    if (recent.error) fail(recent.error, "Recent moderation could not be loaded.");
    type Recent = Pick<
      AdonisLog,
      | "id"
      | "command"
      | "args"
      | "target_username"
      | "target_user_id"
      | "roblox_username"
      | "created_at"
    > & { review_status: NonNullable<AdonisLog["review_status"]>; evidenceCount: number };
    return {
      totals: {
        all: total.count ?? 0,
        needsEvidence: needsEvidence.count ?? 0,
        pending: pending.count ?? 0,
        approved: approved.count ?? 0,
        declined: declined.count ?? 0,
        lastWeek: week.count ?? 0,
      },
      recent: ((recent.data ?? []) as (AdonisLog & { evidence: Evidence[] | null })[]).map(
        ({ evidence, ...r }): Recent => ({
          id: r.id,
          command: r.command,
          args: r.args,
          target_username: r.target_username ?? null,
          target_user_id: r.target_user_id ?? null,
          roblox_username: r.roblox_username,
          review_status: r.review_status ?? "none",
          created_at: r.created_at,
          evidenceCount: (evidence ?? []).length,
        }),
      ),
      canReview: perms.review,
      canModerate: perms.moderation,
    };
  });
type ReviewStatusValue = "needs_evidence" | "pending" | "approved" | "declined";

// ------------------------------------------------------------------ review queue
const queueStatus = z.enum(["pending", "needs_evidence", "decided"]);

export const listReviewQueue = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, status: queueStatus }))
  .handler(async ({ context, data }) => {
    await need(context, data.id, "review");
    let q = context.supabase
      .from("adonis_logs")
      .select("*")
      .eq("workspace_id", data.id)
      .eq("is_punishment", true);
    q =
      data.status === "decided"
        ? q.in("review_status", ["approved", "declined"]).order("reviewed_at", { ascending: false })
        : q.eq("review_status", data.status).order("created_at", { ascending: true });
    const { data: rows, error } = await q.limit(200);
    if (error) fail(error, "The review queue could not be loaded.");
    return signEvidence(rows as AdonisLog[]);
  });

export const decidePunishment = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      logId: z.number().int().positive(),
      decision: z.enum(["approve", "decline"]),
      note: z.string().trim().max(500).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const { role } = await need(context, data.id, "review");
    const db = serviceClient();
    const { data: row } = await db
      .from("adonis_logs")
      .select("*")
      .eq("id", data.logId)
      .eq("workspace_id", data.id)
      .maybeSingle();
    if (!row) throw new Error("That action doesn't exist any more.");
    const log = row as AdonisLog & { workspace_id: string };
    if (log.review_status === "approved" || log.review_status === "declined")
      throw new Error("Someone already decided this one.");
    if (data.decision === "approve" && !(log.evidence ?? []).length)
      throw new Error("Add evidence before approving. Ask the moderator to upload it.");
    const { data: saved, error } = await db
      .from("adonis_logs")
      .update({
        review_status: data.decision === "approve" ? "approved" : "declined",
        reviewed_by: context.userId,
        reviewed_by_name: nameOf(context),
        reviewed_at: new Date().toISOString(),
        review_note: data.note || null,
      })
      .eq("id", log.id)
      // Two people deciding at once: only the first one counts.
      .eq("review_status", log.review_status ?? "none")
      .select("id");
    if (error) fail(error, "The decision could not be saved.");
    if (!saved?.length) throw new Error("Someone already decided this one.");
    const moderator = await accountForRoblox(db, log.roblox_user_id);
    let message = "Approved. The action stays in place.";
    if (data.decision === "decline") message = `Declined. ${await queueReversal(db, log)}`;
    await notify(
      db,
      moderator,
      data.id,
      data.decision === "approve" ? "Your action was approved" : "Your action was declined",
      `:${log.command} on ${log.target_username ?? "a player"}${data.note ? `: ${data.note}` : ""}`,
      `/w/${data.id}/my-actions`,
    );
    return { message };
  });

// ------------------------------------------------------------------ my actions + evidence
export const listMyActions = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const r = await memberPerms(context.supabase, data.id, context.userId);
    if (!r.role) throw new Error("Workspace not found, or you are not a member.");
    const rid = robloxIdOf(context);
    if (!rid) return { linked: false as const, actions: [] as AdonisLog[] };
    const { data: rows, error } = await context.supabase
      .from("adonis_logs")
      .select("*")
      .eq("workspace_id", data.id)
      .eq("roblox_user_id", rid)
      .eq("is_punishment", true)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) fail(error, "Your actions could not be loaded.");
    return { linked: true as const, actions: await signEvidence(rows as AdonisLog[]) };
  });

const FILE_TYPES: Record<string, { ext: string; max: number }> = {
  "image/png": { ext: "png", max: 8 },
  "image/jpeg": { ext: "jpg", max: 8 },
  "image/webp": { ext: "webp", max: 8 },
  "image/gif": { ext: "gif", max: 8 },
  "video/mp4": { ext: "mp4", max: 8 },
  "video/webm": { ext: "webm", max: 8 },
};

/** The action, if this person may add or remove its evidence (its moderator, or a reviewer). */
async function editableLog(ctx: Ctx, ws: string, logId: number) {
  const r = await memberPerms(ctx.supabase, ws, ctx.userId);
  if (!r.role) throw new Error("Workspace not found, or you are not a member.");
  const { data: row } = await serviceClient()
    .from("adonis_logs")
    .select("*")
    .eq("id", logId)
    .eq("workspace_id", ws)
    .maybeSingle();
  if (!row) throw new Error("That action doesn't exist any more.");
  const log = row as AdonisLog;
  if (log.roblox_user_id !== robloxIdOf(ctx) && !r.perms.review)
    throw new Error("Only the moderator who used the command can add evidence.");
  if (log.review_status === "approved" || log.review_status === "declined")
    throw new Error("This one has already been decided.");
  return log;
}

export const addEvidence = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      logId: z.number().int().positive(),
      link: z.string().trim().url().max(500).optional(),
      file: z
        .object({
          name: z.string().trim().min(1).max(120),
          dataUrl: z.string().max(11_500_000, "Pick a file under 8 MB."),
        })
        .optional(),
      note: z.string().trim().max(1000).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const log = await editableLog(context, data.id, data.logId);
    if (!data.link && !data.file && data.note === undefined)
      throw new Error("Add a file, a link or a note.");
    const db = serviceClient();
    const list = [...(log.evidence ?? [])];
    if (list.length >= 10 && (data.link || data.file))
      throw new Error("10 pieces of evidence at most.");
    const by = nameOf(context);
    const at = new Date().toISOString();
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
      const type = m ? FILE_TYPES[m[1]!] : undefined;
      if (!m || !type)
        throw new Error("Use a picture (PNG, JPG, WEBP, GIF) or a clip (MP4, WEBM).");
      const bytes = Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0));
      if (bytes.length > type.max * 1_048_576) throw new Error(`Pick a file under ${type.max} MB.`);
      const path = `${data.id}/${log.id}/${crypto.randomUUID()}.${type.ext}`;
      const up = await db.storage
        .from("evidence")
        .upload(path, bytes, { contentType: m[1]!, upsert: false });
      if (up.error)
        throw new Error(
          "The file could not be uploaded. Apply docs/database.sql if this keeps happening.",
        );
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
    const patch: Record<string, unknown> = { evidence: list };
    if (data.note !== undefined) patch["evidence_note"] = data.note || null;
    if (list.length && log.review_status === "needs_evidence") patch["review_status"] = "pending";
    const { error } = await db.from("adonis_logs").update(patch).eq("id", log.id);
    if (error) fail(error, "The evidence could not be saved.");
    return {
      ok: true,
      status: (patch["review_status"] as string | undefined) ?? log.review_status,
    };
  });

export const removeEvidence = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({ id, logId: z.number().int().positive(), index: z.number().int().min(0) }),
  )
  .handler(async ({ context, data }) => {
    const log = await editableLog(context, data.id, data.logId);
    const db = serviceClient();
    const list = [...(log.evidence ?? [])];
    const [gone] = list.splice(data.index, 1);
    if (!gone) throw new Error("That evidence is already gone.");
    if (gone.path) await db.storage.from("evidence").remove([gone.path]);
    const { error } = await db
      .from("adonis_logs")
      .update({
        evidence: list,
        ...(list.length || log.review_status === "none" ? {} : { review_status: "needs_evidence" }),
      })
      .eq("id", log.id);
    if (error) fail(error, "The evidence could not be removed.");
    return { ok: true };
  });

// ------------------------------------------------------------------ appeals (staff side)
export interface AppealRow extends Appeal {
  action:
    | { source: "game"; log: AdonisLog }
    | {
        source: "discord";
        modCase: Pick<
          ModCase,
          | "id"
          | "number"
          | "kind"
          | "reason"
          | "target_name"
          | "moderator_name"
          | "created_at"
          | "duration_minutes"
        >;
      }
    | null;
}

async function withActions(db: Db, appeals: Appeal[]): Promise<AppealRow[]> {
  const logIds = appeals.map((a) => a.adonis_log_id).filter((x): x is number => !!x);
  const caseIds = appeals.map((a) => a.mod_case_id).filter((x): x is string => !!x);
  const [logs, cases] = await Promise.all([
    logIds.length ? db.from("adonis_logs").select("*").in("id", logIds) : { data: [] },
    caseIds.length
      ? db
          .from("mod_cases")
          .select(
            "id, number, kind, reason, target_name, moderator_name, created_at, duration_minutes",
          )
          .in("id", caseIds)
      : { data: [] },
  ]);
  const signed = await signEvidence((logs.data ?? []) as AdonisLog[]);
  const logBy = new Map(signed.map((l) => [l.id, l]));
  const caseBy = new Map(((cases.data ?? []) as ModCase[]).map((c) => [c.id, c]));
  return appeals.map((a) => ({
    ...a,
    action: a.adonis_log_id
      ? logBy.get(a.adonis_log_id)
        ? { source: "game" as const, log: logBy.get(a.adonis_log_id)! }
        : null
      : a.mod_case_id && caseBy.get(a.mod_case_id)
        ? { source: "discord" as const, modCase: caseBy.get(a.mod_case_id)! }
        : null,
  }));
}

export const listAppeals = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, status: z.enum(["pending", "accepted", "declined", "all"]) }))
  .handler(async ({ context, data }) => {
    await need(context, data.id, "review");
    let q = context.supabase
      .from("appeals")
      .select("*")
      .eq("workspace_id", data.id)
      .order("created_at", { ascending: data.status === "pending" });
    if (data.status !== "all") q = q.eq("status", data.status);
    const { data: rows, error } = await q.limit(200);
    if (error) fail(error, "Appeals could not be loaded.");
    return {
      allowed: await planHas(serviceClient(), data.id, "appeals"),
      appeals: await withActions(serviceClient(), rows as Appeal[]),
    };
  });

export const decideAppeal = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      appealId: id,
      decision: z.enum(["accept", "decline"]),
      note: z.string().trim().max(500).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    await need(context, data.id, "review");
    const db = serviceClient();
    const { data: row } = await db
      .from("appeals")
      .select("*")
      .eq("id", data.appealId)
      .eq("workspace_id", data.id)
      .maybeSingle();
    if (!row) throw new Error("That appeal doesn't exist any more.");
    const appeal = row as Appeal & { user_id: string | null };
    if (appeal.status !== "pending") throw new Error("Someone already decided this appeal.");
    const { data: saved, error } = await db
      .from("appeals")
      .update({
        status: data.decision === "accept" ? "accepted" : "declined",
        decided_by: context.userId,
        decided_by_name: nameOf(context),
        decision_note: data.note || null,
        decided_at: new Date().toISOString(),
      })
      .eq("id", appeal.id)
      .eq("status", "pending")
      .select("id");
    if (error) fail(error, "The decision could not be saved.");
    if (!saved?.length) throw new Error("Someone already decided this appeal.");
    let message = "Appeal declined. The action stays.";
    if (data.decision === "accept") {
      if (appeal.adonis_log_id) {
        const { data: log } = await db
          .from("adonis_logs")
          .select("*")
          .eq("id", appeal.adonis_log_id)
          .single();
        message = `Appeal accepted. ${await queueReversal(db, log as AdonisLog & { workspace_id: string })}`;
      } else if (appeal.mod_case_id) {
        await db.from("bot_jobs").insert({
          workspace_id: data.id,
          kind: "reverse_case",
          payload: { case_id: appeal.mod_case_id },
          created_by: context.userId,
        });
        message = "Appeal accepted. The bot is undoing it in Discord.";
      }
    }
    await notify(
      db,
      appeal.user_id,
      data.id,
      data.decision === "accept" ? "Your appeal was accepted" : "Your appeal was declined",
      data.note ||
        (data.decision === "accept"
          ? "The action against you is being undone."
          : "The original action stays."),
      "/appeal",
    );
    return { message };
  });

// ------------------------------------------------------------------ player history (Pro)
export const playerHistory = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, query: z.string().trim().min(2).max(60) }))
  .handler(async ({ context, data }) => {
    await need(context, data.id, "moderation");
    const db = serviceClient();
    if (!(await planHas(db, data.id, "player_history")))
      throw new Error("Player history is part of Pro.");
    const q = data.query.replace(/^@/, "");
    let robloxId: number | null = null;
    let robloxName: string | null = null;
    let discordId: string | null = null;
    if (/^\d{17,20}$/.test(q)) discordId = q;
    else if (/^\d{1,16}$/.test(q)) robloxId = Number(q);
    else if (/^\w{3,20}$/.test(q)) {
      const u = await fetchUserByName(q).catch(() => null);
      if (u) {
        robloxId = u.id;
        robloxName = u.name;
      }
    }
    // A Discord ID and a Roblox ID belong together if that person ever verified.
    if (discordId && !robloxId) {
      const { data: v } = await db
        .from("verified_accounts")
        .select("roblox_user_id, roblox_username")
        .eq("discord_id", discordId)
        .maybeSingle();
      const link = v as { roblox_user_id: number; roblox_username: string } | null;
      if (link) {
        robloxId = link.roblox_user_id;
        robloxName = link.roblox_username;
      }
    } else if (robloxId && !discordId) {
      const { data: v } = await db
        .from("verified_accounts")
        .select("discord_id, roblox_username")
        .eq("roblox_user_id", robloxId)
        .limit(1)
        .maybeSingle();
      const link = v as { discord_id: string; roblox_username: string } | null;
      if (link) {
        discordId = link.discord_id;
        robloxName = robloxName ?? link.roblox_username;
      }
    }
    const safe = q.replace(/[%,()]/g, "");
    let game = db.from("adonis_logs").select("*").eq("workspace_id", data.id);
    game = robloxId
      ? game.or(`target_user_id.eq.${robloxId},target_username.ilike.${robloxName ?? safe}`)
      : game.ilike("target_username", `%${safe}%`);
    let cases = db.from("mod_cases").select("*").eq("workspace_id", data.id);
    const caseFilters = [
      discordId ? `target_discord_id.eq.${discordId}` : null,
      robloxId ? `target_roblox_id.eq.${robloxId}` : null,
      `target_name.ilike.%${safe}%`,
    ].filter(Boolean);
    cases = cases.or(caseFilters.join(","));
    const [g, c, a] = await Promise.all([
      game.order("created_at", { ascending: false }).limit(200),
      cases.order("created_at", { ascending: false }).limit(200),
      db
        .from("appeals")
        .select("*")
        .eq("workspace_id", data.id)
        .or(
          [
            robloxId ? `roblox_user_id.eq.${robloxId}` : null,
            discordId ? `discord_id.eq.${discordId}` : null,
            `roblox_username.ilike.${safe}`,
          ]
            .filter(Boolean)
            .join(","),
        )
        .order("created_at", { ascending: false }),
    ]);
    // Commands this player used as a moderator are useful context too.
    const used = robloxId
      ? await db
          .from("adonis_logs")
          .select("*")
          .eq("workspace_id", data.id)
          .eq("roblox_user_id", robloxId)
          .order("created_at", { ascending: false })
          .limit(50)
      : { data: [] };
    // Pictures and names for both sides, from their Mantra account or the staff list.
    const [{ data: link }, { data: staffRow }] = await Promise.all([
      db
        .from("verified_accounts")
        .select("user_id, discord_id, roblox_user_id, roblox_username")
        .or(
          [
            robloxId ? `roblox_user_id.eq.${robloxId}` : null,
            discordId ? `discord_id.eq.${discordId}` : null,
          ]
            .filter(Boolean)
            .join(",") || "discord_id.eq.0",
        )
        .limit(1)
        .maybeSingle(),
      db
        .from("staff_members")
        .select("discord_username, discord_avatar, roblox_username")
        .eq("workspace_id", data.id)
        .or(
          [
            robloxId ? `roblox_user_id.eq.${robloxId}` : null,
            discordId ? `discord_id.eq.${discordId}` : null,
          ]
            .filter(Boolean)
            .join(",") || "discord_id.eq.0",
        )
        .limit(1)
        .maybeSingle(),
    ]);
    const v = link as { user_id: string | null; discord_id: string } | null;
    const s = staffRow as { discord_username: string | null; discord_avatar: string | null } | null;
    let discordName = s?.discord_username ?? null;
    let discordAvatar = s?.discord_avatar ?? null;
    if (v?.user_id && (!discordName || !discordAvatar)) {
      const { data: u } = await db.auth.admin.getUserById(v.user_id);
      const meta = (u?.user?.user_metadata ?? {}) as Record<string, unknown>;
      discordName = discordName ?? (meta["discord_name"] as string | undefined) ?? null;
      discordAvatar = discordAvatar ?? (meta["discord_avatar"] as string | undefined) ?? null;
    }
    if (!discordName && discordId) {
      const fromCase = (c.data ?? []).find(
        (x: { target_discord_id?: string | null }) => x.target_discord_id === discordId,
      ) as { target_name?: string } | undefined;
      discordName = fromCase?.target_name ?? null;
    }
    const robloxAvatar = robloxId
      ? ((await fetchHeadshots([robloxId]).catch(() => ({}) as Record<number, string>))[robloxId] ??
        null)
      : null;
    return {
      player: {
        robloxId,
        robloxName: robloxName ?? (robloxId ? null : q),
        robloxAvatar,
        discordId: discordId ?? v?.discord_id ?? null,
        discordName,
        discordAvatar,
        verified: !!v,
      },
      game: await signEvidence((g.data ?? []) as AdonisLog[]),
      discord: (c.data ?? []) as ModCase[],
      appeals: (a.data ?? []) as Appeal[],
      used: (used.data ?? []) as AdonisLog[],
    };
  });

// ------------------------------------------------------------------ appeals (player side)
const APPEALABLE_CASES = ["warn", "timeout", "kick", "ban"];

/**
 * Everything done to the signed-in person, in every workspace that takes appeals. Found by
 * their Roblox and Discord accounts, so they don't need to be a member anywhere.
 */
export const myPunishments = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    const db = serviceClient();
    const rid = robloxIdOf(context);
    const did = discordIdOf(context);
    const [game, discord, mine] = await Promise.all([
      rid
        ? db
            .from("adonis_logs")
            .select("*")
            .eq("target_user_id", rid)
            .eq("is_punishment", true)
            .neq("review_status", "declined")
            .order("created_at", { ascending: false })
            .limit(100)
        : { data: [] },
      did || rid
        ? db
            .from("mod_cases")
            .select(
              "id, number, workspace_id, kind, reason, target_name, created_at, duration_minutes",
            )
            .or(
              [
                did ? `target_discord_id.eq.${did}` : null,
                rid ? `target_roblox_id.eq.${rid}` : null,
              ]
                .filter(Boolean)
                .join(","),
            )
            .in("kind", APPEALABLE_CASES)
            .order("created_at", { ascending: false })
            .limit(100)
        : { data: [] },
      db
        .from("appeals")
        .select("*")
        .eq("user_id", context.userId)
        .order("created_at", { ascending: false }),
    ]);
    const logs = ((game.data ?? []) as (AdonisLog & { workspace_id: string })[]).filter(
      (l) => l.reversal_status !== "done",
    );
    const cases = (discord.data ?? []) as (ModCase & { workspace_id: string })[];
    const wsIds = [
      ...new Set([...logs.map((l) => l.workspace_id), ...cases.map((c) => c.workspace_id)]),
    ];
    const { data: wsRows } = wsIds.length
      ? await db
          .from("workspaces")
          .select("id, name, icon_url, roblox_group_icon, plan, appeals_enabled, appeal_message")
          .in("id", wsIds)
      : { data: [] };
    const workspaces = await Promise.all(
      (
        (wsRows ?? []) as {
          id: string;
          name: string;
          icon_url: string | null;
          roblox_group_icon: string | null;
          appeals_enabled: boolean | null;
          appeal_message: string | null;
        }[]
      ).map(async (w) => ({
        id: w.id,
        name: w.name,
        icon: w.icon_url ?? w.roblox_group_icon,
        message: w.appeal_message,
        open: w.appeals_enabled !== false && (await planHas(db, w.id, "appeals")),
      })),
    );
    // Evidence stays private to staff; players see what happened and why.
    const strip = (l: AdonisLog & { workspace_id: string }) => ({
      id: l.id,
      workspace_id: l.workspace_id,
      command: l.command,
      args: l.args,
      moderator: l.roblox_username,
      created_at: l.created_at,
      review_status: l.review_status,
    });
    return {
      linked: { roblox: !!rid, discord: !!did },
      workspaces,
      game: logs.map(strip),
      discord: cases,
      appeals: (mine.data ?? []) as Appeal[],
    };
  });

export const submitAppeal = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      workspaceId: id,
      adonisLogId: z.number().int().positive().optional(),
      modCaseId: id.optional(),
      reason: z.string().trim().min(10, "Tell them a bit more (10 characters at least).").max(2000),
    }),
  )
  .handler(async ({ context, data }) => {
    if (!!data.adonisLogId === !!data.modCaseId) throw new Error("Pick one action to appeal.");
    const db = serviceClient();
    const { data: ws } = await db
      .from("workspaces")
      .select("id, appeals_enabled")
      .eq("id", data.workspaceId)
      .maybeSingle();
    if (!ws) throw new Error("That workspace doesn't exist any more.");
    if (
      (ws as { appeals_enabled: boolean | null }).appeals_enabled === false ||
      !(await planHas(db, data.workspaceId, "appeals"))
    )
      throw new Error("This group isn't taking appeals on Mantra.");
    const rid = robloxIdOf(context);
    const did = discordIdOf(context);
    // Only the person it was done to can appeal it.
    if (data.adonisLogId) {
      const { data: log } = await db
        .from("adonis_logs")
        .select("target_user_id, workspace_id")
        .eq("id", data.adonisLogId)
        .maybeSingle();
      const l = log as { target_user_id: number | null; workspace_id: string } | null;
      if (!l || l.workspace_id !== data.workspaceId || !rid || l.target_user_id !== rid)
        throw new Error("You can only appeal actions taken against your own account.");
    } else {
      const { data: c } = await db
        .from("mod_cases")
        .select("target_discord_id, target_roblox_id, workspace_id")
        .eq("id", data.modCaseId!)
        .maybeSingle();
      const mc = c as {
        target_discord_id: string | null;
        target_roblox_id: number | null;
        workspace_id: string;
      } | null;
      const mine =
        mc && ((did && mc.target_discord_id === did) || (rid && mc.target_roblox_id === rid));
      if (!mc || mc.workspace_id !== data.workspaceId || !mine)
        throw new Error("You can only appeal actions taken against your own account.");
    }
    const { error } = await db.from("appeals").insert({
      workspace_id: data.workspaceId,
      adonis_log_id: data.adonisLogId ?? null,
      mod_case_id: data.modCaseId ?? null,
      user_id: context.userId,
      roblox_user_id: rid,
      roblox_username:
        (context.user.user_metadata?.["roblox_username"] as string | undefined) ?? null,
      discord_id: did,
      reason: data.reason,
    });
    if (error) {
      if (error.code === "23505")
        throw new Error("You already have an appeal waiting for this one.");
      fail(error, "Your appeal could not be sent.");
    }
    return { ok: true };
  });
