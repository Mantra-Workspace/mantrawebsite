import { ChannelType } from 'discord.js';
import { card, Color, msg } from './ui.js';
import { db, forgetGuild, roleBinds, verifiedAccount } from './db.js';
import { groupRank, userById } from './roblox.js';
import { isPowerful, wantsRole, workspaceRoles } from './workspaceroles.js';

/** Stores the guild's roles and channels so the dashboard can show dropdowns. */
export async function refreshGuildCache(guild, workspaceId) {
  // Department servers only keep their name and picture; the dropdown cache is the main server's.
  const { data: link } = await db.from('workspace_servers').select('kind').eq('guild_id', guild.id).maybeSingle();
  await db
    .from('workspace_servers')
    .update({ name: guild.name, icon_url: guild.iconURL({ size: 128 }), member_count: guild.memberCount })
    .eq('guild_id', guild.id);
  if (link?.kind === 'department') {
    forgetGuild(guild.id);
    return;
  }
  const roles = guild.roles.cache
    .filter((r) => r.id !== guild.id && !r.managed)
    .sort((a, b) => b.position - a.position)
    .map((r) => ({ id: r.id, name: r.name, color: r.color, position: r.position }));
  const channels = guild.channels.cache
    .filter((c) => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement)
    .sort((a, b) => a.rawPosition - b.rawPosition)
    .map((c) => ({ id: c.id, name: c.name, type: c.type }));
  await db
    .from('workspaces')
    .update({
      discord_guild_name: guild.name,
      discord_guild_icon: guild.iconURL({ size: 128 }),
      discord_roles: roles,
      discord_channels: channels,
    })
    .eq('id', workspaceId);
  forgetGuild(guild.id);
}

/** Posts to the workspace's log channel. `details` are optional label/value pairs. */
export async function logTo(guild, ws, text, details = [], color = Color.dark) {
  if (!ws?.log_channel_id) return;
  const channel = guild.channels.cache.get(ws.log_channel_id);
  if (!channel?.isTextBased()) return;
  const when = `<t:${Math.floor(Date.now() / 1000)}:f>`;
  await channel.send(msg(card({ eyebrow: 'Mantra log', body: `${text}\n-# ${when}`, details, color }))).catch(() => {});
}

function nickname(template, { roblox, rank, member }) {
  return template
    .replaceAll('{roblox-name}', roblox.name)
    .replaceAll('{display-name}', roblox.displayName ?? roblox.name)
    .replaceAll('{rank}', rank.name)
    .replaceAll('{discord-name}', member.user.globalName ?? member.user.username)
    .slice(0, 32);
}

/**
 * Applies verification roles, rank binds and the nickname template to one member.
 * Only roles that appear in a bind are ever removed, so hand-given roles are safe.
 */
export async function syncMember(member, ws) {
  const me = member.guild.members.me;
  const canManage = (roleId) => {
    const role = member.guild.roles.cache.get(roleId);
    return role && me && role.position < me.roles.highest.position && !role.managed;
  };
  const add = new Set();
  const remove = new Set();
  const account = await verifiedAccount(member.id);

  if (!account) {
    if (ws.unverified_role_id) add.add(ws.unverified_role_id);
    await apply(member, add, remove, canManage);
    return { verified: false, added: [...add].filter(canManage), removed: [] };
  }

  if (ws.unverified_role_id) remove.add(ws.unverified_role_id);
  if (ws.verified_role_id) add.add(ws.verified_role_id);

  let rank = { rank: 0, name: 'Guest' };
  // When Roblox doesn't answer we don't know the rank, so nobody loses a role over it.
  let rankKnown = true;
  if (ws.roblox_group_id) {
    rank = await groupRank(account.roblox_user_id, ws.roblox_group_id).catch(() => {
      rankKnown = false;
      return rank;
    });
  }

  if (ws.role_sync_enabled && rankKnown) {
    for (const bind of await roleBinds(ws.id)) {
      if (rank.rank >= bind.min_rank && rank.rank <= bind.max_rank) add.add(bind.discord_role_id);
      else remove.add(bind.discord_role_id);
    }
  }
  // Roles made on the website's Roles page.
  for (const role of await workspaceRoles(ws.id)) {
    if (!role.in_discord || !role.discord_role_id) continue;
    const real = member.guild.roles.cache.get(role.discord_role_id);
    if (!real || (!role.created_by_mantra && isPowerful(real))) continue;
    const wanted = wantsRole(role, account, rankKnown ? rank.rank : null);
    if (wanted) add.add(role.discord_role_id);
    else if (wanted === false) remove.add(role.discord_role_id);
  }
  for (const id of add) remove.delete(id);

  const result = await apply(member, add, remove, canManage);

  let nick = null;
  if (rankKnown && ws.nickname_template && member.manageable && member.id !== member.guild.ownerId) {
    const roblox = await userById(account.roblox_user_id).catch(() => ({ name: account.roblox_username }));
    nick = nickname(ws.nickname_template, { roblox, rank, member });
    if (member.nickname !== nick) await member.setNickname(nick, 'Mantra nickname template').catch(() => (nick = null));
  }
  return { verified: true, account, rank, nick, ...result };
}

async function apply(member, add, remove, canManage) {
  const toAdd = [...add].filter((id) => canManage(id) && !member.roles.cache.has(id));
  const toRemove = [...remove].filter((id) => canManage(id) && member.roles.cache.has(id));
  if (toAdd.length) await member.roles.add(toAdd, 'Mantra sync').catch(() => {});
  if (toRemove.length) await member.roles.remove(toRemove, 'Mantra sync').catch(() => {});
  return { added: toAdd, removed: toRemove };
}

/** The card the bot posts when a session is announced. */
export function sessionCard(s, ws, ping = null) {
  const start = Math.floor(new Date(s.starts_at).getTime() / 1000);
  const kind = s.kind[0].toUpperCase() + s.kind.slice(1);
  return card({
    eyebrow: `${kind} session`,
    title: s.title,
    size: 'lg',
    footer: ws.name,
    body: [ping ? `<@&${ping}>` : null, s.description || null].filter(Boolean).join('\n') || null,
    thumbnail: ws.icon_url ?? ws.roblox_group_icon,
    details: [
      ['Starts', `<t:${start}:F>`],
      ['In', `<t:${start}:R>`],
      ['Length', `${s.duration_minutes} minutes`],
      ['Host', s.host_name || 'To be announced'],
    ],
  });
}

/**
 * Applies roles and nicknames to many members, gently enough to stay under Discord's limits.
 * `onProgress(done)` is called every 25 members.
 */
export async function syncMany(members, ws, onProgress) {
  let n = 0;
  let changed = 0;
  for (const m of members) {
    if (m.user.bot) continue;
    const r = await syncMember(m, ws).catch(() => null);
    if (r?.added?.length || r?.removed?.length || r?.nick) changed++;
    n++;
    if (n % 10 === 0) await new Promise((res) => setTimeout(res, 1000));
    if (n % 25 === 0) await onProgress?.(n);
    if (n >= 2000) break;
  }
  return { checked: n, changed };
}
