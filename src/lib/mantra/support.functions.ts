import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth, requireMantraAuthAllowSuspended } from "../mantra-auth.server";
import { SUPPORT_TOPICS, type SupportTopic } from "./support-topics";
import { hasSiteRole, requireSiteCan, requireSiteRole } from "./access.server";
import { limit } from "./rate-limit.server";
import { serviceClient } from "./service.server";

// Website support (Support Central). Row level security decides who sees what:
// people see their own tickets, site admins see everyone's. Whether a reply counts as
// "staff" is decided here on the server from the admin check, never by the browser.

export interface SupportTicket {
  id: string;
  number: number;
  user_id: string;
  opener_name: string;
  opener_avatar_url: string | null;
  topic: SupportTopic;
  subject: string;
  status: "open" | "answered" | "closed";
  created_at: string;
  updated_at: string;
  closed_at: string | null;
}
export interface SupportMessage {
  id: string;
  ticket_id: string;
  author_name: string;
  author_avatar_url: string | null;
  from_staff: boolean;
  content: string;
  created_at: string;
}

type PgError = { code?: string; message?: string } | null;
function fail(error: PgError, fallback: string): never {
  const code = error?.code ?? "";
  if (code === "42P01" || code === "PGRST205" || code === "PGRST202")
    throw new Error("Mantra database update pending: apply docs/database.sql.");
  if (code === "42501") throw new Error("You don't have permission to do that.");
  throw new Error(fallback);
}

function whoAmI(user: { user_metadata?: Record<string, unknown> }) {
  const m = user.user_metadata ?? {};
  return {
    name: String(m["full_name"] ?? m["preferred_username"] ?? m["name"] ?? "Someone").slice(0, 60),
    avatar: ((m["avatar_url"] ?? m["picture"]) as string | undefined) ?? null,
  };
}

/**
 * Public plan inquiry (pricing page). Works without an account: the visitor leaves a
 * name and email and the Mantra team replies. Stored server-side, so no login is needed.
 */
export const submitPlanInquiry = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      name: z.string().trim().min(2, "Enter your name.").max(80),
      email: z.string().trim().email("Enter a valid email address.").max(160),
      groupName: z.string().trim().max(120).optional(),
      plan: z.enum(["pro", "ultra"]),
      message: z.string().trim().min(5, "Tell us a little about your group.").max(2000),
    }),
  )
  .handler(async ({ data }) => {
    limit("guest-form", 5, 60);
    const { error } = await serviceClient()
      .from("plan_inquiries")
      .insert({
        name: data.name,
        email: data.email,
        group_name: data.groupName || null,
        plan: data.plan,
        message: data.message,
      });
    if (error) {
      const code = error.code ?? "";
      if (code === "42P01" || code === "PGRST205" || code === "PGRST204" || code === "42703")
        throw new Error(
          "The inquiry form isn't ready yet. Log in and open a ticket in Support Central instead.",
        );
      throw new Error("Your message could not be sent. Try again in a moment.");
    }
    return { ok: true };
  });

export const listSupportTickets = createServerFn({ method: "GET" })
  .middleware([requireMantraAuthAllowSuspended])
  .inputValidator(z.object({ scope: z.enum(["mine", "all"]) }))
  .handler(async ({ context, data }) => {
    if (data.scope === "all") await requireSiteRole(context.supabase, context.userId, "staff");
    let q = context.supabase
      .from("support_tickets")
      .select("*")
      .order("updated_at", { ascending: false })
      .limit(300);
    // Admins can see everything; "mine" narrows it to their own tickets.
    if (data.scope === "mine") q = q.eq("user_id", context.userId);
    const { data: rows, error } = await q;
    if (error) fail(error, "Tickets could not be loaded.");
    return rows as SupportTicket[];
  });

export const openSupportTicket = createServerFn({ method: "POST" })
  .middleware([requireMantraAuthAllowSuspended])
  .inputValidator(
    z.object({
      topic: z.enum(SUPPORT_TOPICS),
      subject: z.string().trim().min(2, "Add a short subject.").max(120),
      message: z.string().trim().min(5, "Tell us a bit more.").max(4000),
    }),
  )
  .handler(async ({ context, data }) => {
    limit("ticket", 5, 60, context.userId);
    const me = whoAmI(context.user);
    const id = crypto.randomUUID();
    const t = await context.supabase.from("support_tickets").insert({
      id,
      user_id: context.userId,
      opener_name: me.name,
      opener_avatar_url: me.avatar,
      topic: data.topic,
      subject: data.subject,
      status: "open",
      updated_at: new Date().toISOString(),
    });
    if (t.error) fail(t.error, "Your ticket could not be sent.");
    const m = await context.supabase.from("support_messages").insert({
      ticket_id: id,
      author_id: context.userId,
      author_name: me.name,
      author_avatar_url: me.avatar,
      from_staff: false,
      content: data.message,
    });
    if (m.error) fail(m.error, "Your message could not be sent.");
    return { id };
  });

