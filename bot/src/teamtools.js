import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { scores } from './automations.js';
import { db, forgetGuild, verifiedAccount } from './db.js';
import { pointsFor, POINTS_PER_MESSAGE } from './messages.js';
import { isPro, PRO_NOTE, tierOf, ULTRA_NOTE } from './plans.js';
import { headshot } from './roblox.js';
import { card, Color, msg, problem } from './ui.js';

// Quota and team commands: /quota (some parts Pro), /profile and /inactive (Pro), /recap (Ultra).

const n = (x) => x.toLocaleString('en-US');
const names = (list, line) =>
  list.slice(0, 20).map(line).join('\n') + (list.length > 20 ? `\nand ${list.length - 20} more` : '');
const MODE = { game: 'time in game', discord: 'Discord messages', both: 'time in game and Discord messages' };

export const teamDefinitions = [
  new SlashCommandBuilder()
    .setName('quota')
    .setDescription('The weekly activity quota')
    .addSubcommand((s) => s.setName('me').setDescription('Your progress this week'))
    .addSubcommand((s) => s.setName('team').setDescription("Who has met the quota and who hasn't (Pro)"))
    .addSubcommand((s) => s.setName('remind').setDescription("Ping everyone who's behind, in this channel (Pro, needs Manage Server)"))
    .addSubcommand((s) =>
      s
        .setName('set')
        .setDescription('Change the weekly goal (needs Manage Server)')
        .addIntegerOption((o) =>
          o.setName('messages').setDescription('Messages each week. 0 turns the goal off').setMinValue(0).setMaxValue(30000).setRequired(true),
        )
        .addStringOption((o) =>
          o
            .setName('count')
            .setDescription('What counts towards it (stays as it is if you skip this)')
            .addChoices(
              { name: 'Discord messages', value: 'discord' },
              { name: 'Time in game', value: 'game' },
              { name: 'Both', value: 'both' },
            ),
        ),
    ),
  new SlashCommandBuilder()
    .setName('profile')
    .setDescription("Someone's staff profile (Pro)")
    .addUserOption((o) => o.setName('member').setDescription('Someone else (defaults to you)')),
  new SlashCommandBuilder()
    .setName('inactive')
    .setDescription('Staff with no activity lately (Pro)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addIntegerOption((o) => o.setName('days').setDescription('How many days back (defaults to 7)').setMinValue(1).setMaxValue(30)),
  new SlashCommandBuilder()
    .setName('recap')
    .setDescription('This week compared with last week (Ultra)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
].map((c) => c.setDMPermission(false).toJSON());

const proOnly = (i) => i.reply(problem(PRO_NOTE));
const canManage = (i) => i.memberPermissions?.has(PermissionFlagsBits.ManageGuild);

/** Discord accounts for a list from scores(), by Roblox account. */
async function discordIds(list) {
  const out = new Map(list.filter((p) => p.discordId).map((p) => [p.key, p.discordId]));
  const roblox = list.filter((p) => p.robloxId).map((p) => p.robloxId);
  if (roblox.length) {
    const { data } = await db.from('verified_accounts').select('discord_id, roblox_user_id').in('roblox_user_id', roblox);
    for (const a of data ?? []) out.set(`r${a.roblox_user_id}`, a.discord_id);
  }
  return out;
}

const noStaff = (ws) =>
  msg(card({ eyebrow: 'Team', title: 'No staff to show yet', body: 'Load your staff on the Mantra website first: open Team and press Sync from Roblox.', color: Color.muted, footer: ws.name }));

async function quotaMe(i, ws) {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const quota = ws.quota_points ?? 0;
  const acc = await verifiedAccount(i.user.id);
  if (!acc) return i.editReply(msg(card({ eyebrow: 'Quota', title: 'Verify first', body: 'Run `/verify` so your activity counts.', color: Color.warn })));
  const a = await pointsFor(ws, acc.roblox_user_id, i.user.id);
  const pct = quota ? Math.min(100, Math.floor((a.points / quota) * 100)) : 100;
  const filled = Math.round(pct / 10);
  return i.editReply(
    msg(
      card({
        eyebrow: 'Weekly quota',
        title: !quota ? 'No weekly goal is set' : pct >= 100 ? "You've met this week's goal" : `${n(quota - a.points)} points to go`,
        body: quota ? `${'▰'.repeat(filled)}${'▱'.repeat(10 - filled)} ${pct}%` : null,
        details: [
          ['Points', quota ? `${n(a.points)} of ${n(quota)}` : n(a.points)],
          ['Counts', MODE[a.mode]],
        ],
        color: pct >= 100 ? Color.good : Color.warn,
        footer: ws.name,
      }),
    ),
  );
}

async function quotaSet(i, ws) {
  if (!canManage(i)) return i.reply(problem('You need the Manage Server permission to change the goal.'));
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const messages = i.options.getInteger('messages', true);
  const mode = i.options.getString('count') ?? ws.quota_mode ?? 'game';
  const points = messages * POINTS_PER_MESSAGE;
  const { error } = await db.from('workspaces').update({ quota_mode: mode, quota_points: points }).eq('id', ws.id);
  if (error) throw error;
  forgetGuild(i.guildId);
  return i.editReply(
    msg(
      card({
        eyebrow: 'Weekly quota',
        title: messages ? `The goal is now ${n(messages)} messages a week` : 'The weekly goal is off',
        body: messages ? `That's ${n(points)} points. A minute in game is worth the same as one message.` : null,
        details: [['Counts', MODE[mode]]],
        color: Color.good,
        footer: ws.name,
      }),
    ),
  );
}

async function quotaTeam(i, ws, remind) {
  if (remind && !canManage(i)) return i.reply(problem('You need the Manage Server permission to send reminders.'));
  if (!isPro(ws)) return proOnly(i);
  const quota = ws.quota_points ?? 0;
  if (!quota) return i.reply(problem('No weekly goal is set. Use `/quota set` first.'));
  await i.deferReply();
  const list = await scores(ws, 7);
  if (!list.length) return i.editReply(noStaff(ws));
  const met = list.filter((p) => p.points >= quota);
  const behind = list.filter((p) => p.points < quota && !p.loa);
  if (!remind) {
    return i.editReply(
      msg(
        card({
          eyebrow: 'Weekly quota',
          title: `${met.length} of ${met.length + behind.length} met the goal`,
          size: 'lg',
          details: [
            ['Met', met.length ? names(met, (p) => `${p.name}: ${n(p.points)}`) : 'Nobody yet'],
            ['Behind', behind.length ? names(behind, (p) => `${p.name}: ${n(quota - p.points)} to go`) : 'Nobody'],
          ],
          color: behind.length ? Color.warn : Color.good,
          footer: ws.name,
        }),
      ),
    );
  }
  const ids = await discordIds(behind);
  // Discord allows at most 100 pings in one message; 40 keeps the card readable.
  const reach = behind.filter((p) => ids.has(p.key)).slice(0, 40);
  if (!reach.length) {
    return i.editReply(msg(card({ eyebrow: 'Quota reminder', title: 'Nobody to remind', body: 'Everyone has met the goal, is on leave or has not linked Discord.', color: Color.good })));
  }
  const users = reach.map((p) => ids.get(p.key));
  // Edits never ping, so the reminder goes out as a new message.
  await i.deleteReply().catch(() => {});
  return i.followUp(
    msg(
      card({
        eyebrow: 'Quota reminder',
        title: `The goal is ${n(quota)} points a week`,
        body: reach.map((p) => `<@${ids.get(p.key)}> ${n(quota - p.points)} to go`).join('\n'),
        color: Color.warn,
        footer: ws.name,
      }),
      { mentions: { parse: [], users } },
    ),
  );
}

export const teamHandlers = {
  quota(i, ws) {
    const sub = i.options.getSubcommand();
    if (sub === 'me') return quotaMe(i, ws);
    if (sub === 'set') return quotaSet(i, ws);
    return quotaTeam(i, ws, sub === 'remind');
  },

  async profile(i, ws) {
    if (!isPro(ws)) return proOnly(i);
    const user = i.options.getUser('member') ?? i.user;
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const acc = await verifiedAccount(user.id);
    if (!acc) return i.editReply(msg(card({ eyebrow: 'Profile', title: 'Not linked yet', body: `<@${user.id}> needs to run \`/verify\` first.`, color: Color.warn })));
    const [{ data: staff }, week, month, pic] = await Promise.all([
      db.from('staff_members').select('rank_name, status').eq('workspace_id', ws.id).eq('roblox_user_id', acc.roblox_user_id).maybeSingle(),
      pointsFor(ws, acc.roblox_user_id, user.id, 7),
      pointsFor(ws, acc.roblox_user_id, user.id, 28),
      headshot(acc.roblox_user_id).catch(() => null),
    ]);
    const quota = ws.quota_points ?? 0;
    return i.editReply(
      msg(
        card({
          eyebrow: 'Staff profile',
          title: acc.roblox_username,
          size: 'lg',
          thumbnail: pic,
          details: [
            ['Discord', `<@${user.id}>`],
            ['Rank', staff?.rank_name ?? 'Not on the staff list'],
            ['Status', staff ? (staff.status === 'loa' ? 'On leave' : staff.status[0].toUpperCase() + staff.status.slice(1)) : null],
            ['This week', `${n(week.points)} points${quota ? `, goal ${n(quota)}` : ''}`],
            ['Last 4 weeks', `${n(month.points)} points`],
          ],
          color: !quota || week.points >= quota ? Color.good : Color.warn,
          footer: ws.name,
        }),
      ),
    );
  },

  async inactive(i, ws) {
    if (!isPro(ws)) return proOnly(i);
    const days = i.options.getInteger('days') ?? 7;
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const list = await scores(ws, days);
    if (!list.length) return i.editReply(noStaff(ws));
    const quiet = list.filter((p) => p.points === 0 && !p.loa);
    return i.editReply(
      msg(
        card({
          eyebrow: 'Inactive staff',
          title: quiet.length ? `${quiet.length} with no activity in ${days} ${days === 1 ? 'day' : 'days'}` : 'Everyone has been active',
          body: quiet.length ? names(quiet, (p) => p.name) : null,
          note: 'People on leave are left out.',
          color: quiet.length ? Color.warn : Color.good,
          footer: ws.name,
        }),
      ),
    );
  },

  async recap(i, ws) {
    if (tierOf(ws) !== 'ultra') return i.reply(problem(ULTRA_NOTE));
    await i.deferReply();
    const [week, both] = await Promise.all([scores(ws, 7), scores(ws, 14)]);
    const total = (list) => list.reduce((sum, p) => sum + p.points, 0);
    const now = total(week);
    const before = Math.max(0, total(both) - now);
    const points = new Map(week.map((p) => [p.key, p.points]));
    const rise = both
      .map((p) => {
        const current = points.get(p.key) ?? 0;
        return { name: p.name, diff: current - (p.points - current) };
      })
      .sort((a, b) => b.diff - a.diff)[0];
    const change = before ? Math.round(((now - before) / before) * 100) : null;
    const top = week.filter((p) => p.points > 0).slice(0, 3);
    return i.editReply(
      msg(
        card({
          eyebrow: 'Weekly recap',
          title: `${n(now)} points this week`,
          size: 'lg',
          body: change === null ? 'There was no activity last week to compare with.' : `${change >= 0 ? 'Up' : 'Down'} ${Math.abs(change)}% from ${n(before)} last week.`,
          details: [
            ['Most active', top.map((p) => `${p.name}: ${n(p.points)}`).join('\n') || 'Nobody yet'],
            ['Most improved', rise?.diff > 0 ? `${rise.name}, up ${n(rise.diff)} points` : null],
          ],
          color: change !== null && change < 0 ? Color.warn : Color.good,
          footer: ws.name,
        }),
      ),
    );
  },
};
