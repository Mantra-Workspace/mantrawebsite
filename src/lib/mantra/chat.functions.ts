import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { memberPerms, requirePerm } from "./access.server";
import type { PermSet } from "./perms";
import { fail, loadPeople, nameOf, tell, type Ctx, type Db } from "./people.server";
import { limit } from "./rate-limit.server";
import type { MemberRole } from "./types";
import { setVoiceRights, takeOutOfVoice, voicePass, voiceReady, voiceRoom } from "./voice.server";

// Channels to talk in, voice channels and private messages. A private message is a channel for two
// people. Workspace admins can read private messages, and everyone in one is told so.

const id = z.string().uuid();
const HERE_MS = 45_000;
const RANK: Record<MemberRole, number> = { owner: 4, admin: 3, manager: 2, staff: 1 };

export type ChannelKind = "text" | "voice" | "dm";
export type NotifyLevel = "all" | "mentions" | "none";
interface ChannelRow {
  id: string;
  workspace_id: string;
  kind: ChannelKind;
  name: string;
  topic: string | null;
  min_role: "staff" | "manager" | "admin";
  read_only: boolean;
  user_limit: number;
  slow_seconds?: number;
  dm_users: string[];
  dm_names: string[];
  last_at: string | null;
  created_at: string;
}
export interface VoicePerson {
  id: string;
  name: string;
  avatar: string | null;
  muted: boolean;
  deafened: boolean;
  /** Muted or deafened by a host, so they can't undo it themselves. */
  hostMuted: boolean;
  hostDeafened: boolean;
}
/** What hosts have switched off for someone right now. */
export interface ChannelLimit {
  userId: string;
  name: string;
  voiceMuted: boolean;
  voiceDeafened: boolean;
  until: string | null;
  reason: string | null;
  by: string | null;
}
export interface ChatChannel {
  id: string;
  kind: ChannelKind;
  name: string;
  topic: string | null;
  minRole: ChannelRow["min_role"];
  readOnly: boolean;
  userLimit: number;
  slowSeconds: number;
  canWrite: boolean;
  unread: number;
  mentioned: boolean;
  notify: NotifyLevel;
  latest: { id: string; author: string; text: string; at: string; mentionsMe: boolean } | null;
  voice: VoicePerson[];
}
export interface ChatMessage {
  id: string;
  author_id: string | null;
  author_name: string;
  content: string;
  mentions: string[];
  reply_name: string | null;
  reply_text: string | null;
  created_at: string;
  edited_at: string | null;
}

interface Access {
  role: MemberRole;
  perms: PermSet;
}
async function access(ctx: Ctx, ws: string): Promise<Access> {
  const { role, perms } = await memberPerms(ctx.supabase, ws, ctx.userId);
  if (!role) throw new Error("Workspace not found, or you are not a member.");
  return { role: perms.admin && RANK[role] < 3 ? "admin" : role, perms };
}

const inDm = (c: ChannelRow, userId: string) => c.kind === "dm" && c.dm_users.includes(userId);
const sees = (c: ChannelRow, a: Access, userId: string) =>
  c.kind === "dm" ? c.dm_users.includes(userId) : RANK[a.role] >= RANK[c.min_role];
const writes = (c: ChannelRow, a: Access, userId: string) =>
  c.kind === "dm"
    ? c.dm_users.includes(userId)
    : sees(c, a, userId) && (!c.read_only || a.perms.channels);

/** The channel, when this person may open it. Admins may also read (never write in) private messages. */
async function open(ctx: Ctx, ws: string, channelId: string) {
  const a = await access(ctx, ws);
  const { data, error } = await ctx.supabase
    .from("channels")
    .select("*")
    .eq("id", channelId)
    .eq("workspace_id", ws)
    .maybeSingle();
  if (error) fail(error);
  const channel = data as unknown as ChannelRow | null;
  const reading = channel?.kind === "dm" && a.perms.admin;
  if (!channel || (!sees(channel, a, ctx.userId) && !reading))
    throw new Error("That channel is gone, or you can't open it.");
  return { channel, a };
}

