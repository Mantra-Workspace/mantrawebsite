import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { memberPerms, requirePerm, requireRole } from "./access.server";
import { DAY, readAll, weeklyPoints } from "./activity.server";
import {
  attendanceOf,
  checkRule,
  rowsOf,
  type AttendanceRow,
  type Person,
  type PromotionCheck,
  type PromotionRule,
} from "./people";
import { fail, loadPeople, nameOf, tell, type Db } from "./people.server";
import type { QuotaMode, Session } from "./types";

// Trainings (who passed, what's missing), session attendance and promotion suggestions.

const id = z.string().uuid();
const personKey = z.string().regex(/^[rdu][0-9a-f-]{1,40}$/);

export interface Training {
  id: string;
  name: string;
  description: string | null;
  required: boolean;
}
interface ResultRow {
  training_id: string;
  person: string;
  name: string;
  status: "passed" | "failed";
  marked_by_name: string | null;
  marked_at: string;
}
export interface TrainingPerson {
  key: string;
  name: string;
  avatar: string | null;
  rank: string | null;
  me: boolean;
  results: Record<string, { status: "passed" | "failed"; by: string | null; at: string }>;
}

async function readTrainings(db: Db, ws: string) {
  const [trainings, results] = await Promise.all([
    db.from("trainings").select("*").eq("workspace_id", ws).order("created_at"),
    // Missing before the database update; the line below says so.
    readAll<ResultRow>((from, to) =>
      db
        .from("training_results")
        .select("*")
        .eq("workspace_id", ws)
        .order("marked_at", { ascending: true })
        .range(from, to),
    ).catch(() => [] as ResultRow[]),
  ]);
  if (trainings.error) fail(trainings.error, "Trainings could not be loaded.");
  return { trainings: trainings.data as unknown as Training[], results };
}

/** Staff see their own record. People who mark trainings see everyone's. */
export const trainingBoard = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const { role, perms } = await memberPerms(context.supabase, data.id, context.userId);
    if (!role) throw new Error("Workspace not found, or you are not a member.");
    const all = perms.trainings || perms.records;
    const [{ trainings, results }, people] = await Promise.all([
      readTrainings(context.supabase, data.id),
      loadPeople(data.id),
    ]);
    const list = people
      .filter((p) => p.userId === context.userId || (all && p.status !== "inactive"))
      .map((p): TrainingPerson => ({
        key: p.key,
        name: p.name,
        avatar: p.avatar,
        rank: p.rank,
        me: p.userId === context.userId,
        results: Object.fromEntries(
          rowsOf(results, p).map((r) => [
            r.training_id,
            { status: r.status, by: r.marked_by_name, at: r.marked_at },
          ]),
        ),
      }));
    return { trainings, people: list, canMark: perms.trainings, seesAll: all };
  });

export const saveTraining = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      trainingId: id.optional(),
      name: z.string().trim().min(2).max(60),
      description: z.string().trim().max(500),
      required: z.boolean(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "trainings");
    const values = {
      name: data.name,
      description: data.description || null,
      required: data.required,
    };
    const t = context.supabase.from("trainings");
    const { error } = data.trainingId
      ? await t.update(values).eq("id", data.trainingId).eq("workspace_id", data.id)
      : await t.insert({ ...values, workspace_id: data.id });
    if (error) fail(error, "The training could not be saved.");
    return { ok: true };
  });

export const deleteTraining = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, trainingId: id }))
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "trainings");
    const { error } = await context.supabase
      .from("trainings")
      .delete()
      .eq("id", data.trainingId)
      .eq("workspace_id", data.id);
    if (error) fail(error, "The training could not be deleted.");
    return { ok: true };
  });

