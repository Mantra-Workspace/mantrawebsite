import { ActivityType, Client, Events, GatewayIntentBits, Partials } from 'discord.js';
import { db, workspaceForGuild } from './db.js';
import { definitions, handleInteraction } from './commands.js';
import { logTo, refreshGuildCache, sessionEmbed, syncMember } from './sync.js';
import { applyCase, checkAltLock, notifyMember } from './moderation.js';
import { mirrorMessage, syncTickets } from './tickets.js';

const token = process.env.DISCORD_TOKEN;
if (!token) throw new Error('Set DISCORD_TOKEN in bot/.env');

const client = new Client({
  // GuildMembers is a privileged intent: enable "Server Members Intent" in the Developer Portal.
  // GuildMembers and MessageContent are privileged: turn on "Server Members Intent" and
  // "Message Content Intent" in the Developer Portal. MessageContent is used for tickets.
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.GuildMember],
});

client.once(Events.ClientReady, async (c) => {
  await c.application.commands.set(definitions);
  c.user.setActivity({ name: 'your community', type: ActivityType.Watching });
  console.log(`Mantra bot online as ${c.user.tag} in ${c.guilds.cache.size} servers`);
  setInterval(runJobs, 5000);
  let ticketBusy = false;
  setInterval(async () => {
    if (ticketBusy) return;
    ticketBusy = true;
    await syncTickets(c).catch((e) => console.error('ticket sync', e));
    ticketBusy = false;
  }, 5000);
  // Heartbeat so the website's admin Setup tab can show the bot is running.
  const beat = () => db.from('site_settings').update({ bot_last_seen: new Date().toISOString() }).eq('id', 1).then(() => {}, () => {});
  beat();
  setInterval(beat, 60_000);
});

client.on(Events.InteractionCreate, handleInteraction);
client.on(Events.MessageCreate, (m) => mirrorMessage(m).catch((e) => console.error('ticket mirror', e)));

client.on(Events.GuildCreate, async (guild) => {
  const channel = guild.systemChannel ?? guild.channels.cache.find((c) => c.isTextBased() && c.permissionsFor(guild.members.me)?.has('SendMessages'));
  await channel
    ?.send('👋 Thanks for adding **Mantra**! An admin can link this server by running `/setup` with the code from the workspace **Bot** page.')
    .catch(() => {});
});

client.on(Events.GuildMemberAdd, async (member) => {
  const ws = await workspaceForGuild(member.guild.id).catch(() => null);
  if (!ws) return;
  if (ws.welcome_enabled && ws.welcome_channel_id) {
    const channel = member.guild.channels.cache.get(ws.welcome_channel_id);
    if (channel?.isTextBased()) await channel.send(ws.welcome_message.replaceAll('{user}', `<@${member.id}>`).replaceAll('{server}', member.guild.name)).catch(() => {});
  }
  const stopped = await checkAltLock(member, ws).catch((e) => {
    console.error('alt lock', e);
    return null;
  });
  if (stopped) return;
  if (ws.verification_enabled) await syncMember(member, ws).catch((e) => console.error('join sync', e));
});

// Keep the dashboard's role and channel dropdowns fresh.
const refreshTimers = new Map();
function scheduleRefresh(guild) {
  clearTimeout(refreshTimers.get(guild.id));
  refreshTimers.set(
    guild.id,
    setTimeout(async () => {
      const ws = await workspaceForGuild(guild.id).catch(() => null);
      if (ws) await refreshGuildCache(guild, ws.id).catch(() => {});
    }, 3000),
  );
}
for (const e of [Events.GuildRoleCreate, Events.GuildRoleDelete, Events.GuildRoleUpdate]) client.on(e, (role) => scheduleRefresh(role.guild));
for (const e of [Events.ChannelCreate, Events.ChannelDelete, Events.ChannelUpdate]) client.on(e, (ch) => ch.guild && scheduleRefresh(ch.guild));

// ------------------------------------------------------------- dashboard job queue

let busy = false;
async function runJobs() {
  if (busy) return;
  busy = true;
  try {
    const { data: jobs } = await db.from('bot_jobs').select('*, workspace:workspaces(*)').eq('status', 'pending').order('created_at').limit(10);
    for (const job of jobs ?? []) {
      const ws = job.workspace;
      const guild = ws?.discord_server_id && ws.bot_connected_at ? client.guilds.cache.get(ws.discord_server_id) : null;
      if (!guild) continue; // another bot instance, or the bot is not in this server
      const { data: claimed } = await db.from('bot_jobs').update({ status: 'running' }).eq('id', job.id).eq('status', 'pending').select('id');
      if (!claimed?.length) continue;
      let status = 'done';
      let result = '';
      try {
        result = await runJob(job, ws, guild);
      } catch (err) {
        status = 'failed';
        result = err instanceof Error ? err.message : String(err);
        console.error('job', job.kind, err);
      }
      await db.from('bot_jobs').update({ status, result: result.slice(0, 500), finished_at: new Date().toISOString() }).eq('id', job.id);
    }
  } finally {
    busy = false;
  }
}

async function runJob(job, ws, guild) {
  switch (job.kind) {
    case 'refresh_guild':
      await refreshGuildCache(guild, ws.id);
      return 'Refreshed roles and channels.';
    case 'announce_session': {
      const { data: s } = await db.from('sessions').select('*').eq('id', job.payload.session_id).eq('workspace_id', ws.id).single();
      const channel = guild.channels.cache.get(ws.session_channel_id ?? '');
      if (!s) throw new Error('Session not found.');
      if (!channel?.isTextBased()) throw new Error('Pick a session channel on the Bot page first.');
      const ping = guild.roles.cache.find((r) => r.name === 'Session Ping');
      await channel.send({ content: ping ? `<@&${ping.id}>` : undefined, embeds: [sessionEmbed(s, ws)], allowedMentions: { roles: ping ? [ping.id] : [] } });
      await db.from('sessions').update({ announced: true }).eq('id', s.id);
      return `Announced in #${channel.name}.`;
    }
    case 'mod_action': {
      const { data: modCase } = await db.from('mod_cases').select('*').eq('id', job.payload.case_id).eq('workspace_id', ws.id).single();
      if (!modCase) throw new Error('Case not found.');
      const user = modCase.target_discord_id ? await client.users.fetch(modCase.target_discord_id).catch(() => null) : null;
      if (user && modCase.kind !== 'unban') await notifyMember(user, ws, modCase);
      const result = await applyCase(guild, modCase);
      await logTo(guild, ws, `Case #${modCase.number} · **${modCase.kind}** <@${modCase.target_discord_id}> from the dashboard by ${modCase.moderator_name ?? 'staff'} · ${modCase.reason}`);
      return result;
    }
    case 'sync_all': {
      const members = await guild.members.fetch();
      let n = 0;
      for (const m of members.values()) {
        if (m.user.bot) continue;
        await syncMember(m, ws).catch(() => {});
        if (++n % 10 === 0) await new Promise((r) => setTimeout(r, 1000));
        if (n >= 2000) break;
      }
      return `Synced ${n} members.`;
    }
    default:
      throw new Error(`Unknown job ${job.kind}`);
  }
}

process.on('unhandledRejection', (e) => console.error('unhandled', e));
client.login(token);
