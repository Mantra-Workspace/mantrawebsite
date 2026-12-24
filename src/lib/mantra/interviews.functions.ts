import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { requireSiteRole } from "./access.server";
import { accountCard } from "./account-card.server";
import { agreementsReady, askToSign, notify, notifyAdmins } from "./agreements.server";
import { DEFAULT_TRAINING } from "./interview-defaults.server";
import {
  DEPARTMENTS,
  forTrainee,
  gradeExam,
  stageOf,
  type Department,
  type ExamSheet,
  type InterviewStatus,
  type TicketSheet,
  type TrainingContent,
} from "./interviews";
import { fail, type Db } from "./people.server";
import { serviceClient } from "./service.server";

// Interviews for the Mantra team. Admins add people, edit the training and set the score.
// Trainees only ever reach their own interview, and never get the right answers.
// The bot does the Discord side: it picks up rows with role_state "pending".

const id = z.string().uuid();
const department = z.enum(["staff", "moderator"]);

export interface Interview {
  id: string;
  user_id: string;
  department: Department;
  name: string;
  avatar_url: string | null;
  status: InterviewStatus;
  attempt: number;
  docs_read: string[];
  exam: ExamSheet | null;
  exam_score: number | null;
  exam_at: string | null;
  tickets: TicketSheet | null;
  tickets_at: string | null;
  score: number | null;
  feedback: string | null;
  added_by_name: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  role_state: "pending" | "running" | "done" | "failed";
  role_message: string | null;
  created_at: string;
}

async function contentOf(db: Db, dep: Department): Promise<TrainingContent> {
  const { data, error } = await db
    .from("interview_content")
    .select("content")
    .eq("department", dep)
    .maybeSingle();
  if (error) fail(error, "The training could not be loaded.");
  return (data as { content: TrainingContent } | null)?.content ?? DEFAULT_TRAINING[dep];
}

// ------------------------------------------------------------------------------- admins
export const adminInterviews = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const db = serviceClient();
    const [rows, staff, moderator] = await Promise.all([
      db.from("interviews").select("*").order("created_at", { ascending: false }).limit(200),
      contentOf(db, "staff"),
      contentOf(db, "moderator"),
    ]);
    if (rows.error) fail(rows.error, "The interviews could not be loaded.");
    return {
      interviews: rows.data as unknown as Interview[],
      training: { staff, moderator } as Record<Department, TrainingContent>,
    };
  });

export const adminAddInterview = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ userId: id, department }))
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const db = serviceClient();
    const [who, me, linked] = await Promise.all([
      accountCard(data.userId),
      accountCard(context.userId),
      db.from("verified_accounts").select("discord_id").eq("user_id", data.userId).limit(1),
    ]);
    if (linked.error) fail(linked.error);
    const discord = (linked.data as unknown as { discord_id: string }[])[0]?.discord_id;
    if (!discord)
      throw new Error(
        `${who.name} hasn't connected Discord and Roblox yet, so the bot can't give them the role. Ask them to do that on their dashboard first.`,
      );
    const { error } = await db.from("interviews").insert({
      user_id: data.userId,
      department: data.department,
      name: who.name,
      avatar_url: who.avatar_url,
      discord_id: discord,
      status: "training",
      attempt: 1,
      docs_read: [],
      added_by: context.userId,
      added_by_name: me.name,
      role_state: "pending",
      tell: "added",
    });
    if (error?.code === "23505") throw new Error(`${who.name} is already in training.`);
    if (error) fail(error, "They could not be added. Try again.");
    await notify(
      db,
      [data.userId],
      `Welcome to your ${DEPARTMENTS[data.department].role} training`,
      "Read the guides, take the exam and answer a few example tickets. Take your time.",
      "/interview",
    );
    return { ok: true };
  });

/**
 * Sends the result. Marks are for the example tickets, 0 to 10 each. Whoever passes has to sign
 * the team agreement next, and only gets their Mantra rank after that.
 */