export const markTraining = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      trainingId: id,
      people: z.array(personKey).min(1).max(200),
      status: z.enum(["passed", "failed"]).nullable(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "trainings");
    const { data: t } = await context.supabase
      .from("trainings")
      .select("*")
      .eq("id", data.trainingId)
      .eq("workspace_id", data.id)
      .maybeSingle();
    if (!t) throw new Error("That training is gone.");
    const training = t as unknown as Training;
    const people = (await loadPeople(data.id)).filter((p) => data.people.includes(p.key));
    if (!people.length) throw new Error("That person isn't on the team any more.");
    const by = nameOf(context);
    // Start clean, so a mark saved under an older key of theirs doesn't stay behind.
    const gone = await context.supabase
      .from("training_results")
      .delete()
      .eq("training_id", data.trainingId)
      .in(
        "person",
        people.flatMap((p) => p.keys),
      );
    if (gone.error) fail(gone.error, "That could not be saved.");
    if (data.status) {
      const { error } = await context.supabase.from("training_results").insert(
        people.map((p) => ({
          training_id: data.trainingId,
          workspace_id: data.id,
          person: p.key,
          name: p.name,
          status: data.status,
          marked_by_name: by,
          marked_at: new Date().toISOString(),
        })),
      );
      if (error) fail(error, "That could not be saved.");
      await Promise.all(
        people
          .filter((p) => p.userId !== context.userId)
          .map((p) =>
            tell(
              p.userId,
              data.id,
              data.status === "passed"
                ? `You passed ${training.name}`
                : `${training.name}: not passed yet`,
              data.status === "passed"
                ? `${by} marked it on your record.`
                : `${by} marked it. Ask them when you can try again.`,
              `/w/${data.id}/trainings`,
            ),
          ),
      );
    }
    return { ok: true };
  });

// ------------------------------------------------------------------ attendance
const attendanceStatus = z.enum(["present", "late", "absent", "excused"]);

async function canMarkSession(
  context: { supabase: Db; userId: string },
  ws: string,
  sessionId: string,
) {
  const { role, perms } = await memberPerms(context.supabase, ws, context.userId);
  if (!role) throw new Error("Workspace not found, or you are not a member.");
  const { data } = await context.supabase
    .from("sessions")
    .select("*")
    .eq("id", sessionId)
    .eq("workspace_id", ws)
    .maybeSingle();
  if (!data) throw new Error("That session is gone.");
  const session = data as unknown as Session;
  if (!perms.sessions && session.host_user_id !== context.userId)
    throw new Error("Only the host can take attendance.");
  return session;
}

export interface AttendancePerson {
  key: string;
  name: string;
  avatar: string | null;
  rank: string | null;
  /** The slot they signed up for, or "Host". */
  slot: string | null;
  status: AttendanceRow["status"] | null;
  source: AttendanceRow["source"] | null;
}

export const sessionAttendance = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, sessionId: id }))
  .handler(async ({ context, data }) => {
    const session = await canMarkSession(context, data.id, data.sessionId);
    const [rows, people] = await Promise.all([
      context.supabase.from("session_attendance").select("*").eq("session_id", data.sessionId),
      loadPeople(data.id),
    ]);
    if (rows.error) fail(rows.error, "Attendance could not be loaded.");
    const marks = rows.data as unknown as AttendanceRow[];
    return people
      .map((p): AttendancePerson & { active: boolean } => {
        const slot = p.userId
          ? ((session.slots ?? []).find((s) => s.user_id === p.userId)?.name ??
            (session.host_user_id === p.userId ? "Host" : null))
          : null;
        const mark = rowsOf(marks, p)[0];
        return {
          key: p.key,
          name: p.name,
          avatar: p.avatar,
          rank: p.rank,
          slot,
          status: mark?.status ?? null,
          source: mark?.source ?? null,
          active: p.status !== "inactive",
        };
      })
      .filter((p) => p.active || p.slot || p.status)
      .sort(
        (a, b) =>
          Number(!!b.slot) - Number(!!a.slot) ||
          Number(!!b.status) - Number(!!a.status) ||
          a.name.localeCompare(b.name),
      );
  });