const otherName = (c: ChannelRow, userId: string) =>
  c.dm_names[c.dm_users[0] === userId ? 1 : 0] ?? "Member";

async function limitsOf(db: Db, ws: string, userId?: string): Promise<ChannelLimit[]> {
  let q = db.from("channel_limits").select("*").eq("workspace_id", ws);
  if (userId) q = q.eq("user_id", userId);
  // Missing before the database update: then nobody is limited.
  const { data } = await q.limit(1000);
  const now = Date.now();
  return (
    (data ?? []) as unknown as {
      user_id: string;
      name: string;
      voice_muted: boolean;
      voice_deafened: boolean;
      timeout_until: string | null;
      reason: string | null;
      by_name: string | null;
    }[]
  )
    .map((r) => {
      const until =
        r.timeout_until && Date.parse(r.timeout_until) > now
          ? new Date(r.timeout_until).toISOString()
          : null;
      return {
        userId: r.user_id,
        name: r.name,
        voiceMuted: r.voice_muted,
        voiceDeafened: r.voice_deafened,
        until,
        reason: until ? r.reason : null,
        by: r.by_name,
      };
    })
    .filter((l) => l.voiceMuted || l.voiceDeafened || l.until);
}

const NEW_COLUMN = ["PGRST204", "42703"];
const leftText = (until: string) => {
  const min = Math.max(1, Math.ceil((Date.parse(until) - Date.now()) / 60000));
  if (min < 60) return `${min} ${min === 1 ? "minute" : "minutes"}`;
  const h = Math.ceil(min / 60);
  if (h < 48) return `${h} ${h === 1 ? "hour" : "hours"}`;
  return `${Math.ceil(h / 24)} days`;
};
async function notTimedOut(db: Db, ws: string, userId: string) {
  const until = (await limitsOf(db, ws, userId))[0]?.until;
  if (until) throw new Error(`A host timed you out. You can join in again in ${leftText(until)}.`);
}

async function voiceNow(db: Db, ws: string) {
  const { data } = await db
    .from("voice_presence")
    .select("*")
    .eq("workspace_id", ws)
    .gte("seen_at", new Date(Date.now() - HERE_MS).toISOString())
    .order("joined_at");
  return (data ?? []) as unknown as {
    user_id: string;
    channel_id: string;
    name: string;
    avatar_url: string | null;
    muted: boolean;
    deafened?: boolean;
    move_to?: string | null;
  }[];
}

