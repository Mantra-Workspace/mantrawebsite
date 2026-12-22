import { PermissionFlagsBits } from 'discord.js';
import { db } from './db.js';

// Roles a workspace makes on the website (Trainer, Event Host...). Each can have a Discord role:
// one the bot makes, or one the server already had. sync.js gives them to the right people.

const cache = new Map(); // workspaceId -> { at, roles }

/** The workspace's roles, each with who was given it by hand. Kept for 10 seconds. */
export async function workspaceRoles(workspaceId) {
  const hit = cache.get(workspaceId);
  if (hit && Date.now() - hit.at < 10_000) return hit.roles;
  const [roles, given, members] = await Promise.all([
    db.from('workspace_roles').select('*').eq('workspace_id', workspaceId),
    db.from('workspace_role_members').select('role_id, user_id').eq('workspace_id', workspaceId),
    db.from('workspace_members').select('user_id, roblox_user_id').eq('workspace_id', workspaceId),
  ]);
  // Not set up yet, or a hiccup: change nobody's roles rather than taking them all away.
  if (roles.error || given.error || members.error) return [];
  const roblox = new Map(members.data.map((m) => [m.user_id, m.roblox_user_id]));
  const out = roles.data.map((r) => {
    const users = given.data.filter((g) => g.role_id === r.id).map((g) => g.user_id);
    return { ...r, users: new Set(users), roblox: new Set(users.map((u) => String(roblox.get(u) ?? '')).filter(Boolean)) };
  });
  cache.set(workspaceId, { at: Date.now(), roles: out });
  return out;
}

export function forgetRoles(workspaceId) {
  cache.delete(workspaceId);
}

/**
 * Should this verified person have the role? Null means we can't tell, because Roblox didn't
 * answer: then the role is left as it is.
 */
export function wantsRole(role, account, rank) {
  if (account.user_id && role.users.has(account.user_id)) return true;
  if (role.roblox.has(String(account.roblox_user_id))) return true;
  if (!role.ranks.length) return false;
  return rank == null ? null : rank > 0 && role.ranks.includes(rank);
}

/** Discord roles that can take over a server. The website never hands these out. */
export function isPowerful(role) {
  return role.permissions.any([PermissionFlagsBits.Administrator, PermissionFlagsBits.ManageGuild, PermissionFlagsBits.ManageRoles]);
}

/** Makes, renames and removes Discord roles so they match the website. */
export async function buildWorkspaceRoles(guild, ws, { remove = [] } = {}) {
  forgetRoles(ws.id);
  const { data: rows, error } = await db.from('workspace_roles').select('*').eq('workspace_id', ws.id).order('created_at');
  if (error) throw new Error('Roles could not be loaded. Run docs/database.sql again.');
  await guild.roles.fetch();
  if (!guild.members.me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
    const note = 'The bot needs the Manage Roles permission.';
    await db.from('workspace_roles').update({ sync_note: note }).eq('workspace_id', ws.id).eq('in_discord', true);
    throw new Error(note);
  }
  const count = { made: 0, updated: 0, removed: 0, stuck: 0 };

  for (const id of remove) {
    const role = guild.roles.cache.get(id);
    // Something else may use it by now: another role, a rank role or a bind.
    if (!role?.editable || rows.some((r) => r.discord_role_id === id)) continue;
    const [ranks, binds] = await Promise.all([
      db.from('rank_roles').select('discord_role_id').eq('discord_role_id', id).limit(1),
      db.from('role_binds').select('id').eq('discord_role_id', id).limit(1),
    ]);
    if (ranks.error || binds.error || ranks.data.length || binds.data.length) continue;
    if (await role.delete('Role removed in Mantra').catch(() => null)) count.removed++;
  }

  for (const row of rows.filter((r) => r.in_discord)) {
    let role = row.discord_role_id ? guild.roles.cache.get(row.discord_role_id) : null;
    const change = { sync_note: null };
    try {
      if (!role) {
        role = await guild.roles.create({ name: row.name, color: row.color, hoist: row.hoist, mentionable: false, permissions: [], reason: 'Mantra role' });
        Object.assign(change, { discord_role_id: role.id, created_by_mantra: true });
        count.made++;
      } else if (!row.created_by_mantra && isPowerful(role)) {
        change.sync_note = `@${role.name} can manage your Discord server, so Mantra won't give it out. Pick a different role.`;
      } else if (!role.editable) {
        change.sync_note = `In Discord, open Server Settings, Roles, and drag the bot's role above @${role.name}.`;
      } else if (row.created_by_mantra && (role.name !== row.name || role.color !== row.color || role.hoist !== row.hoist)) {
        // A role the server already had keeps its own name and colour.
        await role.edit({ name: row.name, color: row.color, hoist: row.hoist, reason: 'Mantra role' });
        count.updated++;
      }
    } catch (err) {
      console.error('workspace role', row.id, err);
      change.sync_note = 'Discord refused the change. Check the bot has Manage Roles, then try again.';
    }
    if (change.sync_note) count.stuck++;
    // Only if the website still means the same Discord role: it may have changed meanwhile.
    let q = db.from('workspace_roles').update(change).eq('id', row.id);
    q = row.discord_role_id ? q.eq('discord_role_id', row.discord_role_id) : q.is('discord_role_id', null);
    await q;
  }
  forgetRoles(ws.id);
  const parts = [
    count.made && `made ${count.made}`,
    count.updated && `updated ${count.updated}`,
    count.removed && `removed ${count.removed}`,
    count.stuck && `${count.stuck} need a look`,
  ].filter(Boolean);
  return parts.length ? `Roles: ${parts.join(', ')}.` : 'Roles already match.';
}
