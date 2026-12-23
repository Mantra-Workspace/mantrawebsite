import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { memberPerms, requirePerm } from "./access.server";
import { fail, loadPeople, nameOf, tell, type Ctx } from "./people.server";
import { signEvidence, storeProof } from "./proof.server";
import { limit } from "./rate-limit.server";
import { serviceClient } from "./service.server";
import type { Evidence } from "./types";

// Tasks: a manager gives someone a job, they send proof that it's done, and somebody else
// approves it or sends it back. Nobody can tick off their own task.

const id = z.string().uuid();

export interface StaffTask {
  id: string;
  title: string;
  details: string | null;
  assignee_id: string;
  assignee_name: string;
  due_at: string | null;
  status: "open" | "review" | "done" | "returned";
  proof: Evidence[];
  proof_note: string | null;
  sent_at: string | null;
  review_note: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
}

const link = (ws: string) => `/w/${ws}/tasks`;

export const listTasks = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const { role, perms } = await memberPerms(context.supabase, data.id, context.userId);
    if (!role) throw new Error("Workspace not found, or you are not a member.");
    let q = context.supabase.from("staff_tasks").select("*").eq("workspace_id", data.id);
    if (!perms.tasks) q = q.eq("assignee_id", context.userId);
    const { data: rows, error } = await q.order("created_at", { ascending: false }).limit(300);
    if (error) fail(error, "Tasks could not be loaded.");
    const tasks = rows as unknown as StaffTask[];
    const signed = await signEvidence(tasks.map((t) => ({ id: t.id, evidence: t.proof ?? [] })));
    return {
      me: context.userId,
      owner: role === "owner",
      canGive: perms.tasks,
      tasks: tasks.map((t, i) => ({ ...t, proof: signed[i]!.evidence })),
    };
  });

export const createTasks = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      title: z.string().trim().min(2).max(120),
      details: z.string().trim().max(2000),
      people: z.array(id).min(1).max(50),
      due_at: z.string().datetime({ offset: true }).nullable(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "tasks");
    limit("task", 60, 10, context.userId);
    const people = (await loadPeople(data.id)).filter(
      (p) => p.userId && data.people.includes(p.userId),
    );
    if (!people.length) throw new Error("Pick someone who has joined this workspace.");
    const by = nameOf(context);
    const { error } = await context.supabase.from("staff_tasks").insert(
      people.map((p) => ({
        workspace_id: data.id,
        title: data.title,
        details: data.details || null,
        assignee_id: p.userId,
        assignee_name: p.name,
        due_at: data.due_at,
        status: "open",
        proof: [],
        created_by: context.userId,
        created_by_name: by,
      })),
    );
    if (error) fail(error, "The task could not be saved.");
    await Promise.all(
      people
        .filter((p) => p.userId !== context.userId)
        .map((p) =>
          tell(p.userId, data.id, `New task: ${data.title}`, `From ${by}.`, link(data.id)),
        ),
    );
    return { given: people.length };
  });

async function loadTask(context: Ctx, ws: string, taskId: string) {
  const { role, perms } = await memberPerms(context.supabase, ws, context.userId);
  if (!role) throw new Error("Workspace not found, or you are not a member.");
  const { data, error } = await context.supabase
    .from("staff_tasks")
    .select("*")
    .eq("id", taskId)
    .eq("workspace_id", ws)
    .maybeSingle();
  if (error) fail(error);
  const task = data as unknown as StaffTask | null;
  if (!task || (!perms.tasks && task.assignee_id !== context.userId))
    throw new Error("That task is gone.");
  return { task, role, perms };
}

const editable = (t: StaffTask) => t.status === "open" || t.status === "returned";

export const addTaskProof = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      taskId: id,
      link: z.string().trim().url().max(500).optional(),
      file: z
        .object({
          name: z.string().trim().min(1).max(120),
          dataUrl: z.string().max(11_500_000, "Pick a file under 8 MB."),
        })
        .optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const { task } = await loadTask(context, data.id, data.taskId);
    if (task.assignee_id !== context.userId)
      throw new Error("Only the person doing it can add proof.");
    if (!editable(task)) throw new Error("It's already being reviewed.");
    limit("proof", 40, 10, context.userId);
    const list = [...(task.proof ?? [])];
    if (list.length >= 10) throw new Error("10 files or links at most.");
    const at = new Date().toISOString();
    if (data.link) {
      if (!/^https:\/\//.test(data.link)) throw new Error("Links have to start with https://");
      list.push({
        kind: "link",
        name: data.link.replace(/^https:\/\//, "").slice(0, 80),
        url: data.link,
        added_at: at,
      });
    } else if (data.file) {
      const { path, type } = await storeProof(`${data.id}/tasks/${task.id}`, data.file.dataUrl);
      list.push({ kind: "file", name: data.file.name, path, type, url: "", added_at: at });
    } else throw new Error("Add a file or a link.");
    const { error } = await context.supabase
      .from("staff_tasks")
      .update({ proof: list })
      .eq("id", task.id);
    if (error) fail(error, "The proof could not be saved.");
    return { ok: true };
  });