/** Everything the menu needs: channels, who is in voice, what's new. Asked for every few seconds. */
export const chatOverview = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const a = await access(context, data.id);
    const db = context.supabase;
    const [channels, reads, voice, recent, limits] = await Promise.all([
      db.from("channels").select("*").eq("workspace_id", data.id).order("created_at").limit(1000),
      db.from("channel_reads").select("*").eq("user_id", context.userId).limit(1000),
      voiceNow(db, data.id),
      db
        .from("channel_messages")
        .select("id, channel_id, author_id, author_name, content, mentions, created_at")
        .eq("workspace_id", data.id)
        .gte("created_at", new Date(Date.now() - 7 * 86400000).toISOString())
        .order("created_at", { ascending: false })
        .limit(400),
      limitsOf(db, data.id),
    ]);
    const limited = new Map(limits.map((l) => [l.userId, l]));
    const mine = limited.get(context.userId) ?? null;
    if (channels.error) fail(channels.error, "Channels could not be loaded.");
    const read = new Map(
      (
        (reads.data ?? []) as unknown as {
          channel_id: string;
          read_at: string;
          notify: NotifyLevel;
        }[]
      ).map((r) => [r.channel_id, r]),
    );
    const messages = (recent.data ?? []) as unknown as (ChatMessage & { channel_id: string })[];
    const yesterday = new Date(Date.now() - 86400000).toISOString();
    const list = (channels.data as unknown as ChannelRow[])
      .filter((c) => sees(c, a, context.userId))
      .map((c): ChatChannel => {
        const r = read.get(c.id);
        const since = Date.parse(r?.read_at ?? yesterday);
        const fresh = messages.filter(
          (m) =>
            m.channel_id === c.id &&
            m.author_id !== context.userId &&
            Date.parse(m.created_at) > since,
        );
        const last = fresh[0];
        const forMe = (m: ChatMessage) =>
          c.kind === "dm" || (m.mentions ?? []).includes(context.userId);
        return {
          id: c.id,
          kind: c.kind,
          name: c.kind === "dm" ? otherName(c, context.userId) : c.name,
          topic: c.topic,
          minRole: c.min_role,
          readOnly: c.read_only,
          userLimit: c.user_limit,
          slowSeconds: c.slow_seconds ?? 0,
          canWrite: writes(c, a, context.userId) && !(mine?.until && c.kind !== "dm"),
          unread: fresh.length,
          mentioned: fresh.some(forMe),
          notify: r?.notify ?? "all",
          latest: last
            ? {
                id: last.id,
                author: last.author_name,
                text: last.content.slice(0, 140),
                at: last.created_at,
                mentionsMe: forMe(last),
              }
            : null,
          voice: voice
            .filter((v) => v.channel_id === c.id)
            .map((v) => {
              const l = limited.get(v.user_id);
              return {
                id: v.user_id,
                name: v.name,
                avatar: v.avatar_url,
                muted: v.muted,
                deafened: !!v.deafened,
                hostMuted: !!l?.voiceMuted,
                hostDeafened: !!l?.voiceDeafened,
              };
            }),
        };
      });
    const lastAt = new Map(
      (channels.data as unknown as ChannelRow[]).map((c) => [c.id, c.last_at ?? c.created_at]),
    );
    return {
      me: context.userId,
      canManage: a.perms.channels,
      canMessage: a.perms.message,
      canReadAll: a.perms.admin,
      voiceReady: voiceReady(),
      /** My own limits, and for hosts everyone's. */
      myLimit: mine,
      limits: a.perms.channels ? limits : [],
      /** A host moved me: my browser switches to that channel. */
      moveTo: voice.find((v) => v.user_id === context.userId)?.move_to ?? null,
      channels: list.filter((c) => c.kind !== "dm"),
      dms: list
        .filter((c) => c.kind === "dm")
        .sort((x, y) => String(lastAt.get(y.id)).localeCompare(String(lastAt.get(x.id)))),
    };
  });

export const channelMessages = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({ id, channelId: id, before: z.string().datetime({ offset: true }).optional() }),
  )
  .handler(async ({ context, data }) => {
    const { channel } = await open(context, data.id, data.channelId);
    let q = context.supabase.from("channel_messages").select("*").eq("channel_id", data.channelId);
    if (data.before) q = q.lt("created_at", data.before);
    const { data: rows, error } = await q.order("created_at", { ascending: false }).limit(50);
    if (error) fail(error, "Messages could not be loaded.");
    const list = (rows as unknown as ChatMessage[]).reverse();
    return {
      messages: list,
      more: list.length === 50,
      names: channel.kind === "dm" ? channel.dm_names : [],
    };
  });

export const markChannelRead = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({ id, channelId: id, notify: z.enum(["all", "mentions", "none"]).optional() }),
  )
  .handler(async ({ context, data }) => {
    const { channel, a } = await open(context, data.id, data.channelId);
    // An admin looking at somebody else's messages leaves no trace of having "read" them.
    if (!sees(channel, a, context.userId)) return { ok: true };
    const { error } = await context.supabase.from("channel_reads").upsert(
      {
        channel_id: data.channelId,
        user_id: context.userId,
        read_at: new Date().toISOString(),
        ...(data.notify ? { notify: data.notify } : {}),
      },
      { onConflict: "channel_id,user_id" },
    );
    if (error) fail(error, "That could not be saved.");
    return { ok: true };
  });