export const adminDecideInterview = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      interviewId: id,
      passed: z.boolean(),
      score: z.number().int().min(0).max(100),
      marks: z.array(z.number().int().min(0).max(10)).max(10),
      feedback: z.string().trim().max(1000),
      rank: z.boolean(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const db = serviceClient();
    const found = await db
      .from("interviews")
      .select("user_id, department, tickets")
      .eq("id", data.interviewId)
      .maybeSingle();
    if (found.error) fail(found.error);
    const row = found.data as Pick<Interview, "user_id" | "department" | "tickets"> | null;
    if (!row) throw new Error("That interview doesn't exist anymore.");
    const sheet = row.tickets ?? [];
    if (sheet.length !== data.marks.length) throw new Error("Give every ticket a mark first.");
    if (data.passed) await agreementsReady(db);
    const me = await accountCard(context.userId);
    const { data: done, error } = await db
      .from("interviews")
      .update({
        status: data.passed ? "passed" : "failed",
        score: data.score,
        feedback: data.feedback || null,
        tickets: sheet.map((t, i) => ({ ...t, mark: data.marks[i] })),
        decided_by_name: me.name,
        decided_at: new Date().toISOString(),
        role_state: "pending",
        role_message: null,
        tell: "result",
      })
      .eq("id", data.interviewId)
      .eq("status", "waiting")
      .select("id");
    if (error) fail(error, "The result could not be saved.");
    if (!(done as unknown[]).length)
      throw new Error("Someone else already sent a result. Have another look.");
    const { role, rank } = DEPARTMENTS[row.department];
    await notify(
      db,
      [row.user_id],
      data.passed ? "You passed your training" : "Your training result is in",
      data.passed
        ? `You scored ${data.score}% and you're now a ${role}. Sign your team agreement to start.`
        : `You scored ${data.score}%, which isn't enough this time. Open it to see why.`,
      "/interview",
    );
    if (data.passed)
      await askToSign(
        db,
        {
          userId: row.user_id,
          role,
          interviewId: data.interviewId,
          // Nobody can change their own ranks, also not this way.
          rankAfter: data.rank && row.user_id !== context.userId ? rank : null,
        },
        { id: context.userId, name: me.name },
      );
    return { ok: true };
  });

export const adminChangeInterview = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ interviewId: id, do: z.enum(["again", "stop", "roles"]) }))
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const db = serviceClient();
    const table = db.from("interviews");
    if (data.do === "roles") {
      const { error } = await table
        .update({ role_state: "pending", role_message: null })
        .eq("id", data.interviewId);
      if (error) fail(error);
      return { ok: true };
    }
    if (data.do === "stop") {
      const { error } = await table
        .update({ status: "stopped", role_state: "pending", role_message: null, tell: null })
        .eq("id", data.interviewId)
        .in("status", ["training", "waiting"]);
      if (error) fail(error);
      return { ok: true };
    }
    const found = await table
      .select("user_id, attempt")
      .eq("id", data.interviewId)
      .eq("status", "failed")
      .maybeSingle();
    if (found.error) fail(found.error);
    const row = found.data as { user_id: string; attempt: number } | null;
    if (!row) throw new Error("Only someone who didn't pass can try again.");
    // The guides count as read; they do the exam and the tickets again.
    const { data: done, error } = await db
      .from("interviews")
      .update({
        status: "training",
        attempt: row.attempt + 1,
        exam: null,
        exam_score: null,
        exam_at: null,
        tickets: null,
        tickets_at: null,
        score: null,
        feedback: null,
        decided_by_name: null,
        decided_at: null,
        role_state: "pending",
        role_message: null,
        tell: "again",
      })
      .eq("id", data.interviewId)
      .eq("status", "failed")
      .select("id");
    if (error?.code === "23505") throw new Error("They're already in another training.");
    if (error) fail(error);
    if ((done as unknown[]).length)
      await notify(
        db,
        [row.user_id],
        "You can try your training again",
        "Have another look at the guides, then take the exam and the tickets again.",
        "/interview",
      );
    return { ok: true };
  });

const key = z.string().min(1).max(40);
const unique = (rows: { id: string }[]) => new Set(rows.map((r) => r.id)).size === rows.length;
const contentShape = z.object({
  passScore: z.number().int().min(1).max(100),
  docs: z
    .array(
      z.object({
        id: key,
        title: z.string().trim().min(1, "Give every guide a title.").max(80),
        body: z.string().trim().min(1, "A guide is still empty.").max(8000),
      }),
    )
    .min(1, "Keep at least one guide.")
    .max(20)
    .refine(unique),
  questions: z
    .array(
      z
        .object({
          id: key,
          text: z.string().trim().min(1, "A question is still empty.").max(300),
          options: z
            .array(z.string().trim().min(1, "An answer is still empty.").max(200))
            .min(2, "Every question needs at least two answers.")
            .max(6),
          right: z.number().int().min(0),
        })
        .refine((x) => x.right < x.options.length, "Pick the right answer for every question."),
    )
    .min(1, "Keep at least one question.")
    .max(40)
    .refine(unique),
  tickets: z
    .array(
      z.object({
        id: key,
        from: z.string().trim().min(1, "Every ticket needs a name.").max(40),
        subject: z.string().trim().min(1, "Every ticket needs a subject.").max(100),
        message: z.string().trim().min(1, "A ticket is still empty.").max(2000),
        followUp: z.string().trim().max(2000),
        lookFor: z.string().trim().max(1000),
      }),
    )
    .max(10)
    .refine(unique),
});

export const adminSaveTraining = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  // Checked below, so the person gets one clear sentence instead of a list of codes.
  .inputValidator(z.object({ department, content: z.unknown() }))
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const parsed = contentShape.safeParse(data.content);
    if (!parsed.success)
      throw new Error(parsed.error.issues[0]?.message ?? "Something is missing.");
    const { error } = await serviceClient().from("interview_content").upsert(
      {
        department: data.department,
        content: parsed.data,
        updated_by: context.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "department" },
    );
    if (error) fail(error, "The training could not be saved.");
    return { ok: true };
  });

