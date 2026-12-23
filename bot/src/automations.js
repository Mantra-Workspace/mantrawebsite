import { ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { db, ownsServer } from './db.js';
import { hasFeature, tierOf } from './plans.js';
import { POINTS_PER_MESSAGE, POINTS_PER_MINUTE } from './messages.js';
import { sessionCard } from './sync.js';
import { card, Color, msg } from './ui.js';

// Plan extras that run on their own: session reminders and slot buttons (Pro), the activity
// leaderboard (Pro) and the weekly quota report (Ultra).

// ------------------------------------------------------------------ activity scores

/** Everyone's points over the last `days` days, highest first. Staff with nothing show as 0. */
export async function scores(ws, days = 7, until = Date.now()) {
  const since = new Date(until - days * 86400000);
  const end = new Date(until);
  const mode = ws.quota_mode ?? 'game';
  const [logs, msgs, staff] = await Promise.all([
    mode === 'discord'
      ? { data: [] }
      : db.from('activity_logs').select('roblox_user_id, roblox_username, minutes').eq('workspace_id', ws.id).gte('started_at', since.toISOString()).lt('started_at', end.toISOString()),
    mode === 'game'
      ? { data: [] }
      : db.from('message_activity').select('discord_id, roblox_user_id, roblox_username, messages').eq('workspace_id', ws.id).gte('day', since.toISOString().slice(0, 10)).lte('day', end.toISOString().slice(0, 10)),
    db.from('staff_members').select('*').eq('workspace_id', ws.id),
  ]);
  const people = new Map(); // key -> { name, minutes, messages }
  const get = (key, name) => {
    if (!people.has(key)) people.set(key, { name, minutes: 0, messages: 0, loa: false });
    return people.get(key);
  };
  for (const s of staff.data ?? []) {
    // Staff who never linked Roblox are matched by Discord; inactive staff have left the team.
    if (s.status === 'inactive') continue;
    const key = s.roblox_user_id ? `r${s.roblox_user_id}` : s.discord_id ? `d${s.discord_id}` : null;
    if (key) Object.assign(get(key, s.roblox_username), { loa: s.status === 'loa', active: s.status === 'active' });
  }
  for (const l of logs.data ?? []) get(`r${l.roblox_user_id}`, l.roblox_username).minutes += l.minutes;
  for (const m of msgs.data ?? []) {
    const key = m.roblox_user_id ? `r${m.roblox_user_id}` : `d${m.discord_id}`;
    get(key, m.roblox_username ?? 'Unlinked member').messages += m.messages;
  }
  return [...people.entries()]
    .map(([key, p]) => ({
      ...p,
      key,
      robloxId: key[0] === 'r' ? Number(key.slice(1)) : null,
      discordId: key[0] === 'd' ? key.slice(1) : null,
      points: p.minutes * POINTS_PER_MINUTE + p.messages * POINTS_PER_MESSAGE,
    }))
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
}

const medal = (i) => ['🥇', '🥈', '🥉'][i] ?? `\`${String(i + 1).padStart(2, ' ')}\``;

export function leaderboardCard(ws, list) {
  const top = list.filter((p) => p.points > 0).slice(0, 10);
  return card({
    eyebrow: 'Leaderboard',
    title: 'Most active this week',
    size: 'lg',
    thumbnail: ws.icon_url ?? ws.roblox_group_icon,
    body: top.length
      ? top.map((p, i) => `${medal(i)} **${p.name}**, ${p.points.toLocaleString('en-US')} points`).join('\n')
      : 'Nobody has any points yet this week.',
    footer: ws.name,
    color: Color.brand,
  });
}

// ------------------------------------------------------------------ session posts

/** The session card, with claim buttons for each kind of open slot when the plan has them. */
export function sessionPost(s, ws, ping = null) {
  const slots = s.slots ?? [];
  const lines = slots.map((x) => `**${x.name}:** ${x.member_name ?? 'open'}`);
  if (lines.length) {
    // sessionCard has no slot section; add one as a note so it stays one card.
    return card({
      eyebrow: `${s.kind[0].toUpperCase()}${s.kind.slice(1)} session`,
      title: s.title,
      size: 'lg',
      footer: ws.name,
      body: [ping ? `<@&${ping}>` : null, s.description || null].filter(Boolean).join('\n') || null,
      thumbnail: ws.icon_url ?? ws.roblox_group_icon,
      details: [
        ['Starts', `<t:${Math.floor(Date.parse(s.starts_at) / 1000)}:F>`],
        ['In', `<t:${Math.floor(Date.parse(s.starts_at) / 1000)}:R>`],
        ['Length', `${s.duration_minutes} minutes`],
        ['Host', s.host_name || 'To be announced'],
        ['Slots', lines.join('\n')],
      ],
      buttons: hasFeature(ws, 'slot_claims') ? slotButtons(s) : [],
    });
  }
  return sessionCard(s, ws, ping);
}

function slotButtons(s) {
  const names = [...new Set((s.slots ?? []).map((x) => x.name))].slice(0, 4);
  const buttons = names.map((n) => {
    const open = (s.slots ?? []).some((x) => x.name === n && !x.user_id);
    return new ButtonBuilder()
      .setStyle(open ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setCustomId(`mantra:slot:${s.id}:${encodeURIComponent(n).slice(0, 40)}`)
      .setLabel(open ? `Be ${n.toLowerCase().startsWith('co') ? 'the' : 'a'} ${n}` : `${n} full`)
      .setDisabled(!open);
  });
  buttons.push(new ButtonBuilder().setStyle(ButtonStyle.Secondary).setCustomId(`mantra:slot:${s.id}:-`).setLabel('Leave my slot'));
  return buttons;
}

/** Same rules as the website: owners and admins can always sign up; others need "attend". */
async function canAttend(ws, userId) {
  if (ws.owner_id === userId) return true;
  const { data: m } = await db.from('workspace_members').select('*').eq('workspace_id', ws.id).eq('user_id', userId).maybeSingle();
  if (!m) return false;
  if (m.role === 'admin') return true;
  const rule = m.roblox_rank != null ? ws.rank_access?.[String(m.roblox_rank)] : null;
  if (rule?.perms?.admin) return true;
  if (rule?.perms && 'attend' in rule.perms) return !!rule.perms.attend;
  return true; // staff and managers can sign up by default
}

/** A "Be a helper" / "Leave my slot" button on a session post. */
export async function handleSlotButton(i, ws) {
  const [, , sessionId, rawName] = i.customId.split(':');
  const name = rawName === '-' ? null : decodeURIComponent(rawName ?? '');
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  // Every answer is a small Components V2 card: green when it worked, grey when it didn't.
  const say = (body, ok = false) =>
    i.editReply(
      msg(
        card({
          eyebrow: 'Session slots',
          title: ok ? 'Done' : "Can't do that",
          body,
          color: ok ? Color.good : Color.muted,
        }),
      ),
    );
  if (!hasFeature(ws, 'slot_claims')) return say('Claiming slots from Discord is part of Mantra Pro.');
  const { data: link } = await db.from('verified_accounts').select('user_id, roblox_username').eq('discord_id', i.user.id).maybeSingle();
  if (!link?.user_id) return say('Log in to the Mantra website with Roblox and Discord first, then try again.');
  if (!(await canAttend(ws, link.user_id))) return say("You're not in this workspace, or your rank can't sign up for slots.");
  const { data: s } = await db.from('sessions').select('*').eq('id', sessionId).eq('workspace_id', ws.id).maybeSingle();
  if (!s) return say('That session was deleted.');
  if (s.status === 'cancelled' || s.status === 'completed') return say('That session is over.');
  const slots = [...(s.slots ?? [])];
  const mine = slots.findIndex((x) => x.user_id === link.user_id);
  if (name === null) {
    if (mine < 0) return say("You don't have a slot on this session.");
    slots[mine] = { ...slots[mine], user_id: null, member_name: null };
  } else {
    if (mine >= 0) return say(`You're already ${slots[mine].name} on this session. Leave it first to switch.`);
    const open = slots.findIndex((x) => x.name === name && !x.user_id);
    if (open < 0) return say(`There are no ${name} slots left.`);
    slots[open] = { ...slots[open], user_id: link.user_id, member_name: link.roblox_username ?? i.user.username };
  }
  await db.from('sessions').update({ slots }).eq('id', s.id);
  // Refresh the post so everyone sees who's in.
  const ping = i.message?.guild?.roles.cache.find((r) => r.name === 'Session Ping');
  await i.message?.edit(msg(sessionPost({ ...s, slots }, ws, ping?.id ?? null), { mentions: { parse: [] } })).catch(() => {});
  return say(name === null ? 'You left your slot.' : `You're down as ${name}. See you there!`, true);
}

// ------------------------------------------------------------------ timers

/** Pings the host and slot holders shortly before a session starts (Pro). */
async function sendReminders(clientFor) {
  const soon = new Date(Date.now() + 24 * 3600000).toISOString();
  const { data } = await db
    .from('sessions')
    .select('*, workspace:workspaces(*)')
    .eq('status', 'scheduled')
    .is('reminded_at', null)
    .gt('starts_at', new Date().toISOString())
    .lt('starts_at', soon)
    .order('starts_at')
    .limit(100);
  for (const s of data ?? []) {
    const ws = s.workspace;
    const minutes = ws?.session_reminder_minutes ?? 0;
    if (!ws || ws.suspended_at || !minutes || !hasFeature(ws, 'session_reminders')) continue;
    if (Date.parse(s.starts_at) - Date.now() > minutes * 60000) continue;
    if (!(await ownsServer(ws.id, ws.discord_server_id))) continue;
    const guild = clientFor(ws.discord_server_id)?.guilds.cache.get(ws.discord_server_id ?? '');
    const channel = guild?.channels.cache.get(ws.session_channel_id ?? '');
    // Mark it first so a slow send can never remind twice.
    const { data: claimed } = await db.from('sessions').update({ reminded_at: new Date().toISOString() }).eq('id', s.id).is('reminded_at', null).select('id');
    if (!claimed?.length || !channel?.isTextBased()) continue;
    const people = [s.host_user_id, ...(s.slots ?? []).map((x) => x.user_id)].filter(Boolean);
    const { data: links } = people.length
      ? await db.from('verified_accounts').select('discord_id').in('user_id', people)
      : { data: [] };
    const mentions = (links ?? []).map((l) => l.discord_id);
    const start = Math.floor(Date.parse(s.starts_at) / 1000);
    await channel
      .send(
        msg(
          card({
            eyebrow: 'Reminder',
            title: `${s.title} starts <t:${start}:R>`,
            body: mentions.length ? mentions.map((d) => `<@${d}>`).join(' ') : 'Nobody has a slot yet.',
            details: [
              ['Host', s.host_name || 'To be announced'],
              ...((s.slots ?? []).length ? [['Slots', `${s.slots.filter((x) => x.user_id).length} of ${s.slots.length} filled`]] : []),
            ],
            footer: ws.name,
            color: Color.warn,
          }),
          { mentions: { users: mentions } },
        ),
      )
      .catch(() => {});
  }
}

/** Every Monday: who met the weekly quota and who didn't (Ultra). */
async function sendQuotaReports(clientFor) {
  const now = new Date();
  if (now.getUTCDay() !== 1) return; // Mondays, UTC
  const weekStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const { data } = await db
    .from('workspaces')
    .select('*')
    .eq('quota_report_enabled', true)
    .not('quota_report_channel_id', 'is', null)
    .or(`quota_report_sent_at.is.null,quota_report_sent_at.lt.${weekStart}`)
    .limit(50);
  for (const ws of data ?? []) {
    if (ws.suspended_at || !hasFeature(ws, 'quota_reports')) continue;
    if (!(await ownsServer(ws.id, ws.discord_server_id))) continue;
    const guild = clientFor(ws.discord_server_id)?.guilds.cache.get(ws.discord_server_id ?? '');
    const channel = guild?.channels.cache.get(ws.quota_report_channel_id);
    if (!channel?.isTextBased()) continue;
    const { data: claimed } = await db
      .from('workspaces')
      .update({ quota_report_sent_at: new Date().toISOString() })
      .eq('id', ws.id)
      .or(`quota_report_sent_at.is.null,quota_report_sent_at.lt.${weekStart}`)
      .select('id');
    if (!claimed?.length) continue;
    const list = await scores(ws, 7);
    const quota = ws.quota_points ?? 0;
    const met = list.filter((p) => quota === 0 || p.points >= quota);
    const missed = list.filter((p) => quota > 0 && p.points < quota && !p.loa);
    const onLeave = list.filter((p) => quota > 0 && p.points < quota && p.loa);
    const fmt = (arr) => arr.slice(0, 25).map((p) => `${p.name}: ${p.points.toLocaleString('en-US')}`).join('\n') || 'Nobody';
    await channel
      .send(
        msg(
          card({
            eyebrow: 'Weekly quota report',
            title: `${met.length} of ${met.length + missed.length} met the quota`,
            size: 'lg',
            body: quota ? `The goal was ${quota.toLocaleString('en-US')} points over the last 7 days.` : 'No quota is set, so everyone counts as met.',
            details: [
              ['Met', fmt(met)],
              ['Missed', fmt(missed)],
              ...(onLeave.length ? [['On leave', fmt(onLeave)]] : []),
            ],
            footer: ws.name,
            color: missed.length ? Color.warn : Color.good,
          }),
        ),
      )
      .catch(() => {});
  }
}


/** Weekly activity report: top activity and points over the last 7 days, posted to the
 *  channel and day chosen on the Integrations page (Pro and Ultra). */
async function sendActivityReports(clientFor) {
  const now = new Date();
  const today = now.getUTCDay();
  const { data, error } = await db
    .from('workspace_reports')
    .select('*, workspace:workspaces(*)')
    .eq('enabled', true)
    .not('channel_id', 'is', null)
    .limit(50);
  if (error) {
    // Table added by the v10 database update; ignore until it is applied.
    if (error.code === '42P01' || error.code === 'PGRST205') return;
    throw error;
  }
  for (const rep of data ?? []) {
    const ws = rep.workspace;
    if (!ws || ws.suspended_at) continue;
    if (tierOf(ws) === 'free') continue;
    if (Number(rep.weekday) !== today) continue;
    if (!(await ownsServer(ws.id, ws.discord_server_id))) continue;
    if (rep.last_posted_at && Date.now() - Date.parse(rep.last_posted_at) < 6 * 86400000) continue;
    const guild = clientFor(ws.discord_server_id)?.guilds.cache.get(ws.discord_server_id ?? '');
    const channel = guild?.channels.cache.get(rep.channel_id);
    if (!channel?.isTextBased()) continue;
    const cutoff = new Date(Date.now() - 6 * 86400000).toISOString();
    const { data: claimed } = await db
      .from('workspace_reports')
      .update({ last_posted_at: new Date().toISOString() })
      .eq('workspace_id', ws.id)
      .eq('enabled', true)
      .or(`last_posted_at.is.null,last_posted_at.lt.${cutoff}`)
      .select('workspace_id');
    if (!claimed?.length) continue;
    const list = await scores(ws, 7);
    const active = list.filter((p) => p.points > 0);
    const totalMinutes = list.reduce((n, p) => n + p.minutes, 0);
    const totalMessages = list.reduce((n, p) => n + p.messages, 0);
    const totalPoints = list.reduce((n, p) => n + p.points, 0);
    const quota = ws.quota_points ?? 0;
    const met = quota ? list.filter((p) => p.points >= quota).length : 0;
    const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`);
    const top = active
      .slice(0, 5)
      .map((p, i) => `${medal(i)} **${p.name}**, ${p.points.toLocaleString('en-US')} points (${fmtMin(p.minutes)}${p.messages ? `, ${p.messages.toLocaleString('en-US')} messages` : ''})`)
      .join('\n');
    await channel
      .send(
        msg(
          card({
            eyebrow: 'Weekly activity report',
            title: `${totalPoints.toLocaleString('en-US')} points this week`,
            size: 'lg',
            thumbnail: ws.icon_url ?? ws.roblox_group_icon,
            body: top || 'Nobody has any activity points yet this week.',
            details: [
              ['Active people', String(active.length)],
              ['Time in game', fmtMin(totalMinutes)],
              ['Messages', totalMessages.toLocaleString('en-US')],
              ...(quota ? [['Quota met', `${met} of ${list.filter((p) => !p.loa).length}`]] : []),
            ],
            footer: ws.name,
            color: Color.brand,
          }),
        ),
      )
      .catch(() => {});
  }
}

// ------------------------------------------------------------------ staff of the week

/** The last full week, Monday to Sunday in UTC. Same as src/lib/mantra/week.ts on the website. */
export function lastWeek(now = Date.now()) {
  const d = new Date(now);
  const monday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return { week: new Date(monday - 7 * 86400000).toISOString().slice(0, 10), end: monday };
}

export function staffOfWeekCard(ws, row) {
  return card({
    eyebrow: 'Staff of the week',
    title: row.name,
    size: 'lg',
    thumbnail: ws.icon_url ?? ws.roblox_group_icon,
    body: row.note || (row.points > 0 ? `${row.points.toLocaleString('en-US')} points last week. Great work!` : 'Great work last week!'),
    footer: ws.name,
    color: Color.good,
  });
}

/** Picks last week's winner when nobody opened the wall yet, then posts it. The website does the same. */
async function pickStaffOfWeek(clientFor) {
  const { week, end } = lastWeek();
  const { data, error } = await db.from('workspaces').select('*').eq('staff_week_enabled', true).limit(500);
  if (error) return; // the database update hasn't been run yet
  for (const ws of data ?? []) {
    if (ws.suspended_at || !(await ownsServer(ws.id, ws.discord_server_id))) continue;
    const { data: there } = await db.from('staff_of_week').select('week').eq('workspace_id', ws.id).eq('week', week).maybeSingle();
    if (there) continue;
    const top = (await scores(ws, 7, end - 1)).find((p) => p.active && p.points > 0);
    if (!top) continue;
    // One winner a week: if the website saved one a moment ago, this insert fails and nothing is posted.
    const row = { workspace_id: ws.id, week, person: top.key, name: top.name, points: top.points };
    const { error: taken } = await db.from('staff_of_week').insert(row);
    if (taken) continue;
    const { data: post } = await db
      .from('wall_posts')
      .insert({ workspace_id: ws.id, author_id: null, author_name: 'Mantra', content: `Staff of the week: ${top.name}!\n${top.points.toLocaleString('en-US')} points last week. Great work.` })
      .select('id')
      .single();
    if (post) await db.from('staff_of_week').update({ post_id: post.id }).eq('workspace_id', ws.id).eq('week', week);
    const channel = clientFor(ws.discord_server_id)?.guilds.cache.get(ws.discord_server_id ?? '')?.channels.cache.get(ws.announce_channel_id ?? '');
    if (channel?.isTextBased()) await channel.send(msg(staffOfWeekCard(ws, row))).catch(() => {});
  }
}

export function startAutomations(clientFor) {
  const tick = () => sendReminders(clientFor).catch((e) => console.error('reminders', e));
  setInterval(tick, 60_000);
  tick();
  const weekly = () => sendQuotaReports(clientFor).catch((e) => console.error('quota report', e));
  setInterval(weekly, 15 * 60_000);
  weekly();
  const reports = () => sendActivityReports(clientFor).catch((e) => console.error('activity report', e));
  setInterval(reports, 15 * 60_000);
  reports();
  const best = () => pickStaffOfWeek(clientFor).catch((e) => console.error('staff of the week', e));
  setInterval(best, 30 * 60_000);
  best();
}

// ------------------------------------------------------------------ Adonis (in-game) commands

/** Posts new Adonis commands from the game to Discord, following the workspace's filters. */
async function postAdonisLogs(clientFor) {
  const { data } = await db
    .from('adonis_logs')
    .select('*, workspace:workspaces(*)')
    .is('posted_at', null)
    .order('created_at')
    .limit(50);
  for (const l of data ?? []) {
    const ws = l.workspace;
    // Mark it first, so a slow or failed send never posts twice.
    const { data: claimed } = await db.from('adonis_logs').update({ posted_at: new Date().toISOString() }).eq('id', l.id).is('posted_at', null).select('id');
    if (!claimed?.length || !ws || ws.suspended_at || !ws.adonis_enabled) continue;
    if (ws.adonis_min_rank && (l.roblox_rank ?? 0) < ws.adonis_min_rank) continue;
    if (ws.adonis_commands?.length && !ws.adonis_commands.includes(l.command)) continue;
    if (!(await ownsServer(ws.id, ws.discord_server_id))) continue;
    const guild = clientFor(ws.discord_server_id)?.guilds.cache.get(ws.discord_server_id ?? '');
    const channelId = ws.adonis_channel_id ?? ws.command_log_channel_id ?? ws.log_channel_id;
    const channel = channelId ? guild?.channels.cache.get(channelId) : null;
    if (!channel?.isTextBased()) continue;
    await channel
      .send(
        msg(
          card({
            eyebrow: 'Adonis command',
            body: `**:${l.command}** by **${l.roblox_username}**\n-# <t:${Math.floor(Date.parse(l.created_at) / 1000)}:f>`,
            details: [
              ['Player', `[${l.roblox_username}](https://www.roblox.com/users/${l.roblox_user_id}/profile)${l.roblox_rank != null ? ` (rank ${l.roblox_rank})` : ''}`],
              ...(l.args ? [['With', l.args.slice(0, 300)]] : []),
              ...(l.place_id ? [['Game', `[Open](https://www.roblox.com/games/${l.place_id})`]] : []),
            ],
            footer: ws.name,
            color: /ban|kick|kill|shutdown/.test(l.command) ? Color.bad : Color.dark,
          }),
        ),
      )
      .catch(() => {});
  }
}

export function startAdonisLogs(clientFor) {
  const tick = () => postAdonisLogs(clientFor).catch((e) => console.error('adonis logs', e));
  setInterval(tick, 10_000);
  tick();
}