export const sendMessage = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      channelId: id,
      content: z.string().trim().min(1).max(2000),
      replyTo: id.optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const { channel, a } = await open(context, data.id, data.channelId);
    if (!writes(channel, a, context.userId)) throw new Error("You can only read in this channel.");
    limit("chat", 20, 0.25, context.userId);
    const db = context.supabase;
    // A timeout is for channels. They can still answer private messages, to ask why.
    if (channel.kind !== "dm") await notTimedOut(db, data.id, context.userId);
    const slow = channel.slow_seconds ?? 0;
    if (slow > 0 && !a.perms.channels) {
      const { data: before } = await db
        .from("channel_messages")
        .select("created_at")
        .eq("channel_id", data.channelId)
        .eq("author_id", context.userId)
        .order("created_at", { ascending: false })
        .limit(1);
      const last = (before as unknown as { created_at: string }[] | null)?.[0]?.created_at;
      const wait = last ? Math.ceil((Date.parse(last) + slow * 1000 - Date.now()) / 1000) : 0;
      if (wait > 0) throw new Error(`Slow mode is on. You can write again in ${wait} seconds.`);
    }
    const by = nameOf(context);
    const mentions = data.content.includes("@")
      ? (await loadPeople(data.id))
          .filter(
            (p) =>
              p.userId &&
              p.userId !== context.userId &&
              data.content.toLowerCase().includes(`@${p.name.toLowerCase()}`) &&
              (channel.kind !== "dm" || inDm(channel, p.userId)),
          )
          .map((p) => p.userId!)
          .slice(0, 20)
      : [];
    let reply: { reply_to: string; reply_name: string; reply_text: string } | null = null;
    if (data.replyTo) {
      const { data: r } = await db
        .from("channel_messages")
        .select("author_name, content")
        .eq("id", data.replyTo)
        .eq("channel_id", data.channelId)
        .maybeSingle();
      const row = r as unknown as { author_name: string; content: string } | null;
      if (row)
        reply = {
          reply_to: data.replyTo,
          reply_name: row.author_name,
          reply_text: row.content.slice(0, 120),
        };
    }
    const now = new Date().toISOString();
    const { data: saved, error } = await db
      .from("channel_messages")
      .insert({
        channel_id: data.channelId,
        workspace_id: data.id,
        author_id: context.userId,
        author_name: by,
        content: data.content,
        mentions,
        reply_name: null,
        reply_text: null,
        edited_at: null,
        ...(reply ?? {}),
      })
      .select("*")
      .single();
    if (error) fail(error, "The message could not be sent.");
    await Promise.all([
      db.from("channels").update({ last_at: now }).eq("id", data.channelId),
      db
        .from("channel_reads")
        .upsert(
          { channel_id: data.channelId, user_id: context.userId, read_at: now },
          { onConflict: "channel_id,user_id" },
        ),
    ]);
    // The inbox gets one line per conversation until it's read, not one per message.
    const url = `/w/${data.id}/chat?c=${data.channelId}`;
    const people =
      channel.kind === "dm" ? channel.dm_users.filter((u) => u !== context.userId) : mentions;
    await Promise.all(
      people.map(async (userId) => {
        if (channel.kind !== "dm") {
          // Don't tell people about a channel they can't open.
          const theirs = await memberPerms(db, data.id, userId);
          if (!theirs.role) return;
          const role = theirs.perms.admin ? "admin" : theirs.role;
          if (RANK[role] < RANK[channel.min_role]) return;
        }
        const { data: waiting } = await db
          .from("notifications")
          .select("id")
          .eq("user_id", userId)
          .eq("link", url)
          .is("read_at", null)
          .limit(1);
        if ((waiting as unknown[] | null)?.length) return;
        await tell(
          userId,
          data.id,
          channel.kind === "dm" ? `${by} wrote to you` : `${by} mentioned you in #${channel.name}`,
          data.content.slice(0, 140),
          url,
        );
      }),
    );
    return saved as unknown as ChatMessage;
  });

/** Writes down what a host did. Never stops the thing itself. */
async function note(
  ctx: Ctx,
  ws: string,
  v: { userId: string | null; name: string; action: string; detail?: string | null },
) {
  await ctx.supabase.from("channel_actions").insert({
    workspace_id: ws,
    user_id: v.userId,
    name: v.name,
    action: v.action,
    detail: v.detail?.slice(0, 500) ?? null,
    by_id: ctx.userId,
    by_name: nameOf(ctx),
  });
}

