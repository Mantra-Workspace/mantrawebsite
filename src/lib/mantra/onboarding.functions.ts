import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { requirePerm, requireRole } from "./access.server";
import { rowsOf, type AttendanceRow, type Person } from "./people";
import { fail, loadPeople, nameOf, type Db } from "./people.server";

// What new staff see first: the workspace's own rules to read and agree to (nothing to do with
// Mantra's terms), and a checklist of guides to read, trainings to pass and a session to join.

const id = z.string().uuid();

interface RulesRow {
  rules_text?: string | null;
  rules_version?: number;
  rules_updated_at?: string | null;
}

async function readRules(db: Db, ws: string) {
  const { data } = await db.from("workspaces").select("*").eq("id", ws).maybeSingle();
  const r = (data ?? {}) as RulesRow;
  return {
    text: (r.rules_text ?? "").trim(),
    version: r.rules_version ?? 0,
    updatedAt: r.rules_updated_at ?? null,
  };
}

/** The rules, and whether this person still has to agree to them. */
export const workspaceRules = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const role = await requireRole(context.supabase, data.id, context.userId, "staff");
    const rules = await readRules(context.supabase, data.id);
    if (!rules.text) return { ...rules, agreedAt: null, mustAgree: false };
    const { data: row } = await context.supabase
      .from("rules_agreements")
      .select("version, agreed_at")
      .eq("workspace_id", data.id)
      .eq("user_id", context.userId)
      .maybeSingle();
    const mine = row as unknown as { version: number; agreed_at: string } | null;
    const current = !!mine && mine.version >= rules.version;
    return {
      ...rules,
      agreedAt: current ? mine.agreed_at : null,
      // The owner wrote them.
      mustAgree: !current && role !== "owner",
    };
  });

export const agreeToRules = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, version: z.number().int().min(0) }))
  .handler(async ({ context, data }) => {
    await requireRole(context.supabase, data.id, context.userId, "staff");
    const rules = await readRules(context.supabase, data.id);
    if (rules.version !== data.version)
      throw new Error("The rules just changed. Close this and read the new ones.");
    const at = new Date().toISOString();
    const { error } = await context.supabase.from("rules_agreements").upsert(
      {
        workspace_id: data.id,
        user_id: context.userId,
        version: rules.version,
        name: nameOf(context),
        agreed_at: at,
      },
      { onConflict: "workspace_id,user_id" },
    );
    if (error) fail(error, "That didn't save. Try again.");
    return { at };
  });

export const saveRules = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, text: z.string().trim().max(10000), askAgain: z.boolean() }))
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "admin");
    const before = await readRules(context.supabase, data.id);
    const { error } = await context.supabase
      .from("workspaces")
      .update({
        rules_text: data.text || null,
        rules_version: before.version + (data.askAgain || before.version === 0 ? 1 : 0),
        rules_updated_at: new Date().toISOString(),
      })
      .eq("id", data.id);
    if (error) fail(error, "The rules could not be saved.");
    return { ok: true };
  });

// ------------------------------------------------------------------ checklist
export interface ChecklistStep {
  id: string;
  kind: "guide" | "training" | "session";
  title: string;
  /** What to read, for a guide. */
  text: string;
  document_id: string | null;
  training_id: string | null;
  position: number;
  doneAt: string | null;
}
type StepRow = Omit<ChecklistStep, "text" | "doneAt"> & { body: string | null };

async function readChecklist(db: Db, ws: string) {
  const steps = await db
    .from("checklist_steps")
    .select("*")
    .eq("workspace_id", ws)
    .order("position");
  if (steps.error) fail(steps.error, "The checklist could not be loaded.");
  const rows = steps.data as unknown as StepRow[];
  const [done, docs, results, attendance] = rows.length
    ? await Promise.all([
        db.from("checklist_done").select("*").eq("workspace_id", ws).limit(1000),
        db.from("documents").select("id, title, content").eq("workspace_id", ws),
        db.from("training_results").select("*").eq("workspace_id", ws).limit(1000),
        db
          .from("session_attendance")
          .select("*")
          .eq("workspace_id", ws)
          .in("status", ["present", "late"])
          .order("marked_at")
          .limit(1000),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];
  return {
    rows,
    done: (done.data ?? []) as unknown as { step_id: string; user_id: string; done_at: string }[],
    docs: new Map(
      ((docs.data ?? []) as unknown as { id: string; content: string }[]).map((d) => [d.id, d]),
    ),
    results: (results.data ?? []) as unknown as {
      training_id: string;
      person: string;
      status: string;
      marked_at: string;
    }[],
    attendance: (attendance.data ?? []) as unknown as AttendanceRow[],
  };
}

/** When this person finished a step, or null. Trainings and sessions finish themselves. */
function finished(step: StepRow, p: Person, c: Awaited<ReturnType<typeof readChecklist>>) {
  if (step.kind === "training")
    return (
      rowsOf(c.results, p).find((r) => r.training_id === step.training_id && r.status === "passed")
        ?.marked_at ?? null
    );
  if (step.kind === "session") return rowsOf(c.attendance, p)[0]?.marked_at ?? null;
  return c.done.find((d) => d.step_id === step.id && d.user_id === p.userId)?.done_at ?? null;
}

export const myChecklist = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }): Promise<ChecklistStep[]> => {
    await requireRole(context.supabase, data.id, context.userId, "staff");
    const c = await readChecklist(context.supabase, data.id);
    if (!c.rows.length) return [];
    const me = (await loadPeople(data.id)).find((p) => p.userId === context.userId);
    return c.rows.map((s) => ({
      id: s.id,
      kind: s.kind,
      title: s.title,
      text: (s.document_id ? c.docs.get(s.document_id)?.content : s.body) ?? "",
      document_id: s.document_id,
      training_id: s.training_id,
      position: s.position,
      doneAt: me ? finished(s, me, c) : null,
    }));
  });