export const removeTaskProof = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, taskId: id, index: z.number().int().min(0).max(9) }))
  .handler(async ({ context, data }) => {
    const { task } = await loadTask(context, data.id, data.taskId);
    if (task.assignee_id !== context.userId || !editable(task))
      throw new Error("You can't change this proof now.");
    const list = [...(task.proof ?? [])];
    const [gone] = list.splice(data.index, 1);
    if (!gone) throw new Error("That one is already gone.");
    const { error } = await context.supabase
      .from("staff_tasks")
      .update({ proof: list })
      .eq("id", task.id);
    if (error) fail(error, "The proof could not be removed.");
    if (gone.path) await serviceClient().storage.from("evidence").remove([gone.path]);
    return { ok: true };
  });

export const sendTask = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, taskId: id, note: z.string().trim().max(1000) }))
  .handler(async ({ context, data }) => {
    const { task } = await loadTask(context, data.id, data.taskId);
    if (task.assignee_id !== context.userId)
      throw new Error("Only the person doing it can send it in.");
    if (!editable(task)) throw new Error("It's already being reviewed.");
    if (!(task.proof ?? []).length)
      throw new Error("Add a screenshot, clip or link first, so it can be checked.");
    const { error } = await context.supabase
      .from("staff_tasks")
      .update({
        status: "review",
        proof_note: data.note || null,
        sent_at: new Date().toISOString(),
        review_note: null,
        reviewed_by_name: null,
        reviewed_at: null,
      })
      .eq("id", task.id);
    if (error) fail(error, "It could not be sent.");
    if (task.created_by !== context.userId)
      await tell(
        task.created_by,
        data.id,
        `${task.assignee_name} sent proof: ${task.title}`,
        "Have a look and approve it or send it back.",
        link(data.id),
      );
    return { ok: true };
  });

export const reviewTask = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({ id, taskId: id, approve: z.boolean(), note: z.string().trim().max(1000) }),
  )
  .handler(async ({ context, data }) => {
    const { task, role, perms } = await loadTask(context, data.id, data.taskId);
    if (!perms.tasks) throw new Error("You don't have permission to do that.");
    // Nobody is above the owner, so an owner can close their own tasks.
    if (task.assignee_id === context.userId && role !== "owner")
      throw new Error("Somebody else has to check your own task.");
    if (task.status !== "review") throw new Error("Somebody already checked this one.");
    if (!data.approve && data.note.length < 3)
      throw new Error("Say what's missing, so they can fix it.");
    const { data: done, error } = await context.supabase
      .from("staff_tasks")
      .update({
        status: data.approve ? "done" : "returned",
        review_note: data.note || null,
        reviewed_by_name: nameOf(context),
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", task.id)
      .eq("status", "review")
      .select("id");
    if (error) fail(error, "That could not be saved.");
    if (!(done as unknown[]).length) throw new Error("Somebody already checked this one.");
    if (task.assignee_id !== context.userId)
      await tell(
        task.assignee_id,
        data.id,
        data.approve ? `Approved: ${task.title}` : `Sent back: ${task.title}`,
        data.note || "Nice work.",
        link(data.id),
      );
    return { ok: true };
  });

export const deleteTask = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, taskId: id }))
  .handler(async ({ context, data }) => {
    const { task, perms } = await loadTask(context, data.id, data.taskId);
    if (!perms.tasks) throw new Error("You don't have permission to do that.");
    const { error } = await context.supabase.from("staff_tasks").delete().eq("id", task.id);
    if (error) fail(error, "The task could not be deleted.");
    const files = (task.proof ?? []).flatMap((p) => (p.path ? [p.path] : []));
    if (files.length) await serviceClient().storage.from("evidence").remove(files);
    return { ok: true };
  });
