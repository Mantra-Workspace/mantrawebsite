import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { serviceClient } from "@/lib/mantra/service.server";

/**
 * Mantra public API, v1.
 *
 *   Authorization: Bearer mk_live_...   (create keys in Workspace → Settings → API)
 *
 * Every request is checked and counted by the database (mantra_api_check), which also
 * enforces the plan's daily limit. All queries below are scoped to the key's workspace.
 */

type Plan = "free" | "pro" | "ultra";
const rank: Record<Plan, number> = { free: 0, pro: 1, ultra: 2 };

const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extra,
    },
  });
const err = (status: number, code: string, message: string) =>
  json(status, { error: { code, message } });

type Ctx = {
  ws: string;
  plan: Plan;
  db: ReturnType<typeof serviceClient>;
  limit: number;
  used: number;
};

async function authorize(request: Request): Promise<Ctx | Response> {
  const key = request.headers
    .get("authorization")
    ?.replace(/^Bearer\s+/i, "")
    .trim();
  if (!key || !/^mk_live_[a-f0-9]{48}$/.test(key)) {
    return err(401, "missing_key", "Send your API key as: Authorization: Bearer mk_live_...");
  }
  let db: ReturnType<typeof serviceClient>;
  try {
    db = serviceClient();
  } catch {
    return err(503, "unavailable", "The API isn't set up on this server yet.");
  }
  const { data, error } = await db.rpc("mantra_api_check", { p_key: key });
  if (error) return err(503, "unavailable", "Try again in a moment.");
  const r = data as {
    ok: boolean;
    error?: string;
    workspace_id?: string;
    plan?: string;
    limit?: number;
    used?: number;
  };
  if (!r.ok) {
    if (r.error === "rate_limited")
      return err(429, "rate_limited", `Daily limit of ${r.limit} requests reached.`);
    if (r.error === "workspace_suspended")
      return err(403, "suspended", "This workspace is suspended.");
    return err(401, "invalid_key", "That API key isn't valid or was revoked.");
  }
  // Custom plans unlock endpoints by the tier they are based on.
  let tier: Plan = r.plan === "pro" || r.plan === "ultra" ? r.plan : "free";
  if (r.plan && !(r.plan in rank)) {
    const { data: limits } = await db
      .from("plan_limits")
      .select("base_tier")
      .eq("plan", r.plan)
      .maybeSingle();
    const base = (limits as { base_tier?: string } | null)?.base_tier;
    tier = base === "pro" || base === "ultra" ? base : "free";
  }
  return { ws: r.workspace_id!, plan: tier, db, limit: r.limit!, used: r.used! };
}

const needs = (ctx: Ctx, plan: Plan) =>
  rank[ctx.plan] >= rank[plan]
    ? null
    : err(403, "plan_required", `This endpoint needs the ${plan} plan.`);

async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<T | Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return err(400, "bad_json", "Send a JSON body.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    return err(400, "invalid_body", parsed.error.issues[0]?.message ?? "Check the body.");
  return parsed.data;
}

const iso = z.string().datetime({ offset: true });

