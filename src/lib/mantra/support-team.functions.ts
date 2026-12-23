import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth, requireMantraAuthAllowSuspended } from "../mantra-auth.server";
import { hasSiteCan, requireSiteCan } from "./access.server";
import type { SupportTicket } from "./support.functions";

// How the team works on tickets together: claiming, private notes, saved replies and ratings.

const id = z.string().uuid();
type PgError = { code?: string } | null;
function fail(error: PgError, fallback: string): never {
  if (["42P01", "42703", "PGRST204", "PGRST205"].includes(error?.code ?? ""))
    throw new Error("Mantra database update pending: apply docs/setup-all.sql.");
  throw new Error(fallback);
}
type Ctx = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any;
  userId: string;
  user: { user_metadata?: Record<string, unknown> };
};
function myName(ctx: Ctx) {
  const m = ctx.user.user_metadata ?? {};
  return String(m["full_name"] ?? m["preferred_username"] ?? m["name"] ?? "Someone").slice(0, 60);
}

async function ticketOf(ctx: Ctx, ticketId: string) {
  const { data, error } = await ctx.supabase
    .from("support_tickets")
    .select("*")
    .eq("id", ticketId)
    .maybeSingle();
  if (error) fail(error, "The ticket could not be loaded.");
  if (!data) throw new Error("Ticket not found.");
  return data as SupportTicket;
}

// ------------------------------------------------------------------------- claiming
export const claimTicket = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      /** "claim" only works on a free ticket. "takeover" also takes it from `from`. */
      how: z.enum(["claim", "takeover", "release"]),
      from: id.nullable().optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const db = context.supabase;
    await requireSiteCan(db, context.userId, "tickets");
    const ticket = await ticketOf(context, data.id);
    if (ticket.user_id === context.userId)
      throw new Error("This is your own ticket, so someone else has to handle it.");
    const change =
      data.how === "release"
        ? { claimed_by: null, claimed_name: null }
        : { claimed_by: context.userId, claimed_name: myName(context) };
    let q = db.from("support_tickets").update(change).eq("id", data.id);
    // Only if it is still what they saw: two people can press the button at the same time.
    if (data.how === "release") q = q.eq("claimed_by", context.userId);
    else if (data.how === "takeover" && data.from) q = q.eq("claimed_by", data.from);
    else q = q.is("claimed_by", null);
    const { data: done, error } = await q.select("id");
    if (error) fail(error, "That did not work. Try again.");
    if (!done?.length) throw new Error("Someone else just changed this ticket. Have another look.");
    return { ok: true };
  });

// --------------------------------------------------------------------------- rating
export const rateTicket = createServerFn({ method: "POST" })
  .middleware([requireMantraAuthAllowSuspended])
  .inputValidator(z.object({ id, good: z.boolean() }))
  .handler(async ({ context, data }) => {
    const ticket = await ticketOf(context, data.id);
    if (ticket.user_id !== context.userId) throw new Error("You can only rate your own tickets.");
    if (ticket.status !== "closed") throw new Error("You can rate it once it's solved.");
    const { error } = await context.supabase
      .from("support_tickets")
      .update({ rating: data.good ? 1 : -1 })
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) fail(error, "Your answer could not be saved.");
    return { ok: true };
  });

// ---------------------------------------------------------------------------- notes
export type StaffNote = {
  id: string;
  author_id: string | null;
  author_name: string;
  content: string;
  created_at: string;
};
const about = z.union([z.object({ ticketId: id }), z.object({ userId: id })]);
export type NoteAbout = z.infer<typeof about>;

/** Notes are never shown to the person they are about, even when that person is on the team. */
async function noteTarget(ctx: Ctx, on: NoteAbout) {
  if ("ticketId" in on) {
    await requireSiteCan(ctx.supabase, ctx.userId, "tickets");
    if ((await ticketOf(ctx, on.ticketId)).user_id === ctx.userId)
      throw new Error("You can't see notes on your own ticket.");
    return ["ticket_id", on.ticketId] as const;
  }
  await requireSiteCan(ctx.supabase, ctx.userId, "look");
  if (on.userId === ctx.userId) throw new Error("You can't see notes on your own account.");
  return ["user_id", on.userId] as const;
}

export const listNotes = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ about }))
  .handler(async ({ context, data }) => {
    const [column, value] = await noteTarget(context, data.about);
    const { data: rows, error } = await context.supabase
      .from("staff_notes")
      .select("id, author_id, author_name, content, created_at")
      .eq(column, value)
      .order("created_at")
      .limit(200);
    if (error) fail(error, "The notes could not be loaded.");
    return (rows ?? []) as StaffNote[];
  });

export const addNote = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ about, content: z.string().trim().min(1).max(2000) }))
  .handler(async ({ context, data }) => {
    const [column, value] = await noteTarget(context, data.about);
    const { error } = await context.supabase.from("staff_notes").insert({
      [column]: value,
      author_id: context.userId,
      author_name: myName(context),
      content: data.content,
    });
    if (error) fail(error, "The note could not be saved.");
    return { ok: true };
  });

export const deleteNote = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ about, noteId: id }))
  .handler(async ({ context, data }) => {
    const [column, value] = await noteTarget(context, data.about);
    let q = context.supabase.from("staff_notes").delete().eq("id", data.noteId).eq(column, value);
    // Your own notes, or any note for admins.
    if (!(await hasSiteCan(context.supabase, context.userId, "admin")))
      q = q.eq("author_id", context.userId);
    const { data: gone, error } = await q.select("id");
    if (error) fail(error, "The note could not be deleted.");
    if (!gone?.length) throw new Error("You can only delete your own notes.");
    return { ok: true };
  });

// -------------------------------------------------------------------- saved replies
export type SavedReply = { id: string; title: string; content: string };
const MAX_REPLIES = 40;

export const listReplies = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    await requireSiteCan(context.supabase, context.userId, "tickets");
    const { data, error } = await context.supabase
      .from("saved_replies")
      .select("id, title, content")
      .order("title")
      .limit(MAX_REPLIES);
    if (error) fail(error, "The saved replies could not be loaded.");
    return (data ?? []) as SavedReply[];
  });

export const saveReply = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      replyId: id.optional(),
      title: z.string().trim().min(1, "Give it a short name.").max(40),
      content: z.string().trim().min(1, "Write the answer.").max(2000),
    }),
  )
  .handler(async ({ context, data }) => {
    const db = context.supabase;
    await requireSiteCan(db, context.userId, "solve");
    const values = { title: data.title, content: data.content };
    if (data.replyId) {
      const { data: saved, error } = await db
        .from("saved_replies")
        .update(values)
        .eq("id", data.replyId)
        .select("id");
      if (error) fail(error, "The reply could not be saved.");
      if (!saved?.length) throw new Error("Someone deleted that reply.");
      return { ok: true };
    }
    const { count } = await db.from("saved_replies").select("id", { count: "exact", head: true });
    if ((count ?? 0) >= MAX_REPLIES)
      throw new Error(`You can keep ${MAX_REPLIES} saved replies. Delete one first.`);
    const { error } = await db
      .from("saved_replies")
      .insert({ ...values, created_by: context.userId });
    if (error) fail(error, "The reply could not be saved.");
    return { ok: true };
  });

export const deleteReply = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ replyId: id }))
  .handler(async ({ context, data }) => {
    await requireSiteCan(context.supabase, context.userId, "solve");
    const { error } = await context.supabase.from("saved_replies").delete().eq("id", data.replyId);
    if (error) fail(error, "The reply could not be deleted.");
    return { ok: true };
  });
