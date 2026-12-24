import { ButtonBuilder, ButtonStyle } from 'discord.js';
import { db } from './db.js';
import { DEPARTMENTS, rolesFor } from './interview-roles.js';
import { Color, card, msg } from './ui.js';

// Interviews for the Mantra team. The website keeps who is in training; the bot gives and takes the
// roles in the Mantra server, and sends each person a message when something changes.

/** The Mantra server: the one Mantra Moderation calls its main server, else the official workspace's. */
async function mantraGuildId() {
  const main = await db.from('modbot_servers').select('guild_id').eq('is_main', true).limit(1).maybeSingle();
  if (main.data?.guild_id) return main.data.guild_id;
  const { data: site } = await db.from('site_settings').select('official_workspace_id').eq('id', 1).maybeSingle();
  if (!site?.official_workspace_id) return null;
  const { data: ws } = await db.from('workspaces').select('discord_server_id').eq('id', site.official_workspace_id).maybeSingle();
  return ws?.discord_server_id ?? null;
}

const sameName = (a, b) => a.trim().toLowerCase() === b.toLowerCase();

async function changeRoles(guild, row) {
  const member = await guild.members.fetch(row.discord_id).catch(() => null);
  const { give, take } = rolesFor(row.status, row.department);
  if (!member) {
    if (!give.length) return 'They left the server, so there was no role to take away.';
    throw new Error(`They aren't in ${guild.name} yet. They get the role when they join.`);
  }
  const reason = 'Mantra interview';
  for (const name of give) {
    // New roles have no permissions at all; the team decides what they open.
    const role = guild.roles.cache.find((r) => sameName(r.name, name)) ?? (await guild.roles.create({ name, permissions: [], reason }));
    if (!role.editable) throw new Error(`Drag my role above "${role.name}" in Discord, then try again.`);
    if (!member.roles.cache.has(role.id)) await member.roles.add(role, reason);
  }
  for (const name of take) {
    const role = guild.roles.cache.find((r) => sameName(r.name, name));
    if (!role || !member.roles.cache.has(role.id)) continue;
    if (!role.editable) throw new Error(`Drag my role above "${role.name}" in Discord, then try again.`);
    await member.roles.remove(role, reason);
  }
  return give.length ? `Has ${give.join(' and ')} in Discord.` : 'The training roles are gone in Discord.';
}

function messageFor(row) {
  const { role, label } = DEPARTMENTS[row.department];
  const site = process.env.MANTRA_URL?.replace(/\/$/, '');
  const open = (text) => (site?.startsWith('https://') ? [new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(text).setURL(`${site}/interview`)] : []);
  if (row.tell === 'result') {
    const passed = row.status === 'passed';
    return card({
      eyebrow: 'Mantra training',
      title: passed ? 'You passed your training' : "You didn't pass this time",
      size: 'lg',
      color: passed ? Color.good : Color.muted,
      body: passed ? `You're now a **${role}** at Mantra. Well done! One thing left: sign your team agreement. I'll send it to you now.` : 'Thank you for the work you put into it.',
      details: [
        ['Score', `${row.score}%`],
        ['From the team', row.feedback],
      ],
      buttons: open('See your result'),
    });
  }
  return card({
    eyebrow: 'Mantra training',
    title: row.tell === 'again' ? 'You can try again' : 'Welcome to the team',
    size: 'lg',
    body:
      row.tell === 'again'
        ? 'Have another look at the guides, then take the exam and the example tickets again.'
        : `You're now in training to become a **${role}** in the ${label} department. Read the guides, take the exam and answer a few example tickets. You'll get your result here and on Mantra.`,
    buttons: open('Open my training'),
  });
}

let busy = false;
/** Handles every interview that waits for the bot. `clientFor` picks the bot for a server. */
export async function runInterviews(clientFor) {
  if (busy) return;
  busy = true;
  try {
    const { data: rows, error } = await db.from('interviews').select('*').eq('role_state', 'pending').order('created_at').limit(10);
    if (error || !rows.length) return; // an error here means the v20 database update hasn't run yet
    const guildId = await mantraGuildId();
    const client = clientFor(guildId);
    const guild = guildId ? client.guilds.cache.get(guildId) : null;
    for (const seen of rows) {
      // The newest version, and only if nobody else took it.
      const { data: got } = await db.from('interviews').update({ role_state: 'running' }).eq('id', seen.id).eq('role_state', 'pending').select('*');
      const row = got?.[0];
      if (!row) continue;
      let state = 'done';
      let message;
      try {
        if (!guild) throw new Error("The bot isn't in the Mantra server.");
        message = await changeRoles(guild, row);
      } catch (err) {
        state = 'failed';
        message = err?.code === 50013 ? 'The bot needs the Manage Roles permission in the Mantra server.' : (err?.message ?? String(err));
        console.error('interview roles', message);
      }
      if (row.tell) {
        const sent = await client.users
          .fetch(row.discord_id)
          .then((u) => u.send(msg(messageFor(row))))
          .then(() => true, () => false);
        if (!sent) message += " Their DMs are closed, so they only got it on Mantra.";
        await db.from('interviews').update({ tell: null }).eq('id', row.id).eq('tell', row.tell);
      }
      // If an admin changed something meanwhile it is "pending" again, and the next round does that.
      await db.from('interviews').update({ role_state: state, role_message: message.slice(0, 300) }).eq('id', row.id).eq('role_state', 'running');
    }
  } finally {
    busy = false;
  }
}

/** Someone in training joined the server after they were added: give the roles now. */
export async function interviewJoin(member) {
  await db.from('interviews').update({ role_state: 'pending' }).eq('discord_id', member.id).eq('role_state', 'failed').in('status', ['training', 'waiting', 'passed']);
}

/** Anything the bot was in the middle of when it stopped is done again. */
export async function startInterviews(clientFor) {
  await db.from('interviews').update({ role_state: 'pending' }).eq('role_state', 'running');
  const run = () => runInterviews(clientFor).catch((e) => console.error('interviews', e.message));
  run();
  setInterval(run, 6000);
}