// ------------------------------------------------------------------------- the trainee
async function mine(db: Db, userId: string) {
  const { data, error } = await db
    .from("interviews")
    .select("*")
    .eq("user_id", userId)
    .neq("status", "stopped")
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) fail(error, "Your training could not be loaded.");
  return (data as unknown as Interview[])[0] ?? null;
}

/** For the dashboard card. Quietly nothing for everyone else. */
export const myInterviewCard = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    try {
      const i = await mine(serviceClient(), context.userId);
      return i && { department: i.department, status: i.status, decided_at: i.decided_at };
    } catch {
      return null;
    }
  });

export const myInterview = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    const db = serviceClient();
    const i = await mine(db, context.userId);
    if (!i) return null;
    const content = await contentOf(db, i.department);
    const decided = i.status === "passed" || i.status === "failed";
    return {
      id: i.id,
      department: i.department,
      status: i.status,
      attempt: i.attempt,
      docs_read: i.docs_read,
      stage: stageOf(i, content.docs),
      pass_score: content.passScore,
      training: forTrainee(content),
      result: decided ? { score: i.score, feedback: i.feedback, by: i.decided_by_name } : null,
    };
  });

/** The person's own running interview, only when it is at this step. */
async function atStage(userId: string, stage: "docs" | "exam" | "tickets") {
  const db = serviceClient();
  const i = await mine(db, userId);
  if (!i || i.status !== "training") throw new Error("You're not in training right now.");
  const content = await contentOf(db, i.department);
  const now = stageOf(i, content.docs);
  if (now !== stage && !(stage === "docs" && now === "exam"))
    throw new Error("You're already past this step. Reload the page.");
  return { db, i, content };
}

const tellAdmins = (db: Db, i: Interview) =>
  notifyAdmins(
    db,
    `${i.name} finished their training`,
    `${DEPARTMENTS[i.department].role}. Read their answers and send the result.`,
    "/admin?tab=interviews",
  );

export const readTrainingDoc = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ docId: key }))
  .handler(async ({ context, data }) => {
    const { db, i, content } = await atStage(context.userId, "docs");
    if (!content.docs.some((d) => d.id === data.docId))
      throw new Error("This guide was just changed. Reload the page.");
    const { error } = await db
      .from("interviews")
      .update({ docs_read: [...new Set([...i.docs_read, data.docId])] })
      .eq("id", i.id)
      .eq("status", "training");
    if (error) fail(error);
    return { at: new Date().toISOString() };
  });

export const submitExam = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ answers: z.record(key, z.number().int().min(0).max(5)) }))
  .handler(async ({ context, data }) => {
    const { db, i, content } = await atStage(context.userId, "exam");
    const graded = gradeExam(content.questions, data.answers);
    if (!graded)
      throw new Error("A question has no answer, or was just changed. Reload and check it.");
    const now = new Date().toISOString();
    const last = !content.tickets.length;
    const { data: done, error } = await db
      .from("interviews")
      .update({
        exam: graded.sheet,
        exam_score: graded.score,
        exam_at: now,
        ...(last ? { tickets: [], tickets_at: now, status: "waiting" } : {}),
      })
      .eq("id", i.id)
      .eq("status", "training")
      // One go per attempt, also with two tabs open.
      .is("exam_at", null)
      .select("id");
    if (error) fail(error, "Your exam could not be saved. Try again.");
    if (!(done as unknown[]).length) throw new Error("You already handed in this exam.");
    if (last) await tellAdmins(db, i);
    return { ok: true };
  });

export const submitTickets = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      answers: z
        .array(
          z.object({
            id: key,
            reply: z.string().trim().min(1).max(3000),
            followReply: z.string().trim().max(3000),
            ending: z.enum(["solve", "wait", "handover"]),
          }),
        )
        .max(10),
    }),
  )
  .handler(async ({ context, data }) => {
    const { db, i, content } = await atStage(context.userId, "tickets");
    const sheet: TicketSheet = content.tickets.map((t) => {
      const a = data.answers.find((x) => x.id === t.id);
      if (!a || (t.followUp && !a.followReply))
        throw new Error("A ticket has no answer yet, or was just changed. Reload and check it.");
      return { ...t, reply: a.reply, followReply: a.followReply, ending: a.ending };
    });
    const { data: done, error } = await db
      .from("interviews")
      .update({ tickets: sheet, tickets_at: new Date().toISOString(), status: "waiting" })
      .eq("id", i.id)
      .eq("status", "training")
      .select("id");
    if (error) fail(error, "Your answers could not be saved. Try again.");
    if (!(done as unknown[]).length) throw new Error("You already handed these in.");
    await tellAdmins(db, i);
    return { ok: true };
  });
