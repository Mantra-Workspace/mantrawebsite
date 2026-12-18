import { PermissionFlagsBits } from 'discord.js';
import { db, verifiedAccount } from './db.js';
import { groupRank } from './roblox.js';
import { card, Color, msg } from './ui.js';

// Command rules from the dashboard (Bot → Commands): switch a command off, or limit it to a
// Roblox rank and up or to some Discord roles. Every use can be logged to a channel and to the
// workspace's command log on the website.

/** Commands that always work, so a server can never lock itself out. */
const ALWAYS = new Set(['setup', 'verify']);

const rankCache = new Map(); // `${discordId}:${groupId}` -> { rank, name, at }

/** The member's Roblox rank in the workspace's group, or null if they haven't verified. */
export async function rankOf(discordId, ws) {
  if (!ws.roblox_group_id) return null;
  const key = `${discordId}:${ws.roblox_group_id}`;
  const hit = rankCache.get(key);
  if (hit && Date.now() - hit.at < 120_000) return hit;
  const account = await verifiedAccount(discordId);
  if (!account) return null;
  const r = await groupRank(account.roblox_user_id, ws.roblox_group_id).catch(() => null);
  if (!r) return null;
  const value = { ...r, at: Date.now() };
  rankCache.set(key, value);
  return value;
}

/**
 * May this person run this command here? Server admins always can, so nobody gets locked out.
 * Returns { ok, reason, rank }.
 */
export async function checkCommand(i, ws, name = i.commandName) {
  const rule = ws?.command_rules?.[name] ?? {};
  if (!ws || ALWAYS.has(name)) return { ok: true, rank: null, rule };
  const admin = i.memberPermissions?.has(PermissionFlagsBits.Administrator);
  if (rule.enabled === false && !admin) {
    return { ok: false, reason: `\`/${name}\` is turned off in this server.`, rank: null, rule };
  }
  const needsRank = (rule.min_rank ?? 0) > 0;
  const rank = needsRank ? await rankOf(i.user.id, ws) : null;
  if (admin) return { ok: true, rank, rule };
  if (rule.roles?.length) {
    const has = rule.roles.some((r) => i.member?.roles?.cache?.has?.(r) || i.member?.roles?.includes?.(r));
    if (!has) {
      return {
        ok: false,
        reason: `\`/${name}\` is only for ${rule.roles.map((r) => `<@&${r}>`).join(', ')}.`,
        rank,
        rule,
      };
    }
  }
  if (needsRank) {
    if (!rank) {
      return { ok: false, reason: `Run \`/verify\` first. \`/${name}\` checks your Roblox rank.`, rank: null, rule };
    }
    if (rank.rank < rule.min_rank) {
      return {
        ok: false,
        reason: `\`/${name}\` needs rank ${rule.min_rank} or higher in the group. You're ${rank.name} (${rank.rank}).`,
        rank,
        rule,
      };
    }
  }
  return { ok: true, rank, rule };
}

/** "member: @someone, reason: late" from the command's options. */
function describeOptions(i) {
  const parts = [];
  const walk = (opts) => {
    for (const o of opts ?? []) {
      if (o.options) {
        parts.push(o.name);
        walk(o.options);
      } else if (o.user) parts.push(`${o.name}: @${o.user.username}`);
      else if (o.role) parts.push(`${o.name}: @${o.role.name}`);
      else if (o.channel) parts.push(`${o.name}: #${o.channel.name}`);
      else if (o.value !== undefined) parts.push(`${o.name}: ${String(o.value).slice(0, 120)}`);
    }
  };
  walk(i.options?.data);
  return parts.join(', ');
}

/** Writes one use of a command to the log channel and the website's command log. */
export async function logCommand(i, ws, { ok, reason, rank, rule }, name = i.commandName) {
  if (!ws?.id || ws.command_log_enabled === false || rule?.log === false) return;
  const options = describeOptions(i);
  await db
    .from('command_logs')
    .insert({
      workspace_id: ws.id,
      guild_id: i.guildId,
      command: name,
      options: options || null,
      user_discord_id: i.user.id,
      user_name: i.member?.displayName ?? i.user.username,
      roblox_rank: rank?.rank ?? null,
      channel_id: i.channelId,
      allowed: ok,
      note: ok ? null : String(reason ?? '').replace(/[`*]/g, '').slice(0, 300),
    })
    .then(() => {}, () => {});
  const channelId = ws.command_log_channel_id ?? ws.log_channel_id;
  const channel = channelId ? i.guild?.channels.cache.get(channelId) : null;
  if (!channel?.isTextBased()) return;
  const details = [
    ['By', `<@${i.user.id}>${rank ? `, ${rank.name} (rank ${rank.rank})` : ''}`],
    ['Where', `<#${i.channelId}>`],
    ...(options ? [['With', options]] : []),
    ...(!ok ? [['Blocked', String(reason ?? '').replace(/`/g, '')]] : []),
  ];
  await channel
    .send(
      msg(
        card({
          eyebrow: 'Command log',
          body: `**/${name}** ${ok ? 'used' : 'blocked'}\n-# <t:${Math.floor(Date.now() / 1000)}:f>`,
          details,
          color: ok ? Color.dark : Color.warn,
        }),
      ),
    )
    .catch(() => {});
}