async function loadMessage(ctx: Ctx, ws: string, messageId: string) {
  const { data } = await ctx.supabase
    .from("channel_messages")
    .select("*")
    .eq("id", messageId)
    .eq("workspace_id", ws)
    .maybeSingle();
  const m = data as unknown as (ChatMessage & { channel_id: string }) | null;
  if (!m) throw new Error("That message is gone.");
  return { m, ...(await open(ctx, ws, m.channel_id)) };
}

export const editMessage = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, messageId: id, content: z.string().trim().min(1).max(2000) }))
  .handler(async ({ context, data }) => {
    const { m, channel, a } = await loadMessage(context, data.id, data.messageId);
    if (m.author_id !== context.userId || !writes(channel, a, context.userId))
      throw new Error("You can only change your own messages.");
    if (channel.kind !== "dm") await notTimedOut(context.supabase, data.id, context.userId);
    const { error } = await context.supabase
      .from("channel_messages")
      .update({ content: data.content, edited_at: new Date().toISOString() })
      .eq("id", m.id);
    if (error) fail(error, "The message could not be changed.");
    return { ok: true };
  });

export const deleteMessage = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, messageId: id }))
  .handler(async ({ context, data }) => {
    const { m, channel, a } = await loadMessage(context, data.id, data.messageId);
    // In private messages nobody can delete what the other person wrote.
    if (m.author_id !== context.userId && (channel.kind === "dm" || !a.perms.channels))
      throw new Error("You can only delete your own messages.");
    const { error } = await context.supabase.from("channel_messages").delete().eq("id", m.id);
    if (error) fail(error, "The message could not be deleted.");
    if (m.author_id !== context.userId)
      await note(context, data.id, {
        userId: m.author_id,
        name: m.author_name,
        action: "deleted a message",
        detail: `#${channel.name}: ${m.content}`,
      });
    return { ok: true };
  });

// ------------------------------------------------------------------ making channels
export const saveChannel = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      channelId: id.optional(),
      kind: z.enum(["text", "voice"]),
      name: z.string().trim().min(1).max(40),
      topic: z.string().trim().max(200),
      minRole: z.enum(["staff", "manager", "admin"]),
      readOnly: z.boolean(),
      userLimit: z.number().int().min(0).max(99),
      slowSeconds: z.number().int().min(0).max(3600).default(0),
    }),
  )
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "channels");
    const a = await access(context, data.id);
    if (RANK[a.role] < RANK[data.minRole])
      throw new Error("You can't make a channel you couldn't open yourself.");
    const db = context.supabase;
    // Text channels read like Discord's: lowercase with dashes.
    const name =
      data.kind === "text"
        ? data.name
            .toLowerCase()
            .replace(/\s+/g, "-")
            .replace(/[^\p{L}\p{N}_-]/gu, "")
        : data.name;
    if (!name) throw new Error("Use letters or numbers in the name.");
    const values = {
      name,
      topic: data.topic || null,
      min_role: data.minRole,
      read_only: data.kind === "text" && data.readOnly,
      user_limit: data.kind === "voice" ? data.userLimit : 0,
    };
    if (data.channelId) {
      const { channel } = await open(context, data.id, data.channelId);
      if (channel.kind === "dm") throw new Error("That channel is gone, or you can't open it.");
      const slow = data.kind === "text" ? data.slowSeconds : 0;
      const { error } = await db
        .from("channels")
        .update(slow === (channel.slow_seconds ?? 0) ? values : { ...values, slow_seconds: slow })
        .eq("id", channel.id);
      if (error) fail(error, "The channel could not be saved.");
      return { id: channel.id };
    }
    const { data: all } = await db
      .from("channels")
      .select("id, kind")
      .eq("workspace_id", data.id)
      .neq("kind", "dm")
      .limit(100);
    if ((all ?? []).length >= 50) throw new Error("50 channels at most. Delete one first.");
    const { data: row, error } = await db
      .from("channels")
      .insert({
        ...values,
        ...(data.kind === "text" && data.slowSeconds ? { slow_seconds: data.slowSeconds } : {}),
        workspace_id: data.id,
        kind: data.kind,
        dm_users: [],
        dm_names: [],
        last_at: null,
        created_by: context.userId,
      })
      .select("id")
      .single();
    if (error) fail(error, "The channel could not be made.");
    return { id: (row as unknown as { id: string }).id };
  });