export const saveAttendance = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      sessionId: id,
      marks: z
        .array(z.object({ person: personKey, status: attendanceStatus.nullable() }))
        .min(1)
        .max(500),
    }),
  )
  .handler(async ({ context, data }) => {
    await canMarkSession(context, data.id, data.sessionId);
    const people = new Map((await loadPeople(data.id)).map((p) => [p.key, p]));
    const marks = data.marks.filter((m) => people.has(m.person));
    if (!marks.length) throw new Error("Those people aren't on the team any more.");
    const { error: gone } = await context.supabase
      .from("session_attendance")
      .delete()
      .eq("session_id", data.sessionId)
      .in(
        "person",
        marks.flatMap((m) => people.get(m.person)!.keys),
      );
    if (gone) fail(gone, "Attendance could not be saved.");
    const rows = marks
      .filter((m) => m.status)
      .map((m) => ({
        session_id: data.sessionId,
        workspace_id: data.id,
        person: m.person,
        name: people.get(m.person)!.name,
        status: m.status,
        source: "web",
        marked_by_name: nameOf(context),
        marked_at: new Date().toISOString(),
      }));
    if (rows.length) {
      const { error } = await context.supabase.from("session_attendance").insert(rows);
      if (error) fail(error, "Attendance could not be saved.");
    }
    return { ok: true };
  });

async function loadAttendance(db: Db, ws: string, days: number) {
  const since = new Date(Date.now() - days * DAY).toISOString();
  const [sessions, rows] = await Promise.all([
    db
      .from("sessions")
      .select("*")
      .eq("workspace_id", ws)
      .gte("starts_at", since)
      .neq("status", "cancelled")
      .order("starts_at", { ascending: false })
      .limit(500),
    db.from("session_attendance").select("session_id").eq("workspace_id", ws).limit(1),
  ]);
  if (rows.error) fail(rows.error, "Attendance could not be loaded.");
  if (sessions.error) fail(sessions.error, "Attendance could not be loaded.");
  return {
    sessions: sessions.data as unknown as Session[],
    rows: await readAll<AttendanceRow>((from, to) =>
      db
        .from("session_attendance")
        .select("*")
        .eq("workspace_id", ws)
        .gte("marked_at", since)
        .order("marked_at", { ascending: false })
        .range(from, to),
    ),
  };
}

/** Who signs up and never comes, over the last 90 days. Staff see themselves. */
export const attendanceReport = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const { role, perms } = await memberPerms(context.supabase, data.id, context.userId);
    if (!role) throw new Error("Workspace not found, or you are not a member.");
    const all = perms.sessions || perms.records;
    const [{ sessions, rows }, people] = await Promise.all([
      loadAttendance(context.supabase, data.id, 90),
      loadPeople(data.id),
    ]);
    return {
      seesAll: all,
      taken: new Set(rows.map((r) => r.session_id)).size,
      people: people
        .filter((p) => p.userId === context.userId || (all && p.status !== "inactive"))
        .map((p) => ({
          key: p.key,
          name: p.name,
          avatar: p.avatar,
          rank: p.rank,
          me: p.userId === context.userId,
          ...attendanceOf(p, sessions, rows),
        }))
        .sort((a, b) => b.missed - a.missed || b.came - a.came || a.name.localeCompare(b.name)),
    };
  });

// ------------------------------------------------------------------ promotion suggestions
const RULE_WEEKS = 12;

export interface PromotionSuggestion {
  ruleId: string;
  rule: string;
  toRank: string | null;
  person: string;
  name: string;
  avatar: string | null;
  rank: string | null;
  robloxId: number | null;
  checks: PromotionCheck[];
  ready: boolean;
}

