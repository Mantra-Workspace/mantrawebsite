import { db, workspaceForGuild } from './db.js';

// Roles a workspace copied from Discord. Discord decides who has them, so this only ever reads
// the server and writes to Mantra. sync.js never gives or takes these roles.

/** People saved per role. In a bigger role, people who are in the workspace come first. */
export const MAX_HOLDERS = 1000;
const PAGE = 1000;

const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

const must = ({ data, error }) => {
  if (error) throw new Error(`The database refused: ${error.message}`);
  return data;
};

/** Same rule as freeName in src/lib/mantra/roles.ts. */
export function freeName(wanted, taken) {
  const base = wanted.trim().slice(0, 60).trim() || 'Role';
  const used = new Set(taken.map((n) => n.toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 1; ; n++) {
    const end = n === 1 ? ' (Discord)' : ` (Discord ${n})`;
    const name = base.slice(0, 60 - end.length).trim() + end;
    if (!used.has(name.toLowerCase())) return name;
  }
}

/** What has to change so the saved people match the ones in Discord. */
export function compareHolders(saved, wanted) {
  const before = new Map(saved.map((h) => [h.discord_id, h]));
  const now = new Set(wanted.map((h) => h.discord_id));
  return {
    save: wanted.filter((h) => {
      const b = before.get(h.discord_id);
      return !b || b.name !== h.name || b.avatar_url !== h.avatar_url;
    }),
    drop: saved.filter((h) => !now.has(h.discord_id)).map((h) => h.discord_id),
  };
}

async function savedHolders(roleId) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const rows = must(
      await db.from('workspace_role_holders').select('discord_id, name, avatar_url').eq('role_id', roleId).order('discord_id').range(from, from + PAGE - 1),
    );
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

/** Discord ids of people who are in the workspace. */
async function workspaceDiscordIds(workspaceId) {
  const members = must(await db.from('workspace_members').select('user_id').eq('workspace_id', workspaceId));
  const out = new Set();
  for (const some of chunks(members, 100)) {
    const links = must(await db.from('verified_accounts').select('discord_id').in('user_id', some.map((m) => m.user_id)));
    for (const l of links) out.add(l.discord_id);
  }
  return out;
}

const running = new Map(); // guildId -> the copy going on now

/** Copies the roles and their people. Runs one at a time per server. */
export function copyDiscordRoles(guild, ws) {
  const next = (running.get(guild.id) ?? Promise.resolve()).catch(() => {}).then(() => copy(guild, ws));
  running.set(guild.id, next);
  const clear = () => running.get(guild.id) === next && running.delete(guild.id);
  next.then(clear, clear);
  return next;
}

async function copy(guild, ws) {
  const all = must(await db.from('workspace_roles').select('*').eq('workspace_id', ws.id).order('created_at'));
  const rows = all.filter((r) => r.from_discord);
  if (!rows.length) return { roles: 0, people: 0, gone: 0 };
  // Without the full member list people would wrongly lose their role, so a failure stops here.
  const members = guild.members.cache.size >= guild.memberCount ? guild.members.cache : await guild.members.fetch();
  const names = new Map(all.map((r) => [r.id, r.name]));
  const people = new Set();
  let first = null;
  let gone = 0;

  for (const row of rows) {
    const role = guild.roles.cache.get(row.discord_role_id);
    let wanted = role ? [...members.values()].filter((m) => !m.user.bot && m.roles.cache.has(role.id)) : [];
    for (const m of wanted) people.add(m.id);
    const count = wanted.length;
    if (count > MAX_HOLDERS) {
      first ??= await workspaceDiscordIds(ws.id);
      wanted = [...wanted.filter((m) => first.has(m.id)), ...wanted.filter((m) => !first.has(m.id))].slice(0, MAX_HOLDERS);
    }
    const { save, drop } = compareHolders(
      await savedHolders(row.id),
      wanted.map((m) => ({ discord_id: m.id, name: m.displayName, avatar_url: m.displayAvatarURL({ size: 64 }) })),
    );
    // Taking away goes first: it is the part that must not be missed.
    for (const ids of chunks(drop, 100)) must(await db.from('workspace_role_holders').delete().eq('role_id', row.id).in('discord_id', ids));
    for (const some of chunks(save, 500)) {
      must(await db.from('workspace_role_holders').upsert(some.map((h) => ({ ...h, role_id: row.id, workspace_id: ws.id })), { onConflict: 'role_id,discord_id' }));
    }
    names.delete(row.id);
    const next = role
      ? { name: freeName(role.name, [...names.values()]), color: role.color, discord_count: count, sync_note: null }
      : { discord_count: 0, sync_note: 'This role was deleted in Discord. You can delete it here too.' };
    if (!role) gone++;
    names.set(row.id, next.name ?? row.name);
    if (Object.entries(next).some(([k, v]) => row[k] !== v)) must(await db.from('workspace_roles').update(next).eq('id', row.id));
  }
  return { roles: rows.length - gone, people: people.size, gone };
}

/** For changes in Discord and the regular check: only a workspace's main server counts. */
export async function followDiscordRoles(guild) {
  const ws = await workspaceForGuild(guild.id, { fresh: true });
  if (!ws || ws.suspended_at || ws.discord_server_id !== guild.id) return;
  await copyDiscordRoles(guild, ws);
}
