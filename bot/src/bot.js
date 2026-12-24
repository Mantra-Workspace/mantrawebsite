import { ActivityType, Client, Events, GatewayIntentBits, Partials } from 'discord.js';
import { checkDatabase, db, forgetGuild, missingTables, ownsServer, workspaceForGuild } from './db.js';
import { definitions, handleInteraction, syncGuildCommands } from './commands.js';
import { logTo, refreshGuildCache, syncMany, syncMember } from './sync.js';
import { card, msg } from './ui.js';
import { buildWorkspaceRoles } from './workspaceroles.js';
import { copyDiscordRoles, followDiscordRoles } from './discordroles.js';
import { applyCase, checkAltLock, notifyMember, reverseCase } from './moderation.js';
import { decryptToken } from './crypto.js';
import { countMessage, startMessageFlush } from './messages.js';
import { buildRankRoles } from './rankroles.js';
import { startPush } from './push.js';
import { startPlanRefresh } from './plans.js';
import { syncDiscordStaff } from './staff.js';
import { startAgreements } from './agreements.js';
import { interviewJoin, startInterviews } from './interviews.js';
import { sessionPost, staffOfWeekCard, startAdonisLogs, startAutomations } from './automations.js';

// One process runs the main Mantra bot plus any workspace's own bot (Pro and Ultra).
// A workspace's own bot only handles that workspace's server; the main bot stays out of it.

const token = process.env.DISCORD_TOKEN;
if (!token) throw new Error('Set DISCORD_TOKEN in bot/.env');

/** guildId -> workspaceId for servers handled by a workspace's own bot. */
const customGuilds = new Map();
/** workspaceId -> Client for running custom bots. */
const customBots = new Map();