async function suggestions(db: Db, ws: string) {
  const [rulesRes, decidedRes, wsRes, actionsRes, training, attendance, people] = await Promise.all(
    [
      db.from("promotion_rules").select("*").eq("workspace_id", ws).order("created_at"),
      db.from("promotion_decisions").select("*").eq("workspace_id", ws),
      db.from("workspaces").select("quota_mode, quota_points").eq("id", ws).maybeSingle(),
      db
        .from("staff_actions")
        .select("target_name, target_roblox_id, kind, created_at")
        .eq("workspace_id", ws)
        .in("kind", ["warning", "strike", "suspension", "demotion"])
        .order("created_at", { ascending: false })
        .limit(1000),
      readTrainings(db, ws),
      loadAttendance(db, ws, 90),
      loadPeople(ws),
    ],
  );
  if (rulesRes.error) fail(rulesRes.error, "The rules could not be loaded.");
  const rules = rulesRes.data as unknown as PromotionRule[];
  const decided = (decidedRes.data ?? []) as unknown as {
    rule_id: string;
    person: string;
    decision: "approved" | "later";
    decided_at: string;
  }[];
  const w = (wsRes.data ?? {}) as { quota_mode?: QuotaMode; quota_points?: number };
  const quota = w.quota_points ?? 0;
  const needWeeks = Math.min(RULE_WEEKS, Math.max(0, ...rules.map((r) => r.weeks)));
  const points =
    needWeeks && quota > 0
      ? await weeklyPoints(db, ws, w.quota_mode ?? "game", needWeeks, Date.now())
      : new Map<string, number[]>();
  const bad = (actionsRes.data ?? []) as {
    target_name: string;
    target_roblox_id: number | null;
    created_at: string;
  }[];
  const list: PromotionSuggestion[] = [];
  const rankNumbers = new Map(people.filter((p) => p.rank).map((p) => [p.rank!, p.rankNumber]));
  for (const rule of rules) {
    const goal = rule.to_rank ? rankNumbers.get(rule.to_rank) : undefined;
    for (const p of people) {
      if (p.status !== "active") continue;
      if (rule.from_rank && p.rank !== rule.from_rank) continue;
      // Nobody is suggested for the rank they have, or one below it. The owner can't go higher.
      if (rule.to_rank && p.rank === rule.to_rank) continue;
      if (p.rankNumber === 255 || p.rank === "Owner") continue;
      if (goal !== undefined && p.rankNumber >= goal) continue;
      const answer = decided.find((d) => d.rule_id === rule.id && p.keys.includes(d.person));
      // "Not now" comes back after two weeks. An approved one is done.
      if (
        answer &&
        (answer.decision === "approved" || Date.now() - Date.parse(answer.decided_at) < 14 * DAY)
      )
        continue;
      const weeks = Array<number>(needWeeks).fill(0);
      for (const k of p.keys)
        (points.get(k) ?? []).forEach((n, i) => (weeks[i] = (weeks[i] ?? 0) + n));
      let streak = 0;
      for (let i = weeks.length - 1; i >= 0 && quota > 0 && (weeks[i] ?? 0) >= quota; i--) streak++;
      const checks = checkRule(rule, {
        streak,
        quota,
        lastWarning:
          bad.find((a) =>
            a.target_roblox_id
              ? a.target_roblox_id === p.robloxId
              : a.target_name.toLowerCase() === p.name.toLowerCase(),
          )?.created_at ?? null,
        passed: new Set(
          rowsOf(training.results, p)
            .filter((r) => r.status === "passed")
            .map((r) => r.training_id),
        ),
        trainings: training.trainings,
        attended: attendanceOf(p, attendance.sessions, attendance.rows).came,
      });
      const met = checks.filter((c) => c.ok).length;
      if (!checks.length || met === 0) continue;
      list.push({
        ruleId: rule.id,
        rule: rule.name,
        toRank: rule.to_rank,
        person: p.key,
        name: p.name,
        avatar: p.avatar,
        rank: p.rank,
        robloxId: p.robloxId,
        checks,
        ready: met === checks.length,
      });
    }
  }
  const missing = (s: PromotionSuggestion) => s.checks.filter((c) => !c.ok).length;
  list.sort((a, b) => missing(a) - missing(b) || a.name.localeCompare(b.name));
  return {
    rules,
    list,
    quota,
    trainings: training.trainings,
    ranks: [
      ...new Map(
        people.filter((p) => p.rank).map((p) => [p.rank!, p.rankNumber] as const),
      ).entries(),
    ]
      .sort((a, b) => a[1] - b[1])
      .map(([name]) => name),
  };
}

export const promotionBoard = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "records");
    return suggestions(context.supabase, data.id);
  });