export const deleteChannel = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, channelId: id }))
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "channels");
    const { channel, a } = await open(context, data.id, data.channelId);
    if (channel.kind === "dm" || !sees(channel, a, context.userId))
      throw new Error("Private messages can't be deleted.");
    const { error } = await context.supabase.from("channels").delete().eq("id", channel.id);
    if (error) fail(error, "The channel could not be deleted.");
    return { ok: true };
  });

// ------------------------------------------------------------------ private messages
export const openDm = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, userId: id }))
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "message");
    if (data.userId === context.userId) throw new Error("That's you.");
    limit("dm", 30, 10, context.userId);
    const person = (await loadPeople(data.id)).find((p) => p.userId === data.userId);
    if (!person) throw new Error("They haven't joined this workspace on the website yet.");
    const key = [context.userId, data.userId].sort().join(":");
    const db = context.supabase;
    const find = async () => {
      const { data: c } = await db
        .from("channels")
        .select("id")
        .eq("workspace_id", data.id)
        .eq("dm_key", key)
        .maybeSingle();
      return (c as unknown as { id: string } | null)?.id ?? null;
    };
    const there = await find();
    if (there) return { id: there };
    const { data: row, error } = await db
      .from("channels")
      .insert({
        workspace_id: data.id,
        kind: "dm",
        name: "Private message",
        topic: null,
        min_role: "staff",
        read_only: false,
        user_limit: 0,
        dm_key: key,
        dm_users: [context.userId, data.userId],
        dm_names: [nameOf(context), person.name],
        last_at: null,
        created_by: context.userId,
      })
      .select("id")
      .single();
    if (error) {
      // Both people opened it at the same moment: use the other one.
      const raced = error.code === "23505" ? await find() : null;
      if (raced) return { id: raced };
      fail(error, "The conversation could not be started.");
    }
    return { id: (row as unknown as { id: string }).id };
  });

/** Every private conversation in the workspace, for admins. */
export const allDms = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "admin");
    const { data: rows, error } = await context.supabase
      .from("channels")
      .select("*")
      .eq("workspace_id", data.id)
      .eq("kind", "dm")
      .order("last_at", { ascending: false })
      .limit(300);
    if (error) fail(error, "Messages could not be loaded.");
    return (rows as unknown as ChannelRow[])
      .filter((c) => c.last_at)
      .map((c) => ({ id: c.id, names: c.dm_names, lastAt: c.last_at! }));
  });

// ------------------------------------------------------------------ voice
export const joinVoice = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, channelId: id }))
  .handler(async ({ context, data }) => {
    const { channel, a } = await open(context, data.id, data.channelId);
    if (channel.kind !== "voice" || !sees(channel, a, context.userId))
      throw new Error("That isn't a voice channel.");
    if (!voiceReady())
      throw new Error("Voice isn't switched on yet. The Mantra team has to connect it first.");
    limit("voice", 20, 5, context.userId);
    const mine = (await limitsOf(context.supabase, data.id, context.userId))[0];
    if (mine?.until)
      throw new Error(`A host timed you out. You can join in again in ${leftText(mine.until)}.`);
    const here = (await voiceNow(context.supabase, data.id)).filter(
      (v) => v.channel_id === channel.id && v.user_id !== context.userId,
    );
    if (channel.user_limit > 0 && here.length >= channel.user_limit)
      throw new Error(`${channel.name} is full.`);
    const name = nameOf(context);
    const now = new Date().toISOString();
    const row = {
      user_id: context.userId,
      channel_id: channel.id,
      workspace_id: data.id,
      name,
      avatar_url: String(context.user.user_metadata?.["avatar_url"] ?? "") || null,
      muted: !!mine?.voiceMuted,
      joined_at: now,
      seen_at: now,
    };
    const save = (extra: object) =>
      context.supabase
        .from("voice_presence")
        .upsert({ ...row, ...extra }, { onConflict: "user_id" });
    let { error } = await save({ deafened: false, move_to: null });
    if (error && NEW_COLUMN.includes(error.code)) ({ error } = await save({}));
    if (error) fail(error, "You could not join.");
    return voicePass(voiceRoom(channel.id), context.userId, name, {
      talk: !mine?.voiceMuted,
      hear: !mine?.voiceDeafened,
    });
  });

