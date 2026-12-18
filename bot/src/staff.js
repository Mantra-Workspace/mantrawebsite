import { db } from './db.js';

/**
 * Fills the workspace's Staff list from Discord: everyone holding one of the workspace's staff
 * roles. Their highest staff role becomes their rank. Verified members also get their Roblox
 * account, so they merge with the same person synced from the Roblox group.
 */
export async function syncDiscordStaff(guild, ws) {
  const roleIds = ws.staff_role_ids ?? [];
  if (!roleIds.length) throw new Error('Pick your staff roles on the Staff page first.');
  const roles = roleIds.map((id) => guild.roles.cache.get(id)).filter(Boolean);
  if (!roles.length) throw new Error("None of the staff roles exist in this server any more.");
  const members = [...(await guild.members.fetch()).values()].filter(
    (m) => !m.user.bot && roles.some((r) => m.roles.cache.has(r.id)),
  );

  // Who has linked Roblox, so Discord staff merge with Roblox staff.
  const links = new Map();
  for (let i = 0; i < members.length; i += 200) {
    const ids = members.slice(i, i + 200).map((m) => m.id);
    const { data } = await db.from('verified_accounts').select('discord_id, roblox_user_id, roblox_username').in('discord_id', ids);
    for (const l of data ?? []) links.set(l.discord_id, l);
  }
  const { data: existing } = await db.from('staff_members').select('id, discord_id, roblox_user_id').eq('workspace_id', ws.id);
  const byDiscord = new Map((existing ?? []).filter((s) => s.discord_id).map((s) => [s.discord_id, s]));
  const byRoblox = new Map((existing ?? []).filter((s) => s.roblox_user_id).map((s) => [String(s.roblox_user_id), s]));

  const now = new Date().toISOString();
  let added = 0;
  let updated = 0;
  for (const m of members) {
    const top = roles.filter((r) => m.roles.cache.has(r.id)).sort((a, b) => b.position - a.position)[0];
    const link = links.get(m.id);
    const row = {
      workspace_id: ws.id,
      discord_id: m.id,
      discord_username: m.user.username,
      discord_avatar: m.displayAvatarURL({ size: 128 }),
      display_name: m.displayName,
      rank_name: top.name,
      rank_number: top.position,
      synced_at: now,
      ...(link
        ? { roblox_user_id: link.roblox_user_id, roblox_username: link.roblox_username }
        : { roblox_username: m.user.username }),
    };
    const match = byDiscord.get(m.id) ?? (link ? byRoblox.get(String(link.roblox_user_id)) : null);
    if (match) {
      // Someone already on the list (from Roblox or an earlier run): add the Discord side.
      const { error } = await db.from('staff_members').update(row).eq('id', match.id);
      if (!error) updated++;
    } else {
      const { error } = await db.from('staff_members').insert({ ...row, source: 'discord' });
      if (!error) added++;
    }
  }
  // People who lost every staff role: no longer staff (only ones that came from Discord).
  await db.from('staff_members').update({ status: 'active' }).eq('workspace_id', ws.id).eq('synced_at', now).eq('status', 'inactive');
  await db.from('staff_members').update({ status: 'inactive' }).eq('workspace_id', ws.id).eq('source', 'discord').lt('synced_at', now).neq('status', 'inactive');
  return `Synced ${members.length} staff from Discord: ${added} new, ${updated} updated.`;
}