async function handle(request: Request, path: string): Promise<Response> {
  const auth = await authorize(request);
  if (auth instanceof Response) return auth;
  const ctx = auth;
  const { db, ws } = ctx;
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const usage = { "x-ratelimit-limit": String(ctx.limit), "x-ratelimit-used": String(ctx.used) };
  const ok = (data: unknown) => json(200, { data }, usage);
  const route = `${method} ${path.replace(/\/+$/, "")}`;

  // ---------------------------------------------------- Roblox games and Discord bots (Free)
  // GET roblox/{robloxUserId}: is this player staff here? rank, leave and this week's points.
  // GET discord/{discordUserId}: the Roblox account a Discord member verified with, plus the same.
  const lookup = /^GET (roblox|discord)\/(\d{1,20})$/.exec(route);
  if (lookup) {
    const [, kind, idText] = lookup as unknown as [string, "roblox" | "discord", string];
    let robloxId: number | null = kind === "roblox" ? Number(idText) : null;
    let discordId: string | null = kind === "discord" ? idText : null;
    let robloxName: string | null = null;
    const { data: link } = await (
      kind === "discord"
        ? db
            .from("verified_accounts")
            .select("discord_id, roblox_user_id, roblox_username")
            .eq("discord_id", idText)
        : db
            .from("verified_accounts")
            .select("discord_id, roblox_user_id, roblox_username")
            .eq("roblox_user_id", Number(idText))
    ).limit(1);
    const acc = (link ?? [])[0] as
      { discord_id: string; roblox_user_id: number; roblox_username: string } | undefined;
    if (acc) {
      robloxId = acc.roblox_user_id;
      robloxName = acc.roblox_username;
    }
    if (kind === "discord" && !acc)
      return err(404, "not_verified", "That Discord user hasn't verified with Mantra.");
    const { data: staffRow } = await db
      .from("staff_members")
      .select("roblox_username, rank_number, rank_name, status")
      .eq("workspace_id", ws)
      .eq("roblox_user_id", robloxId!)
      .maybeSingle();
    const staff = staffRow as {
      roblox_username: string;
      rank_number: number;
      rank_name: string;
      status: string;
    } | null;
    // The Discord ID behind a Roblox account is only shared for this workspace's own staff.
    if (kind === "roblox") discordId = staff && acc ? acc.discord_id : null;
    const since = new Date(Date.now() - 7 * 86400000);
    const [{ data: logs }, { data: msgs }, { data: wsRow }] = await Promise.all([
      db
        .from("activity_logs")
        .select("minutes")
        .eq("workspace_id", ws)
        .eq("roblox_user_id", robloxId!)
        .gte("started_at", since.toISOString()),
      acc
        ? db
            .from("message_activity")
            .select("messages")
            .eq("workspace_id", ws)
            .eq("discord_id", acc.discord_id)
            .gte("day", since.toISOString().slice(0, 10))
        : Promise.resolve({ data: [] }),
      db.from("workspaces").select("quota_mode, quota_points").eq("id", ws).single(),
    ]);
    const w = (wsRow ?? {}) as { quota_mode?: string; quota_points?: number };
    const minutes = ((logs ?? []) as { minutes: number }[]).reduce((n, r) => n + r.minutes, 0);
    const messages = ((msgs ?? []) as { messages: number }[]).reduce((n, r) => n + r.messages, 0);
    const mode = w.quota_mode ?? "game";
    const points = (mode !== "discord" ? minutes * 3 : 0) + (mode !== "game" ? messages * 3 : 0);
    const today = new Date().toISOString().slice(0, 10);
    const { data: leave } = await db
      .from("notices")
      .select("starts_on, ends_on")
      .eq("workspace_id", ws)
      .eq("status", "approved")
      .ilike("member_name", staff?.roblox_username ?? robloxName ?? "")
      .lte("starts_on", today)
      .gte("ends_on", today)
      .limit(1);
    return ok({
      roblox_user_id: robloxId,
      roblox_username: staff?.roblox_username ?? robloxName,
      discord_id: discordId,
      verified: !!acc,
      is_staff: !!staff && staff.status !== "inactive",
      rank_number: staff?.rank_number ?? null,
      rank_name: staff?.rank_name ?? null,
      status: staff?.status ?? null,
      on_leave: (leave ?? []).length > 0,
      week: {
        points,
        quota: w.quota_points ?? 0,
        met: !w.quota_points || points >= w.quota_points,
        minutes_in_game: minutes,
        messages,
      },
    });
  }

  switch (route) {
    // ------------------------------------------------------------------ Free
    case "GET leaderboard": {
      const days = Math.min(30, Math.max(1, Number(url.searchParams.get("days")) || 7));
      const since = new Date(Date.now() - days * 86400000);
      const { data } = await db
        .from("activity_logs")
        .select("roblox_user_id, roblox_username, minutes")
        .eq("workspace_id", ws)
        .gte("started_at", since.toISOString())
        .limit(10000);
      const totals = new Map<
        number,
        { roblox_user_id: number; roblox_username: string; minutes: number }
      >();
      for (const r of (data ?? []) as {
        roblox_user_id: number;
        roblox_username: string;
        minutes: number;
      }[]) {
        const t = totals.get(r.roblox_user_id) ?? { ...r, minutes: 0 };
        t.minutes += r.minutes;
        totals.set(r.roblox_user_id, t);
      }
      return ok(
        [...totals.values()]
          .map((t) => ({ ...t, points: t.minutes * 3 }))
          .sort((a, b) => b.points - a.points)
          .slice(0, 50),
      );
    }
    case "GET workspace": {
      const { data } = await db
        .from("workspaces")
        .select("id, name, description, plan, roblox_group_id, roblox_group_name, created_at")
        .eq("id", ws)
        .single();
      return ok(data);
    }
    case "GET staff": {
      const { data } = await db
        .from("staff_members")
        .select(
          "roblox_user_id, roblox_username, display_name, rank_number, rank_name, status, synced_at",
        )
        .eq("workspace_id", ws)
        .neq("status", "inactive")
        .order("rank_number", { ascending: false })
        .limit(1000);
      return ok(data);
    }
    case "GET sessions": {
      const { data } = await db
        .from("sessions")
        .select("id, title, kind, starts_at, duration_minutes, host_name, description, status")
        .eq("workspace_id", ws)
        .gte("starts_at", new Date(Date.now() - 86400000).toISOString())
        .order("starts_at")
        .limit(100);
      return ok(data);
    }
    // ------------------------------------------------------------------- Pro
    case "GET activity": {
      const denied = needs(ctx, "pro");
      if (denied) return denied;
      const days = Math.min(90, Math.max(1, Number(url.searchParams.get("days")) || 7));
      const { data } = await db
        .from("activity_logs")
        .select("roblox_user_id, roblox_username, started_at, ended_at, minutes")
        .eq("workspace_id", ws)
        .gte("started_at", new Date(Date.now() - days * 86400000).toISOString())
        .order("started_at", { ascending: false })
        .limit(5000);
      return ok(data);
    }
    case "GET cases": {
      const denied = needs(ctx, "pro");
      if (denied) return denied;
      const { data } = await db
        .from("mod_cases")
        .select(
          "number, kind, target_name, target_discord_id, target_roblox_id, reason, duration_minutes, moderator_name, source, created_at",
        )
        .eq("workspace_id", ws)
        .order("created_at", { ascending: false })
        .limit(500);
      return ok(data);
    }
    case "POST sessions": {
      const denied = needs(ctx, "pro");
      if (denied) return denied;
      const body = await readBody(
        request,
        z.object({
          title: z.string().trim().min(2).max(80),
          kind: z.enum(["training", "shift", "interview", "meeting", "event"]),
          starts_at: iso,
          duration_minutes: z.number().int().min(5).max(720).default(60),
          host_name: z.string().trim().max(40).optional(),
          description: z.string().trim().max(1000).optional(),
        }),
      );
      if (body instanceof Response) return body;
      const { data, error } = await db
        .from("sessions")
        .insert({ ...body, workspace_id: ws, status: "scheduled", created_by: null })
        .select("id, title, kind, starts_at")
        .single();
      if (error) return err(400, "invalid_body", "The session could not be created.");
      return json(201, { data }, usage);
    }
    case "POST activity": {
      const denied = needs(ctx, "pro");
      if (denied) return denied;
      const body = await readBody(
        request,
        z.object({
          roblox_user_id: z.number().int().positive(),
          roblox_username: z.string().trim().min(1).max(40),
          started_at: iso,
          ended_at: iso,
        }),
      );
      if (body instanceof Response) return body;
      const length = Date.parse(body.ended_at) - Date.parse(body.started_at);
      if (length <= 0 || length > 86400000)
        return err(400, "invalid_body", "Sessions must be under 24 hours.");
      const { error } = await db
        .from("activity_logs")
        .insert({ ...body, workspace_id: ws, source: "api" });
      if (error) return err(400, "invalid_body", "The activity could not be saved.");
      return json(201, { data: { saved: true } }, usage);
    }
    // ----------------------------------------------------------------- Ultra
    case "POST cases": {
      const denied = needs(ctx, "ultra");
      if (denied) return denied;
      const body = await readBody(
        request,
        z.object({
          kind: z.enum(["warn", "timeout", "kick", "ban", "unban", "note"]),
          target_name: z.string().trim().min(1).max(60),
          target_discord_id: z
            .string()
            .regex(/^\d{17,20}$/)
            .optional(),
          target_roblox_id: z.number().int().positive().optional(),
          reason: z.string().trim().min(2).max(1000),
          duration_minutes: z.number().int().min(1).max(40320).optional(),
          moderator_name: z.string().trim().max(60).optional(),
          apply_in_discord: z.boolean().default(false),
        }),
      );
      if (body instanceof Response) return body;
      const { apply_in_discord, ...fields } = body;
      const { data, error } = await db
        .from("mod_cases")
        .insert({
          ...fields,
          workspace_id: ws,
          source: "dashboard",
          moderator_name: fields.moderator_name ?? "API",
        })
        .select("id, number, kind")
        .single();
      if (error || !data) return err(400, "invalid_body", "The case could not be saved.");
      if (apply_in_discord && fields.target_discord_id) {
        await db
          .from("bot_jobs")
          .insert({ workspace_id: ws, kind: "mod_action", payload: { case_id: data.id } });
      }
      return json(201, { data }, usage);
    }
    case "POST announcements": {
      const denied = needs(ctx, "ultra");
      if (denied) return denied;
      const body = await readBody(
        request,
        z.object({
          title: z.string().trim().min(2).max(120),
          body: z.string().trim().min(1).max(5000),
          pinned: z.boolean().default(false),
          post_to_discord: z.boolean().default(false),
        }),
      );
      if (body instanceof Response) return body;
      const { data, error } = await db
        .from("announcements")
        .insert({
          workspace_id: ws,
          title: body.title,
          body: body.body,
          pinned: body.pinned,
          author_name: "API",
          author_id: null,
        })
        .select("id, title")
        .single();
      if (error || !data) return err(400, "invalid_body", "The announcement could not be posted.");
      if (body.post_to_discord) {
        await db.from("bot_jobs").insert({
          workspace_id: ws,
          kind: "announce_post",
          payload: { announcement_id: data.id },
        });
      }
      return json(201, { data }, usage);
    }
    default:
      return err(404, "not_found", `No endpoint for ${method} /api/v1/${path}. See /help#api.`);
  }
}

export const Route = createFileRoute("/api/v1/$")({
  server: {
    handlers: {
      GET: ({ request, params }) => handle(request, (params as { _splat?: string })._splat ?? ""),
      POST: ({ request, params }) => handle(request, (params as { _splat?: string })._splat ?? ""),
    },
  },
});