/** Sent every few seconds while someone is in voice. Fails once they lose access, and they leave. */
export const voiceBeat = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({ id, channelId: id, muted: z.boolean(), deafened: z.boolean().default(false) }),
  )
  .handler(async ({ context, data }) => {
    const { channel, a } = await open(context, data.id, data.channelId);
    if (channel.kind !== "voice" || !sees(channel, a, context.userId))
      throw new Error("You can't be in this channel any more.");
    const save = (extra: object) =>
      context.supabase
        .from("voice_presence")
        .update({ seen_at: new Date().toISOString(), muted: data.muted, ...extra })
        .eq("user_id", context.userId)
        .eq("channel_id", data.channelId);
    let { error } = await save({ deafened: data.deafened });
    if (error && NEW_COLUMN.includes(error.code)) ({ error } = await save({}));
    if (error) fail(error);
    return { ok: true };
  });

export const leaveVoice = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, channelId: id }))
  .handler(async ({ context, data }) => {
    await context.supabase
      .from("voice_presence")
      .delete()
      .eq("user_id", context.userId)
      .eq("channel_id", data.channelId);
    return { ok: true };
  });

// ------------------------------------------------------------------ moderation
/** Hosts can act on people below them, never on themselves, their equals or the owner. */
async function moderating(ctx: Ctx, ws: string, userId: string) {
  await requirePerm(ctx.supabase, ws, ctx.userId, "channels");
  if (userId === ctx.userId) throw new Error("You can't do this to yourself.");
  limit("channel-mod", 40, 5, ctx.userId);
  const [a, them, person] = await Promise.all([
    access(ctx, ws),
    memberPerms(ctx.supabase, ws, userId),
    loadPeople(ws).then((all) => all.find((p) => p.userId === userId)),
  ]);
  if (!them.role || !person) throw new Error("They aren't in this workspace any more.");
  const theirs: Access = {
    role: them.perms.admin && RANK[them.role] < 3 ? "admin" : them.role,
    perms: them.perms,
  };
  if (RANK[theirs.role] >= RANK[a.role])
    throw new Error("You can only do this to people below your own role.");
  return { a, theirs, name: person.name };
}

async function whereInVoice(db: Db, ws: string, userId: string) {
  return (await voiceNow(db, ws)).find((v) => v.user_id === userId)?.channel_id ?? null;
}

async function endVoice(db: Db, ws: string, userId: string) {
  const at = await whereInVoice(db, ws, userId);
  if (!at) return false;
  await takeOutOfVoice(at, userId);
  await db.from("voice_presence").delete().eq("user_id", userId).eq("workspace_id", ws);
  return true;
}

async function saveLimit(
  ctx: Ctx,
  ws: string,
  userId: string,
  name: string,
  change: Record<string, unknown>,
) {
  const { error } = await ctx.supabase.from("channel_limits").upsert(
    {
      workspace_id: ws,
      user_id: userId,
      name,
      by_name: nameOf(ctx),
      updated_at: new Date().toISOString(),
      ...change,
    },
    { onConflict: "workspace_id,user_id" },
  );
  if (error) fail(error, "That could not be saved.");
}

