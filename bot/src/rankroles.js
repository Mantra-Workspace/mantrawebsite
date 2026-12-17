import { db, forgetGuild } from './db.js';
import { refreshGuildCache } from './sync.js';

/**
 * Builds one Discord role per Roblox rank from the dashboard's rank_roles rows.
 * - reuse: a role that already has the name is rewritten (name, colour) instead of making a copy.
 * - Ranks switched off lose their role only if Mantra created it; hand-made roles are left alone.
 * Each role gets a bind for exactly its rank, and the roles are ordered by rank under the bot.
 */
export async function buildRankRoles(guild, ws, { reuse = true } = {}) {
  const { data: rows, error } = await db.from('rank_roles').select('*').eq('workspace_id', ws.id).order('roblox_rank', { ascending: false });
  if (error) throw new Error('Rank roles could not be loaded. Run docs/database.sql again.');
  if (!rows?.length) return 'No ranks picked on the dashboard yet.';

  await guild.roles.fetch();
  const me = guild.members.me;
  if (!me?.permissions.has('ManageRoles')) throw new Error('The bot needs the Manage Roles permission.');

  const { data: binds } = await db.from('role_binds').select('id, discord_role_id, min_rank, max_rank').eq('workspace_id', ws.id);
  const bindFor = new Map((binds ?? []).map((b) => [b.discord_role_id, b]));
  const count = { created: 0, updated: 0, removed: 0, skipped: 0 };
  const ordered = [];

  for (const row of rows) {
    let role = row.discord_role_id ? guild.roles.cache.get(row.discord_role_id) : null;

    if (!row.enabled) {
      if (role && row.created_by_mantra && role.editable) {
        await role.delete('Rank turned off in Mantra').catch(() => {});
        count.removed++;
      }
      if (row.discord_role_id && bindFor.has(row.discord_role_id)) {
        await db.from('role_binds').delete().eq('id', bindFor.get(row.discord_role_id).id);
      }
      if (row.discord_role_id) await db.from('rank_roles').update({ discord_role_id: null, created_by_mantra: false }).eq('workspace_id', ws.id).eq('roblox_rank', row.roblox_rank);
      continue;
    }

    let createdByMantra = row.created_by_mantra && !!role;
    if (!role && reuse) {
      const names = [row.name, row.roblox_role_name].filter(Boolean).map((n) => n.toLowerCase());
      role = guild.roles.cache.find((r) => !r.managed && r.id !== guild.id && names.includes(r.name.toLowerCase())) ?? null;
    }

    if (role) {
      if (!role.editable) {
        count.skipped++;
      } else if (role.name !== row.name || role.color !== row.color || role.hoist !== row.hoist) {
        await role.edit({ name: row.name, color: row.color, hoist: row.hoist, reason: 'Mantra rank roles' });
        count.updated++;
      }
    } else {
      role = await guild.roles.create({ name: row.name, color: row.color, hoist: row.hoist, mentionable: false, permissions: [], reason: 'Mantra rank roles' });
      createdByMantra = true;
      count.created++;
    }

    await db.from('rank_roles').update({ discord_role_id: role.id, created_by_mantra: createdByMantra }).eq('workspace_id', ws.id).eq('roblox_rank', row.roblox_rank);
    if (!bindFor.has(role.id)) {
      await db.from('role_binds').insert({ workspace_id: ws.id, min_rank: row.roblox_rank, max_rank: row.roblox_rank, discord_role_id: role.id, discord_role_name: row.name });
    } else {
      await db.from('role_binds').update({ discord_role_name: row.name }).eq('id', bindFor.get(role.id).id);
    }
    if (role.editable) ordered.push(role);
  }

  // Highest rank on top, all just under the bot's own role.
  if (ordered.length) {
    const top = me.roles.highest.position - 1;
    const positions = ordered.map((role, i) => ({ role: role.id, position: Math.max(1, top - i) }));
    await guild.roles.setPositions(positions).catch(() => {});
  }

  if (!ws.role_sync_enabled) await db.from('workspaces').update({ role_sync_enabled: true }).eq('id', ws.id);
  await refreshGuildCache(guild, ws.id);
  forgetGuild(guild.id);

  const parts = [
    count.created && `created ${count.created}`,
    count.updated && `updated ${count.updated}`,
    count.removed && `removed ${count.removed}`,
    count.skipped && `skipped ${count.skipped} above the bot's role`,
  ].filter(Boolean);
  return parts.length ? `Rank roles: ${parts.join(', ')}.` : 'Rank roles already match.';
}
