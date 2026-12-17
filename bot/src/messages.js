import { db, workspaceForGuild } from './db.js';

// Discord message activity for the points quota.
// 1 counted message = 3 points. A person's message only counts if their last
// counted one in that server was at least a minute ago, so spamming earns nothing.

export const POINTS_PER_MESSAGE = 3;
export const POINTS_PER_MINUTE = 3;
const COOLDOWN_MS = 60_000;
const FLUSH_MS = 60_000;

/** `${guildId}:${userId}` -> time of the last counted message */
const lastCounted = new Map();
/** `${workspaceId}:${userId}` -> { workspace_id, discord_id, messages } */
const pending = new Map();

/** Call for every MessageCreate the bot handles. */
export async function countMessage(message) {
  if (!message.inGuild() || message.author.bot || message.webhookId || message.system) return;
  const key = `${message.guildId}:${message.author.id}`;
  const now = Date.now();
  if (now - (lastCounted.get(key) ?? 0) < COOLDOWN_MS) return;

  let ws;
  try {
    ws = await workspaceForGuild(message.guildId);
  } catch {
    return;
  }
  if (!ws || (ws.quota_mode ?? 'game') === 'game') return;

  lastCounted.set(key, now);
  const p = pending.get(`${ws.id}:${message.author.id}`) ?? { workspace_id: ws.id, discord_id: message.author.id, messages: 0 };
  p.messages += 1;
  pending.set(`${ws.id}:${message.author.id}`, p);
}

async function flush() {
  if (!pending.size) return;
  const rows = [...pending.values()];
  pending.clear();
  // Attach the linked Roblox account so the dashboard can match messages to staff.
  const ids = [...new Set(rows.map((r) => r.discord_id))];
  const { data: accounts } = await db.from('verified_accounts').select('discord_id, roblox_user_id, roblox_username').in('discord_id', ids);
  const byId = new Map((accounts ?? []).map((a) => [a.discord_id, a]));
  const payload = rows.map((r) => ({
    ...r,
    roblox_user_id: byId.get(r.discord_id)?.roblox_user_id ?? null,
    roblox_username: byId.get(r.discord_id)?.roblox_username ?? null,
  }));
  const { error } = await db.rpc('mantra_add_messages', { rows: payload });
  if (error) {
    // Put them back so the next flush tries again.
    for (const r of rows) {
      const k = `${r.workspace_id}:${r.discord_id}`;
      const p = pending.get(k) ?? { ...r, messages: 0 };
      p.messages += r.messages;
      pending.set(k, p);
    }
  }
}

let timer = null;
export function startMessageFlush() {
  if (timer) return;
  timer = setInterval(() => {
    flush().catch(() => {});
    // Forget cooldowns that have expired so the map stays small.
    const cutoff = Date.now() - COOLDOWN_MS;
    for (const [k, t] of lastCounted) if (t < cutoff) lastCounted.delete(k);
  }, FLUSH_MS);
}

/** Points for one person over the last `days` days, following the workspace's quota mode. */
export async function pointsFor(ws, robloxUserId, discordId, days = 7) {
  const mode = ws.quota_mode ?? 'game';
  const since = new Date(Date.now() - days * 86400000);
  let minutes = 0;
  let sessions = 0;
  let messages = 0;
  if (mode !== 'discord') {
    const { data } = await db.from('activity_logs').select('minutes').eq('workspace_id', ws.id).eq('roblox_user_id', robloxUserId).gte('started_at', since.toISOString());
    minutes = (data ?? []).reduce((n, r) => n + r.minutes, 0);
    sessions = (data ?? []).length;
  }
  if (mode !== 'game') {
    const { data } = await db.from('message_activity').select('messages').eq('workspace_id', ws.id).eq('discord_id', discordId).gte('day', since.toISOString().slice(0, 10));
    messages = (data ?? []).reduce((n, r) => n + r.messages, 0);
  }
  return { mode, minutes, sessions, messages, points: minutes * POINTS_PER_MINUTE + messages * POINTS_PER_MESSAGE };
}