function createBot({ token, workspaceId = null }) {
  const isMain = workspaceId === null;
  const client = new Client({
    // GuildMembers is privileged: turn on "Server Members Intent" in the Developer Portal.
    // GuildMessages is not privileged: Mantra only counts messages for the points quota, it never reads them.
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages],
    partials: [Partials.GuildMember],
  });

  /** Should this client act in this server? */
  const handles = (guildId) => {
    if (!guildId) return false;
    if (isMain) return !customGuilds.has(guildId);
    return customGuilds.get(guildId) === workspaceId;
  };

  client.once(Events.ClientReady, async (c) => {
    await c.application.commands.set(definitions);
    // Moderation commands only where the workspace switched them on.
    for (const guild of c.guilds.cache.values()) {
      if (!handles(guild.id)) continue;
      const ws = await workspaceForGuild(guild.id).catch(() => null);
      await syncGuildCommands(guild, ws);
    }
    c.user.setActivity({ name: 'your community', type: ActivityType.Watching });
    console.log(`${isMain ? 'Mantra bot' : `Custom bot for ${workspaceId}`} online as ${c.user.tag}`);
    if (!isMain) {
      await db.from('bot_tokens').update({ status: 'online', status_message: `Online as ${c.user.tag}` }).eq('workspace_id', workspaceId);
    }
  });

  client.on(Events.MessageCreate, (message) => {
    if (!handles(message.guildId)) return;
    countMessage(message).catch(() => {});
  });

  client.on(Events.InteractionCreate, (i) => {
    // /setup is allowed anywhere so a new server can be linked; everything else follows ownership.
    if (i.isChatInputCommand() && i.commandName === 'setup') return handleInteraction(i);
    if (!handles(i.guildId)) return;
    return handleInteraction(i);
  });

  // Kicked from a department server: take it off the workspace's list.
  client.on(Events.GuildDelete, async (guild) => {
    if (!handles(guild.id)) return;
    await db.from('workspace_servers').delete().eq('guild_id', guild.id).eq('kind', 'department');
    forgetGuild(guild.id);
  });

  client.on(Events.GuildCreate, async (guild) => {
    if (!isMain) return;
    const channel = guild.systemChannel ?? guild.channels.cache.find((c) => c.isTextBased() && c.permissionsFor(guild.members.me)?.has('SendMessages'));
    await channel
      ?.send(
        msg(
          card({
            eyebrow: 'Mantra',
            title: 'Thanks for adding Mantra',
            size: 'lg',
            body: 'An admin can link this server by running `/setup` with the code from the workspace Bot page.',
          }),
        ),
      )
      .catch(() => {});
  });

  client.on(Events.GuildMemberAdd, async (member) => {
    if (!handles(member.guild.id)) return;
    interviewJoin(member).catch(() => {});
    const ws = await workspaceForGuild(member.guild.id).catch(() => null);
    if (!ws || ws.suspended_at) return;
    if (ws.welcome_enabled && ws.welcome_channel_id) {
      const channel = member.guild.channels.cache.get(ws.welcome_channel_id);
      if (channel?.isTextBased()) {
        const text = ws.welcome_message.replaceAll('{user}', `<@${member.id}>`).replaceAll('{server}', member.guild.name);
        await channel
          .send(
            msg(
              card({
                eyebrow: `Member #${member.guild.memberCount.toLocaleString('en-US')}`,
                title: `Welcome to ${member.guild.name}`,
                size: 'lg',
                body: text,
                thumbnail: member.displayAvatarURL({ size: 256 }),
                footer: ws.name,
              }),
              { mentions: { users: [member.id] } },
            ),
          )
          .catch(() => {});
      }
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
  const scheduleRefresh = (guild) => {
    if (!handles(guild.id)) return;
    clearTimeout(refreshTimers.get(guild.id));
    refreshTimers.set(
      guild.id,
      setTimeout(async () => {
        const ws = await workspaceForGuild(guild.id).catch(() => null);
        if (ws) await refreshGuildCache(guild, ws.id).catch(() => {});
      }, 3000),
    );
  };
  for (const e of [Events.GuildRoleCreate, Events.GuildRoleDelete, Events.GuildRoleUpdate]) client.on(e, (role) => scheduleRefresh(role.guild));

  // Someone got or lost a role in Discord: update the roles the workspace copied. Changes within
  // a few seconds are handled together.
  const copyTimers = new Set();
  const scheduleCopy = (guild) => {
    if (!handles(guild.id) || copyTimers.has(guild.id)) return;
    copyTimers.add(guild.id);
    setTimeout(() => {
      copyTimers.delete(guild.id);
      followDiscordRoles(guild).catch((e) => console.error('copy roles', e.message));
    }, 5000);
  };
  client.on(Events.GuildMemberUpdate, (before, after) => {
    const same = !before.partial && before.roles.cache.size === after.roles.cache.size && before.roles.cache.every((_, id) => after.roles.cache.has(id));
    if (!same) scheduleCopy(after.guild);
  });
  client.on(Events.GuildMemberRemove, (member) => scheduleCopy(member.guild));
  for (const e of [Events.GuildRoleDelete, Events.GuildRoleUpdate]) client.on(e, (role) => scheduleCopy(role.guild));
  for (const e of [Events.ChannelCreate, Events.ChannelDelete, Events.ChannelUpdate]) client.on(e, (ch) => ch.guild && scheduleRefresh(ch.guild));

  client.handles = handles;
  return client;
}

// ------------------------------------------------------------- dashboard job queue

/** The client that should run work for a server: its custom bot if it has one, otherwise the main bot. */
function clientFor(guildId) {
  const wsId = customGuilds.get(guildId);
  return (wsId && customBots.get(wsId)?.isReady() ? customBots.get(wsId) : null) ?? main;
}

let busy = false;
async function runJobs() {
  if (busy) return;
  busy = true;
  try {
    const { data: jobs } = await db.from('bot_jobs').select('*, workspace:workspaces(*)').eq('status', 'pending').order('created_at').limit(10);
    for (const job of jobs ?? []) {
      const ws = job.workspace;
      if (!ws?.discord_server_id || !ws.bot_connected_at) continue;
      if (!(await ownsServer(ws.id, ws.discord_server_id))) continue;
      const client = clientFor(ws.discord_server_id);
      const guild = client.guilds.cache.get(ws.discord_server_id);
      if (!guild) continue; // another bot instance, or the bot is not in this server
      const { data: claimed } = await db.from('bot_jobs').update({ status: 'running' }).eq('id', job.id).eq('status', 'pending').select('id');
      if (!claimed?.length) continue;
      let status = 'done';
      let result = '';
      try {
        if (ws.suspended_at) throw new Error('This workspace is suspended.');
        result = await runJob(job, ws, guild, client);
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

/** Catches up on role changes made while the bot was off, or that Discord never told it about. */
async function followAllRoles() {
  const { data, error } = await db.from('workspace_roles').select('workspace:workspaces(discord_server_id)').eq('from_discord', true);
  if (error) return; // before the v15 database update
  for (const id of new Set(data.map((r) => r.workspace?.discord_server_id).filter(Boolean))) {
    const guild = clientFor(id).guilds.cache.get(id);
    if (guild) await followDiscordRoles(guild).catch((e) => console.error('copy roles', e.message));
  }
}

/** Applies roles and nicknames to every member, gently enough to stay under Discord's limits. */
async function syncAll(guild, ws) {
  const members = await guild.members.fetch();
  return (await syncMany(members.values(), ws)).checked;
}

async function runJob(job, ws, guild, client) {
  switch (job.kind) {
    case 'refresh_guild':
      await refreshGuildCache(guild, ws.id);
      await syncGuildCommands(guild, ws);
      return 'Refreshed roles and channels.';
    case 'announce_session': {
      const { data: s } = await db.from('sessions').select('*').eq('id', job.payload.session_id).eq('workspace_id', ws.id).single();
      const channel = guild.channels.cache.get(ws.session_channel_id ?? '');
      if (!s) throw new Error('Session not found.');
      if (!channel?.isTextBased()) throw new Error('Pick a session channel on the Bot page first.');
      const ping = guild.roles.cache.find((r) => r.name === 'Session Ping');
      await channel.send(msg(sessionPost(s, ws, ping?.id ?? null), { mentions: { roles: ping ? [ping.id] : [] } }));
      await db.from('sessions').update({ announced: true }).eq('id', s.id);
      return `Posted in #${channel.name}.`;
    }
    case 'announce_post': {
      const { data: a } = await db.from('announcements').select('*').eq('id', job.payload.announcement_id).eq('workspace_id', ws.id).single();
      const channel = guild.channels.cache.get(ws.announce_channel_id ?? '');
      if (!a) throw new Error('Announcement not found.');
      if (!channel?.isTextBased()) throw new Error('Pick an announcement channel on the Bot page first.');
      await channel.send(
        msg(card({ eyebrow: 'Announcement', title: a.title, size: 'lg', body: a.body, thumbnail: ws.icon_url ?? ws.roblox_group_icon, footer: `Posted by ${a.author_name ?? ws.name}`, time: true })),
      );
      await db.from('announcements').update({ posted_to_discord: true }).eq('id', a.id);
      return `Posted in #${channel.name}.`;
    }
    case 'mod_action': {
      const { data: modCase } = await db.from('mod_cases').select('*').eq('id', job.payload.case_id).eq('workspace_id', ws.id).single();
      if (!modCase) throw new Error('Case not found.');
      const user = modCase.target_discord_id ? await client.users.fetch(modCase.target_discord_id).catch(() => null) : null;
      if (user && modCase.kind !== 'unban') await notifyMember(user, ws, modCase);
      const result = await applyCase(guild, modCase);
      await logTo(guild, ws, `Case #${modCase.number}: ${modCase.kind} for <@${modCase.target_discord_id}>, from the dashboard`, [['Reason', modCase.reason], ['Moderator', modCase.moderator_name ?? 'Staff']]);
      return result;
    }
    case 'sync_all':
      return `Synced ${await syncAll(guild, ws)} members.`;
    case 'reverse_case': {
      const { data: c } = await db.from('mod_cases').select('*').eq('id', job.payload.case_id).eq('workspace_id', ws.id).single();
      if (!c) throw new Error('Case not found.');
      const result = await reverseCase(guild, c);
      await logTo(guild, ws, `Case #${c.number}: appeal accepted for <@${c.target_discord_id}>`, [['Result', result]]);
      return result;
    }
    case 'staff_of_week': {
      const { data: row } = await db.from('staff_of_week').select('*').eq('week', job.payload.week).eq('workspace_id', ws.id).single();
      const channel = guild.channels.cache.get(ws.announce_channel_id ?? '');
      if (!row) throw new Error('Nobody was picked for that week.');
      if (!channel?.isTextBased()) throw new Error('Pick an announcement channel on the Bot page first.');
      await channel.send(msg(staffOfWeekCard(ws, row)));
      return `Posted in #${channel.name}.`;
    }
    case 'sync_staff':
      return syncDiscordStaff(guild, ws);
    case 'sync_commands':
      forgetGuild(guild.id);
      await syncGuildCommands(guild, ws);
      return 'Updated the commands in your server. Discord can take a minute to show them.';
    case 'import_roles': {
      await refreshGuildCache(guild, ws.id);
      const n = await copyDiscordRoles(guild, ws);
      return `Copied ${n.roles} ${n.roles === 1 ? 'role' : 'roles'} and ${n.people} ${n.people === 1 ? 'person' : 'people'} from Discord.${n.gone ? ` ${n.gone} no longer in Discord.` : ''}`;
    }
    case 'workspace_roles': {
      const summary = await buildWorkspaceRoles(guild, ws, { remove: job.payload?.remove ?? [] });
      await refreshGuildCache(guild, ws.id);
      return `${summary} Checked ${await syncAll(guild, ws)} members.`;
    }
    case 'rank_roles': {
      const summary = await buildRankRoles(guild, ws, { reuse: job.payload?.reuse !== false });
      // Re-read the workspace (role sync may have just been switched on), then give everyone their roles.
      const { data: fresh } = await db.from('workspaces').select('*').eq('id', ws.id).single();
      const n = await syncAll(guild, fresh ?? ws);
      return `${summary} Synced ${n} members.`;
    }
    default:
      throw new Error(`Unknown job ${job.kind}`);
  }
}

// ------------------------------------------------------------- workspaces' own bots

async function syncCustomBots() {
  if (!process.env.MANTRA_TOKEN_KEY) return; // custom bots are off without the shared key
  const { data: rows } = await db
    .from('bot_tokens')
    .select('workspace_id, token_cipher, updated_at, workspace:workspaces(discord_server_id, suspended_at, plan)')
    .neq('status', 'off');
  const wanted = new Map((rows ?? []).filter((r) => r.workspace && !r.workspace.suspended_at).map((r) => [r.workspace_id, r]));
  const linked = new Map(); // workspaceId -> its server, when the link is real
  for (const [wsId, r] of wanted) {
    const guildId = r.workspace.discord_server_id;
    if (await ownsServer(wsId, guildId)) linked.set(wsId, guildId);
  }
  // A server that was unlinked or moved goes back to the main bot.
  for (const [g, w] of customGuilds) if (linked.get(w) !== g) customGuilds.delete(g);

  // Stop bots that were removed, suspended, or changed.
  for (const [wsId, client] of customBots) {
    const row = wanted.get(wsId);
    if (!row || row.updated_at !== client.loadedAt) {
      client.destroy();
      customBots.delete(wsId);
      for (const [g, w] of customGuilds) if (w === wsId) customGuilds.delete(g);
    }
  }
  // Start new ones.
  for (const [wsId, row] of wanted) {
    if (linked.has(wsId)) customGuilds.set(linked.get(wsId), wsId);
    if (customBots.has(wsId)) continue;
    try {
      const client = createBot({ token: decryptToken(row.token_cipher), workspaceId: wsId });
      client.loadedAt = row.updated_at;
      customBots.set(wsId, client);
      await client.login(decryptToken(row.token_cipher));
    } catch (err) {
      customBots.delete(wsId);
      if (linked.has(wsId)) customGuilds.delete(linked.get(wsId));
      const message = /TOKEN_INVALID|invalid token/i.test(String(err)) ? 'Discord rejected the token. Paste a new one.' : 'The bot could not start. Check its intents and try again.';
      await db.from('bot_tokens').update({ status: 'error', status_message: message }).eq('workspace_id', wsId);
    }
  }
}

// ------------------------------------------------------------------------------ start

const main = createBot({ token });
main.once(Events.ClientReady, async () => {
  startMessageFlush();
  startPlanRefresh();
  startAutomations(clientFor);
  startAdonisLogs(clientFor);
  startInterviews(clientFor).catch((e) => console.error('interviews', e.message));
  startAgreements(main);
  startPush().catch((e) => console.error('Push:', e.message));
  const dbProblem = await checkDatabase().catch((e) => String(e));
  console.log(dbProblem ? `Database: NOT CONNECTED. ${dbProblem}` : 'Database: connected');
  const missing = dbProblem ? [] : await missingTables().catch(() => []);
  if (missing.length) console.log(`Database: missing ${missing.join(', ')}. Run docs/database.sql in the Supabase SQL editor.`);
  setInterval(runJobs, 5000);
  setTimeout(followAllRoles, 20_000);
  setInterval(followAllRoles, 30 * 60_000);
  // Heartbeat so the website's admin Configure tab can show the bot is running.
  const beat = () => db.from('site_settings').update({ bot_last_seen: new Date().toISOString() }).eq('id', 1).then(() => {}, () => {});
  beat();
  setInterval(beat, 60_000);
  syncCustomBots().catch((e) => console.error('custom bots', e));
  setInterval(() => syncCustomBots().catch((e) => console.error('custom bots', e)), 60_000);
});

process.on('unhandledRejection', (e) => console.error('unhandled', e));
main.login(token);
