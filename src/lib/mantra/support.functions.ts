import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth, requireMantraAuthAllowSuspended } from "../mantra-auth.server";
import { SUPPORT_TOPICS, type SupportTopic } from "./support-topics";
import { requireSiteCan, siteRoleOf, requireSiteRole } from "./access.server";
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
  /** Staff only, and missing before the v16 database update. */
  claimed_by?: string | null;
  claimed_name?: string | null;
  /** 1 is thumbs up, -1 is thumbs down. */
  rating?: 1 | -1 | null;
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

/** Who handles a ticket is for the team, not for the person who opened it. */
function forOpener(t: SupportTicket): SupportTicket {
  const { claimed_by: _by, claimed_name: _name, ...rest } = t;
  return rest;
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
    const list = rows as SupportTicket[];
    return data.scope === "mine" ? list.map(forOpener) : list;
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

// -------------------------------------------------------- staff write first
export type ContactPerson = {
  id: string;
  name: string;
  roblox: string | null;
  avatar_url: string | null;
};

/** People staff can write to, by name or Roblox username. Never shows emails. */
export const findToContact = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ search: z.string().trim().min(2).max(40) }))
  .handler(async ({ context, data }) => {
    await requireSiteCan(context.supabase, context.userId, "solve");
    const like = `%${data.search.replace(/^@/, "").replace(/[\\%_]/g, "\\$&")}%`;
    const find = (column: string) =>
      context.supabase
        .from("profiles")
        .select("id, display_name, roblox_username, avatar_url")
        .ilike(column, like)
        .limit(10);
    const [a, b] = await Promise.all([find("display_name"), find("roblox_username")]);
    if (a.error || b.error) throw new Error("The search didn't work. Try again.");
    type Profile = {
      id: string;
      display_name: string | null;
      roblox_username: string | null;
      avatar_url: string | null;
    };
    const found = new Map(
      [...((a.data ?? []) as Profile[]), ...((b.data ?? []) as Profile[])].map((p) => [p.id, p]),
    );
    found.delete(context.userId);
    return [...found.values()].slice(0, 10).map((p): ContactPerson => ({
      id: p.id,
      name: p.display_name || p.roblox_username || "No name yet",
      roblox: p.roblox_username,
      avatar_url: p.avatar_url,
    }));
  });

/** Staff start a conversation. It is a ticket, so the person answers it on the Support page. */
export const contactPerson = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      userId: z.string().uuid(),
      topic: z.enum(SUPPORT_TOPICS),
      subject: z.string().trim().min(2, "Add a short subject.").max(120),
      message: z.string().trim().min(5, "Write a little more.").max(4000),
    }),
  )
  .handler(async ({ context, data }) => {
    const db = context.supabase;
    await requireSiteCan(db, context.userId, "solve");
    if (data.userId === context.userId) throw new Error("You can't write to yourself.");
    limit("contact", 30, 60, context.userId);
    const { data: row } = await db
      .from("profiles")
      .select("display_name, roblox_username, avatar_url")
      .eq("id", data.userId)
      .maybeSingle();
    const to = row as {
      display_name: string | null;
      roblox_username: string | null;
      avatar_url: string | null;
    } | null;
    if (!to) throw new Error("That account doesn't exist any more.");
    const me = whoAmI(context.user);
    const id = crypto.randomUUID();
    const t = await db.from("support_tickets").insert({
      id,
      user_id: data.userId,
      opener_name: (to.display_name || to.roblox_username || "Someone").slice(0, 60),
      opener_avatar_url: to.avatar_url,
      topic: data.topic,
      subject: data.subject,
      status: "answered",
      updated_at: new Date().toISOString(),
    });
    if (t.error) fail(t.error, "Your message could not be sent.");
    const m = await db.from("support_messages").insert({
      ticket_id: id,
      author_id: context.userId,
      author_name: me.name,
      author_avatar_url: me.avatar,
      from_staff: true,
      content: data.message,
    });
    if (m.error) {
      // Don't leave an empty conversation behind.
      await db.from("support_tickets").delete().eq("id", id);
      fail(m.error, "Your message could not be sent.");
    }
    // They write to you, so the answer is yours. Does nothing before the v16 update.
    await db
      .from("support_tickets")
      .update({ claimed_by: context.userId, claimed_name: me.name })
      .eq("id", id);
    // The database already told them "Support replied to ticket #12". This wasn't a reply.
    const { data: made } = await db
      .from("support_tickets")
      .select("number")
      .eq("id", id)
      .maybeSingle();
    const number = (made as { number: number } | null)?.number;
    if (number)
      await db
        .from("notifications")
        .update({ title: `Mantra staff wrote to you: ${data.subject}` })
        .eq("user_id", data.userId)
        .eq("kind", "support")
        .eq("title", `Support replied to ticket #${number}`);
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
    const ticket = t.data as SupportTicket;
    const mine = ticket.user_id === context.userId;
    if (!mine) await requireSiteRole(context.supabase, context.userId, "staff");
    if (m.error) fail(m.error, "Messages could not be loaded.");
    return {
      ticket: mine ? forOpener(ticket) : ticket,
      messages: m.data as SupportMessage[],
    };
  });

export const replySupportTicket = createServerFn({ method: "POST" })
  .middleware([requireMantraAuthAllowSuspended])
  .inputValidator(z.object({ id: z.string().uuid(), content: z.string().trim().min(1).max(4000) }))
  .handler(async ({ context, data }) => {
    const { data: t } = await context.supabase
      .from("support_tickets")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (!t) throw new Error("Ticket not found.");
    const ticket = t as SupportTicket;
    const mine = ticket.user_id === context.userId;
    // Admins answering someone else's ticket reply as staff. Your own ticket is always you.
    const staff = !mine && !!(await siteRoleOf(context.supabase, context.userId));
    if (!mine && !staff) throw new Error("You don't have permission to do that.");
    if (ticket.status === "closed" && !staff)
      throw new Error("This ticket is solved. Reopen it to reply.");
    const me = whoAmI(context.user);
    // Answering a ticket nobody has takes it, so two people never answer the same one.
    if (staff && ticket.claimed_by !== undefined && ticket.claimed_by !== context.userId) {
      const free = ticket.claimed_by === null;
      const { data: got } = free
        ? await context.supabase
            .from("support_tickets")
            .update({ claimed_by: context.userId, claimed_name: me.name })
            .eq("id", data.id)
            .is("claimed_by", null)
            .select("id")
        : { data: null };
      if (!got?.length)
        throw new Error(
          `${(!free && ticket.claimed_name) || "Someone else"} is handling this ticket. Take it over to reply.`,
        );
    }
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
      .select("user_id, number, status")
      .eq("id", data.id)
      .maybeSingle();
    if (!own) throw new Error("Ticket not found.");
    const before = own as Pick<SupportTicket, "user_id" | "number" | "status">;
    const byStaff = before.user_id !== context.userId;
    if (byStaff) await requireSiteCan(context.supabase, context.userId, "solve");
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
    if (byStaff && data.status === "closed" && before.status !== "closed")
      // Nice to have: the ticket is solved even if this doesn't arrive.
      await context.supabase.from("notifications").insert({
        user_id: before.user_id,
        kind: "support",
        title: `Ticket #${before.number} is solved`,
        body: "Did we help? Tell us with a thumbs up or down, or reopen it if you still need us.",
        link: `/support?ticket=${data.id}`,
      });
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
    const { error } = await serviceClient().from("support_requests").insert({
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
