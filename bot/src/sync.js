import { ChannelType, EmbedBuilder } from 'discord.js';
import { db, forgetGuild, roleBinds, verifiedAccount } from './db.js';
import { groupRank, userById } from './roblox.js';

/** Stores the guild's roles and channels so the dashboard can show dropdowns. */
export async function refreshGuildCache(guild, workspaceId) {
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

export async function logTo(guild, ws, text) {
  if (!ws?.log_channel_id) return;
  const channel = guild.channels.cache.get(ws.log_channel_id);
  if (channel?.isTextBased()) await channel.send({ embeds: [new EmbedBuilder().setColor(0xffffff).setDescription(text).setTimestamp()] }).catch(() => {});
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
  if (ws.roblox_group_id) rank = await groupRank(account.roblox_user_id, ws.roblox_group_id).catch(() => rank);

  if (ws.role_sync_enabled) {
    for (const bind of await roleBinds(ws.id)) {
      if (rank.rank >= bind.min_rank && rank.rank <= bind.max_rank) add.add(bind.discord_role_id);
      else remove.add(bind.discord_role_id);
    }
    for (const id of add) remove.delete(id);
  }

  const result = await apply(member, add, remove, canManage);

  let nick = null;
  if (ws.nickname_template && member.manageable && member.id !== member.guild.ownerId) {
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

export function sessionEmbed(s, ws) {
  const start = Math.floor(new Date(s.starts_at).getTime() / 1000);
  return new EmbedBuilder()
    .setColor(0xffffff)
    .setAuthor({ name: ws.name, ...(ws.roblox_group_icon ? { iconURL: ws.roblox_group_icon } : {}) })
    .setTitle(s.title)
    .setDescription(s.description || null)
    .addFields(
      { name: 'When', value: `<t:${start}:F> (<t:${start}:R>)`, inline: false },
      { name: 'Type', value: s.kind[0].toUpperCase() + s.kind.slice(1), inline: true },
      { name: 'Duration', value: `${s.duration_minutes} min`, inline: true },
      { name: 'Host', value: s.host_name || 'TBA', inline: true },
    )
    .setFooter({ text: 'Mantra sessions' });
}