export const getSupportTicket = createServerFn({ method: "GET" })
  .middleware([requireMantraAuthAllowSuspended])
  .inputValidator(z.object({ id: z.string().uuid() }))
  .handler(async ({ context, data }) => {
    const [t, m] = await Promise.all([
      context.supabase.from("support_tickets").select("*").eq("id", data.id).maybeSingle(),
      context.supabase
        .from("support_messages")
        .select("id, ticket_id, author_name, author_avatar_url, from_staff, content, created_at")
        .eq("ticket_id", data.id)
        .order("created_at"),
    ]);
    if (t.error) fail(t.error, "The ticket could not be loaded.");
    if (!t.data) throw new Error("Ticket not found.");
    if ((t.data as SupportTicket).user_id !== context.userId)
      await requireSiteRole(context.supabase, context.userId, "staff");
    if (m.error) fail(m.error, "Messages could not be loaded.");
    return { ticket: t.data as SupportTicket, messages: m.data as SupportMessage[] };
  });

export const replySupportTicket = createServerFn({ method: "POST" })
  .middleware([requireMantraAuthAllowSuspended])
  .inputValidator(z.object({ id: z.string().uuid(), content: z.string().trim().min(1).max(4000) }))
  .handler(async ({ context, data }) => {
    const { data: t } = await context.supabase
      .from("support_tickets")
      .select("user_id, status")
      .eq("id", data.id)
      .maybeSingle();
    if (!t) throw new Error("Ticket not found.");
    const ticket = t as { user_id: string; status: string };
    const mine = ticket.user_id === context.userId;
    // Admins answering someone else's ticket reply as staff. Your own ticket is always you.
    const staff = !mine && (await hasSiteRole(context.supabase, context.userId, "staff"));
    if (!mine && !staff) throw new Error("You don't have permission to do that.");
    if (ticket.status === "closed" && !staff)
      throw new Error("This ticket is solved. Reopen it to reply.");
    const me = whoAmI(context.user);
    const ins = await context.supabase.from("support_messages").insert({
      ticket_id: data.id,
      author_id: context.userId,
      author_name: me.name,
      author_avatar_url: me.avatar,
      from_staff: staff,
      content: data.content,
    });
    if (ins.error) fail(ins.error, "Your reply could not be sent.");
    await context.supabase
      .from("support_tickets")
      .update({ status: staff ? "answered" : "open", updated_at: new Date().toISOString() })
      .eq("id", data.id);
    return { ok: true };
  });

export const setSupportTicketStatus = createServerFn({ method: "POST" })
  .middleware([requireMantraAuthAllowSuspended])
  .inputValidator(z.object({ id: z.string().uuid(), status: z.enum(["open", "closed"]) }))
  .handler(async ({ context, data }) => {
    const { data: own } = await context.supabase
      .from("support_tickets")
      .select("user_id")
      .eq("id", data.id)
      .maybeSingle();
    if (!own) throw new Error("Ticket not found.");
    if ((own as { user_id: string }).user_id !== context.userId)
      await requireSiteCan(context.supabase, context.userId, "solve");
    const now = new Date().toISOString();
    const { error } = await context.supabase
      .from("support_tickets")
      .update({
        status: data.status,
        updated_at: now,
        closed_at: data.status === "closed" ? now : null,
      })
      .eq("id", data.id);
    if (error) fail(error, "The ticket could not be updated.");
    return { ok: true };
  });


// ------------------------------------------------------- guest support (no login)
/** Messages from people who cannot log in. Saved by the server, read by staff. */
export interface GuestSupportRequest {
  id: string;
  name: string;
  email: string;
  topic: SupportTopic;
  subject: string;
  message: string;
  status: "new" | "replied" | "closed";
  created_at: string;
}

export const submitGuestSupport = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      name: z.string().trim().min(2, "Enter your name.").max(80),
      email: z.string().trim().email("Enter a valid email address.").max(160),
      topic: z.enum(SUPPORT_TOPICS),
      subject: z.string().trim().min(2, "Add a short subject.").max(120),
      message: z.string().trim().min(5, "Tell us a bit more.").max(4000),
    }),
  )
  .handler(async ({ data }) => {
    limit("guest-form", 5, 60);
    const { error } = await serviceClient()
      .from("support_requests")
      .insert({
        name: data.name,
        email: data.email,
        topic: data.topic,
        subject: data.subject,
        message: data.message,
      });
    if (error) {
      const code = error.code ?? "";
      if (code === "42P01" || code === "PGRST205" || code === "PGRST204" || code === "42703")
        throw new Error(
          "The guest support form is not switched on yet. Read the Docs for help, or log in to open a ticket.",
        );
      throw new Error("Your message could not be sent. Try again in a moment.");
    }
    return { ok: true };
  });

export const listGuestSupport = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    await requireSiteCan(context.supabase, context.userId, "solve");
    const { data, error } = await serviceClient()
      .from("support_requests")
      .select("id, name, email, topic, subject, message, status, created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) fail(error, "Guest messages could not be loaded.");
    return (data ?? []) as GuestSupportRequest[];
  });

export const updateGuestSupport = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id: z.string().uuid(),
      status: z.enum(["new", "replied", "closed"]),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteCan(context.supabase, context.userId, "solve");
    const { error } = await serviceClient()
      .from("support_requests")
      .update({ status: data.status })
      .eq("id", data.id);
    if (error) fail(error, "That did not work.");
    return { ok: true };
  });