export const savePromotionRule = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      ruleId: id.optional(),
      name: z.string().trim().min(2).max(60),
      from_rank: z.string().trim().max(60).nullable(),
      to_rank: z.string().trim().max(60).nullable(),
      weeks: z.number().int().min(0).max(RULE_WEEKS),
      clean_days: z.number().int().min(0).max(365),
      training_ids: z.array(id).max(20),
      min_attended: z.number().int().min(0).max(100),
    }),
  )
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "records");
    const { id: ws, ruleId, ...values } = data;
    if (!values.weeks && !values.clean_days && !values.training_ids.length && !values.min_attended)
      throw new Error("Ask for at least one thing, or everyone would be ready.");
    if (values.from_rank && values.from_rank === values.to_rank)
      throw new Error("Pick two different ranks.");
    const t = context.supabase.from("promotion_rules");
    const { error } = ruleId
      ? await t.update(values).eq("id", ruleId).eq("workspace_id", ws)
      : await t.insert({ ...values, workspace_id: ws });
    if (error) fail(error, "The rule could not be saved.");
    return { ok: true };
  });

export const deletePromotionRule = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, ruleId: id }))
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "records");
    const { error } = await context.supabase
      .from("promotion_rules")
      .delete()
      .eq("id", data.ruleId)
      .eq("workspace_id", data.id);
    if (error) fail(error, "The rule could not be deleted.");
    return { ok: true };
  });

/** People decide, not Mantra: approving writes the promotion on their record. */
export const decidePromotion = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({ id, ruleId: id, person: personKey, decision: z.enum(["approved", "later"]) }),
  )
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "records");
    const board = await suggestions(context.supabase, data.id);
    const s = board.list.find((x) => x.ruleId === data.ruleId && x.person === data.person);
    if (!s) throw new Error("Somebody already decided on this one.");
    if (data.decision === "approved" && !s.ready)
      throw new Error(`${s.name} doesn't meet the rule any more.`);
    const person: Person | undefined = (await loadPeople(data.id)).find((p) => p.key === s.person);
    if (data.decision === "approved" && person?.userId === context.userId)
      throw new Error("Somebody else has to approve your own promotion.");
    const by = nameOf(context);
    const { error } = await context.supabase.from("promotion_decisions").upsert(
      {
        rule_id: data.ruleId,
        workspace_id: data.id,
        person: data.person,
        decision: data.decision,
        decided_by_name: by,
        decided_at: new Date().toISOString(),
      },
      { onConflict: "rule_id,person" },
    );
    if (error) fail(error, "That could not be saved.");
    if (data.decision === "approved") {
      const saved = await context.supabase.from("staff_actions").insert({
        workspace_id: data.id,
        target_name: s.name.slice(0, 40),
        target_roblox_id: s.robloxId,
        kind: "promotion",
        reason: `Met "${s.rule}": ${s.checks.map((c) => c.label.toLowerCase()).join(", ")}.`,
        from_rank: s.rank?.slice(0, 40) ?? null,
        to_rank: s.toRank?.slice(0, 40) ?? null,
        created_by: context.userId,
        created_by_name: by,
      });
      if (saved.error) {
        await context.supabase
          .from("promotion_decisions")
          .delete()
          .eq("rule_id", data.ruleId)
          .eq("person", data.person);
        fail(saved.error, "The promotion could not be saved.");
      }
      await tell(
        person?.userId,
        data.id,
        s.toRank ? `You're getting promoted to ${s.toRank}` : "You're getting promoted",
        `${by} approved it. Well done!`,
        `/w/${data.id}`,
      );
    }
    return { ok: true };
  });

/** Everyone who can be picked in a form: people with a Mantra account in this workspace. */
export const listPeople = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context.supabase, data.id, context.userId, "staff");
    return (await loadPeople(data.id))
      .filter((p) => p.status !== "inactive")
      .map((p) => ({
        key: p.key,
        name: p.name,
        avatar: p.avatar,
        rank: p.rank,
        userId: p.userId,
        me: p.userId === context.userId,
      }));
  });
