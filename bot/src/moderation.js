import { db, verifiedAccount } from './db.js';
import { userById } from './roblox.js';
import { logTo } from './sync.js';
import { card, Color, msg } from './ui.js';
import { isPro } from './plans.js';

const DAY = 86_400_000;

/** Saves a case and returns it (with its case number). */
export async function logCase(ws, fields) {
  const { data, error } = await db
    .from('mod_cases')
    .insert({ workspace_id: ws.id, source: 'discord', ...fields })
    .select()
    .single();
  if (error) throw error;
  return data;
}

/** Carries out a case in Discord: timeout, kick, ban or unban. Warnings and notes need nothing. */
export async function applyCase(guild, c) {
  const reason = `Case #${c.number}: ${c.reason}`.slice(0, 500);
  const id = c.target_discord_id;
  if (!id) return 'No Discord ID on this case, so nothing to do in Discord.';
  switch (c.kind) {
    case 'timeout': {
      const m = await guild.members.fetch(id);
      await m.timeout(Math.min(c.duration_minutes ?? 60, 40320) * 60_000, reason);
      return `Timed out for ${c.duration_minutes ?? 60} minutes.`;
    }
    case 'kick': {
      const m = await guild.members.fetch(id);
      await m.kick(reason);
      return 'Kicked.';
    }
    case 'ban':
      await guild.bans.create(id, { reason });
      return 'Banned.';
    case 'unban':
      await guild.bans.remove(id, reason);
      return 'Unbanned.';
    default:
      return 'Logged.';
  }
}

/** Lets the member know what happened, if their DMs are open. */
export async function notifyMember(user, ws, c) {
  const verb = { warn: 'warned', timeout: 'timed out', kick: 'kicked', ban: 'banned', alt_lock: 'stopped by the alt lock' }[c.kind];
  if (!verb) return;
  const container = card({
    eyebrow: `Case #${c.number}`,
    title: `You were ${verb} in ${ws.discord_guild_name ?? ws.name}`,
    size: 'lg',
    time: true,
    body: c.reason,
    color: c.kind === 'warn' ? Color.warn : Color.bad,
    thumbnail: ws.discord_guild_icon,
    details: [
      ...(c.duration_minutes ? [['Length', `${c.duration_minutes} minutes`]] : []),
      ['Case', `#${c.number}`],
    ],
    note: 'If you think this was a mistake, contact the server staff.',
  });
  await user.send(msg(container)).catch(() => {});
}

/**
 * Alt lock. Returns null when the member is fine, or the reason they were stopped.
 * Runs before verification roles are handed out.
 */
export async function checkAltLock(member, ws) {
  // Alt lock is a Pro feature.
  if (!ws.alt_lock_enabled || !isPro(ws) || member.user.bot) return null;
  const reasons = [];
  const discordDays = (Date.now() - member.user.createdTimestamp) / DAY;
  if (ws.alt_min_discord_days > 0 && discordDays < ws.alt_min_discord_days) {
    reasons.push(`Discord account is ${Math.floor(discordDays)} days old (needs ${ws.alt_min_discord_days})`);
  }
  const account = await verifiedAccount(member.id);
  if (ws.alt_require_verified && !account) reasons.push('not verified with Mantra');
  if (account && ws.alt_min_roblox_days > 0) {
    const profile = await userById(account.roblox_user_id).catch(() => null);
    if (profile?.created) {
      const robloxDays = (Date.now() - Date.parse(profile.created)) / DAY;
      if (robloxDays < ws.alt_min_roblox_days) {
        reasons.push(`Roblox account is ${Math.floor(robloxDays)} days old (needs ${ws.alt_min_roblox_days})`);
      }
    }
  }
  if (!reasons.length) return null;

  const reason = `Alt lock: ${reasons.join(', ')}.`;
  const c = await logCase(ws, {
    kind: 'alt_lock',
    target_name: member.user.username,
    target_discord_id: member.id,
    target_roblox_id: account?.roblox_user_id ?? null,
    reason,
    moderator_name: 'Mantra',
    source: 'auto',
  });
  await notifyMember(member.user, ws, c);
  if (ws.alt_action === 'quarantine' && ws.alt_quarantine_role_id) {
    await member.roles.add(ws.alt_quarantine_role_id, reason).catch(() => {});
  } else {
    await member.kick(reason).catch(() => {});
  }
  await logTo(member.guild, ws, `Alt lock stopped <@${member.id}>`, [['Why', reasons.join(', ')], ['Case', `#${c.number}`]], Color.warn);
  return reason;
}

/** Undoes a case after an accepted appeal: unban, or lift a timeout. */
export async function reverseCase(guild, c) {
  const reason = `Appeal accepted for case #${c.number}`;
  const id = c.target_discord_id;
  if (!id) return 'No Discord ID on this case, so nothing to undo in Discord.';
  switch (c.kind) {
    case 'ban':
      await guild.bans.remove(id, reason).catch((e) => {
        if (e?.code !== 10026) throw e; // already unbanned
      });
      return 'Unbanned.';
    case 'timeout': {
      const m = await guild.members.fetch(id).catch(() => null);
      if (m) await m.timeout(null, reason);
      return m ? 'Timeout lifted.' : 'They left the server, so there was no timeout to lift.';
    }
    default:
      return 'Nothing to undo in Discord for this kind of case.';
  }
}