/** "I've read this and agree", for a guide. */
export const agreeToGuide = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, stepId: id }))
  .handler(async ({ context, data }) => {
    await requireRole(context.supabase, data.id, context.userId, "staff");
    const { data: step } = await context.supabase
      .from("checklist_steps")
      .select("kind")
      .eq("id", data.stepId)
      .eq("workspace_id", data.id)
      .maybeSingle();
    if ((step as { kind?: string } | null)?.kind !== "guide")
      throw new Error("That step finishes by itself.");
    const at = new Date().toISOString();
    const { error } = await context.supabase
      .from("checklist_done")
      .upsert(
        { step_id: data.stepId, workspace_id: data.id, user_id: context.userId, done_at: at },
        { onConflict: "step_id,user_id" },
      );
    if (error) fail(error, "That didn't save. Try again.");
    return { at };
  });

export const onboardingSetup = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "admin");
    const db = context.supabase;
    const [rules, c, people, agreed, trainings, documents] = await Promise.all([
      readRules(db, data.id),
      readChecklist(db, data.id),
      loadPeople(data.id),
      db.from("rules_agreements").select("*").eq("workspace_id", data.id).limit(1000),
      db.from("trainings").select("id, name").eq("workspace_id", data.id).order("created_at"),
      db.from("documents").select("id, title").eq("workspace_id", data.id).order("title"),
    ]);
    const agreements = (agreed.data ?? []) as unknown as {
      user_id: string;
      version: number;
      agreed_at: string;
    }[];
    return {
      rules,
      steps: c.rows,
      trainings: (trainings.data ?? []) as unknown as { id: string; name: string }[],
      documents: (documents.data ?? []) as unknown as { id: string; title: string }[],
      people: people
        .filter((p) => p.userId && p.status !== "inactive")
        .map((p) => {
          const a = agreements.find((x) => x.user_id === p.userId);
          return {
            key: p.key,
            name: p.name,
            avatar: p.avatar,
            rank: p.rank,
            agreedAt: a && a.version >= rules.version ? a.agreed_at : null,
            done: c.rows.filter((s) => finished(s, p, c)).length,
          };
        }),
    };
  });

export const saveChecklist = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      steps: z
        .array(
          z.object({
            id: id.optional(),
            kind: z.enum(["guide", "training", "session"]),
            title: z.string().trim().min(2, "Give every step a name.").max(80),
            body: z.string().trim().max(5000).nullable(),
            document_id: id.nullable(),
            training_id: id.nullable(),
          }),
        )
        .max(20, "20 steps at most."),
    }),
  )
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "admin");
    const db = context.supabase;
    const [old, docs, trainings] = await Promise.all([
      db.from("checklist_steps").select("id").eq("workspace_id", data.id),
      db.from("documents").select("id").eq("workspace_id", data.id),
      db.from("trainings").select("id").eq("workspace_id", data.id),
    ]);
    if (old.error) fail(old.error, "The checklist could not be saved.");
    const ids = (r: { data: unknown }) =>
      new Set(((r.data ?? []) as { id: string }[]).map((x) => x.id));
    const [oldIds, docIds, trainingIds] = [ids(old), ids(docs), ids(trainings)];
    const rows = data.steps.map((s, position) => {
      if (s.kind === "guide" && !s.document_id && !s.body)
        throw new Error(`Pick a document or write something to read for "${s.title}".`);
      if (s.kind === "guide" && s.document_id && !docIds.has(s.document_id))
        throw new Error(`The document for "${s.title}" is gone.`);
      if (s.kind === "training" && (!s.training_id || !trainingIds.has(s.training_id)))
        throw new Error(`Pick a training for "${s.title}".`);
      return {
        id: s.id && oldIds.has(s.id) ? s.id : crypto.randomUUID(),
        workspace_id: data.id,
        kind: s.kind,
        title: s.title,
        body: s.kind === "guide" && !s.document_id ? s.body : null,
        document_id: s.kind === "guide" ? s.document_id : null,
        training_id: s.kind === "training" ? s.training_id : null,
        position,
      };
    });
    if (rows.length) {
      const { error } = await db.from("checklist_steps").upsert(rows, { onConflict: "id" });
      if (error) fail(error, "The checklist could not be saved.");
    }
    const gone = [...oldIds].filter((x) => !rows.some((r) => r.id === x));
    if (gone.length) {
      const { error } = await db
        .from("checklist_steps")
        .delete()
        .eq("workspace_id", data.id)
        .in("id", gone);
      if (error) fail(error, "The checklist could not be saved.");
    }
    return { ok: true };
  });