/** Mute or deafen someone in every voice channel, until a host undoes it. */
export const limitVoice = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, userId: id, what: z.enum(["mute", "deafen"]), on: z.boolean() }))
  .handler(async ({ context, data }) => {
    const { name } = await moderating(context, data.id, data.userId);
    const db = context.supabase;
    await saveLimit(context, data.id, data.userId, name, {
      [data.what === "mute" ? "voice_muted" : "voice_deafened"]: data.on,
    });
    await note(context, data.id, {
      userId: data.userId,
      name,
      action: `${data.on ? "" : "un"}${data.what === "mute" ? "muted" : "deafened"}`,
      detail: "In voice",
    });
    const at = await whereInVoice(db, data.id, data.userId);
    if (at) {
      const now = (await limitsOf(db, data.id, data.userId))[0];
      await setVoiceRights(at, data.userId, {
        talk: !now?.voiceMuted,
        hear: !now?.voiceDeafened,
      });
    }
    return { ok: true };
  });

export const removeFromVoice = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, userId: id }))
  .handler(async ({ context, data }) => {
    const { name } = await moderating(context, data.id, data.userId);
    if (!(await endVoice(context.supabase, data.id, data.userId)))
      throw new Error(`${name} isn't in voice any more.`);
    await note(context, data.id, { userId: data.userId, name, action: "taken out of voice" });
    return { ok: true };
  });

export const moveInVoice = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, userId: id, channelId: id }))
  .handler(async ({ context, data }) => {
    const { name, theirs } = await moderating(context, data.id, data.userId);
    const { channel, a } = await open(context, data.id, data.channelId);
    if (channel.kind !== "voice" || !sees(channel, a, context.userId))
      throw new Error("That isn't a voice channel.");
    if (!sees(channel, theirs, data.userId))
      throw new Error(`${name} isn't allowed in ${channel.name}.`);
    const here = (await voiceNow(context.supabase, data.id)).filter(
      (v) => v.channel_id === channel.id,
    );
    if (channel.user_limit > 0 && here.length >= channel.user_limit)
      throw new Error(`${channel.name} is full.`);
    const { data: moved, error } = await context.supabase
      .from("voice_presence")
      .update({ move_to: channel.id })
      .eq("user_id", data.userId)
      .eq("workspace_id", data.id)
      .select("user_id");
    if (error) fail(error, "They could not be moved.");
    if (!(moved as unknown[] | null)?.length) throw new Error(`${name} isn't in voice any more.`);
    await note(context, data.id, {
      userId: data.userId,
      name,
      action: "moved",
      detail: `To ${channel.name}`,
    });
    return { ok: true };
  });

/** No writing in channels and no voice for a while. 0 minutes ends it. */
export const timeoutPerson = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      userId: id,
      minutes: z.number().int().min(0).max(40320),
      reason: z.string().trim().max(300),
    }),
  )
  .handler(async ({ context, data }) => {
    const { name } = await moderating(context, data.id, data.userId);
    if (data.minutes > 0 && !data.reason) throw new Error("Write why, so they know.");
    const until = data.minutes ? new Date(Date.now() + data.minutes * 60000).toISOString() : null;
    await saveLimit(context, data.id, data.userId, name, {
      timeout_until: until,
      reason: until ? data.reason : null,
    });
    await note(context, data.id, {
      userId: data.userId,
      name,
      action: until ? `timed out for ${leftText(until)}` : "timeout ended",
      detail: data.reason || null,
    });
    await tell(
      data.userId,
      data.id,
      until ? `You were timed out for ${leftText(until)}` : "Your timeout is over",
      until ? data.reason : "You can write in channels and join voice again.",
      `/w/${data.id}/chat`,
    );
    if (until) await endVoice(context.supabase, data.id, data.userId);
    return { ok: true };
  });

export interface ChannelAction {
  id: string;
  name: string;
  action: string;
  detail: string | null;
  by_name: string;
  created_at: string;
}
export const channelLog = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "channels");
    const { data: rows, error } = await context.supabase
      .from("channel_actions")
      .select("id, name, action, detail, by_name, created_at")
      .eq("workspace_id", data.id)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) fail(error, "The log could not be loaded.");
    return rows as unknown as ChannelAction[];
  });
