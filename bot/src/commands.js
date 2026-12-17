import { ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { pointsFor } from './messages.js';
import { db, forgetGuild, roleBinds, verifiedAccount, workspaceForGuild } from './db.js';
import { groupRank, headshot, userById } from './roblox.js';
import { logTo, refreshGuildCache, syncMember } from './sync.js';
import { applyCase, logCase, notifyMember } from './moderation.js';
import { card, Color, msg, problem, problemCard } from './ui.js';

const SITE = (process.env.MANTRA_URL ?? '').replace(/\/$/, '');
const ephemeral = MessageFlags.Ephemeral;
/** Always a full GuildMember (interaction members can be partial API objects). */
const memberOf = (i, id = i.user.id) => i.guild.members.fetch(id);
const ts = (iso, style = 'F') => `<t:${Math.floor(Date.parse(iso) / 1000)}:${style}>`;
const fmtMinutes = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);

export const definitions = [
  new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Link this server to your Mantra workspace')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((o) => o.setName('code').setDescription('The link code (main server) or department code from your workspace Bot page').setRequired(true)),
  new SlashCommandBuilder().setName('verify').setDescription('Link your Roblox account'),
  new SlashCommandBuilder()
    .setName('update')
    .setDescription('Refresh roles and nickname from your Roblox rank')
    .addUserOption((o) => o.setName('member').setDescription('Someone else (needs Manage Roles)')),
  new SlashCommandBuilder()
    .setName('getinfo')
    .setDescription("Show a member's linked Roblox account")
    .addUserOption((o) => o.setName('member').setDescription('Who to look up')),
  new SlashCommandBuilder()
    .setName('bind')
    .setDescription('Manage Roblox rank to Discord role binds')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) =>
      s
        .setName('add')
        .setDescription('Give a role to a range of group ranks')
        .addRoleOption((o) => o.setName('role').setDescription('Discord role').setRequired(true))
        .addIntegerOption((o) => o.setName('min_rank').setDescription('Lowest rank (0 to 255)').setMinValue(0).setMaxValue(255).setRequired(true))
        .addIntegerOption((o) => o.setName('max_rank').setDescription('Highest rank (defaults to the lowest)').setMinValue(0).setMaxValue(255)),
    )
    .addSubcommand((s) =>
      s.setName('remove').setDescription('Remove all binds for a role').addRoleOption((o) => o.setName('role').setDescription('Discord role').setRequired(true)),
    )
    .addSubcommand((s) => s.setName('list').setDescription('List binds')),
  new SlashCommandBuilder().setName('sessions').setDescription('Show upcoming sessions'),
  new SlashCommandBuilder()
    .setName('loa')
    .setDescription('Request a leave of absence')
    .addStringOption((o) => o.setName('from').setDescription('Start date, YYYY-MM-DD').setRequired(true))
    .addStringOption((o) => o.setName('until').setDescription('End date, YYYY-MM-DD').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Why you will be away').setRequired(true).setMaxLength(500)),
  new SlashCommandBuilder()
    .setName('activity')
    .setDescription('Activity points over the last 7 days')
    .addUserOption((o) => o.setName('member').setDescription('Someone else (defaults to you)')),
  new SlashCommandBuilder()
    .setName('announce')
    .setDescription('Post an announcement here and on the dashboard')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((o) => o.setName('title').setDescription('Title').setRequired(true).setMaxLength(120))
    .addStringOption((o) => o.setName('message').setDescription('What you want to say').setRequired(true).setMaxLength(2000)),
].map((c) => c.setDMPermission(false).toJSON());

/**
 * Moderation commands are opt-in: workspace managers switch them on from the dashboard Bot page,
 * and they are registered only in that server.
 */
export const moderationDefinitions = [
  ...modCommands(),
  new SlashCommandBuilder()
    .setName('history')
    .setDescription("See someone's moderation record")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('member').setDescription('Who to look up').setRequired(true)),
].map((c) => c.setDMPermission(false).toJSON());
const MOD_NAMES = new Set(moderationDefinitions.map((d) => d.name));

/** Adds or removes the moderation commands in one server, following the workspace setting. */
export async function syncGuildCommands(guild, ws) {
  const want = !!ws?.moderation_commands_enabled;
  await guild.commands.set(want ? moderationDefinitions : []).catch(() => {});
}

function modCommands() {
  const reason = (o) => o.setName('reason').setDescription('Why').setRequired(true).setMaxLength(500);
  const member = (o) => o.setName('member').setDescription('Who').setRequired(true);
  return [
    new SlashCommandBuilder().setName('warn').setDescription('Warn someone').setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers).addUserOption(member).addStringOption(reason),
    new SlashCommandBuilder()
      .setName('timeout')
      .setDescription('Time someone out')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption(member)
      .addIntegerOption((o) => o.setName('minutes').setDescription('How long (up to 40320, which is 28 days)').setMinValue(1).setMaxValue(40320).setRequired(true))
      .addStringOption(reason),
    new SlashCommandBuilder().setName('kick').setDescription('Kick someone').setDefaultMemberPermissions(PermissionFlagsBits.KickMembers).addUserOption(member).addStringOption(reason),
    new SlashCommandBuilder().setName('ban').setDescription('Ban someone').setDefaultMemberPermissions(PermissionFlagsBits.BanMembers).addUserOption(member).addStringOption(reason),
    new SlashCommandBuilder()
      .setName('unban')
      .setDescription('Unban someone by their Discord ID')
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
      .addStringOption((o) => o.setName('user_id').setDescription('Their Discord user ID').setRequired(true))
      .addStringOption(reason),
  ];
}

async function requireWorkspace(interaction) {
  let ws;
  try {
    ws = await workspaceForGuild(interaction.guildId);
  } catch {
    await interaction.reply(problem("Mantra can't reach its database right now. Try again in a minute."));
    return null;
  }
  if (!ws) {
    await interaction.reply(problem('This server isn\'t linked to Mantra yet. An admin can run `/setup` with the code from the dashboard.'));
    return null;
  }
  if (ws.suspended_at) {
    await interaction.reply(problem('This workspace is suspended by Mantra moderators, so the bot is paused here.'));
    return null;
  }
  return ws;
}

function describeSync(r) {
  const details = [];
  if (r.rank) details.push(['Group rank', `${r.rank.name} (${r.rank.rank})`]);
  if (r.added?.length) details.push(['Roles added', r.added.map((id) => `<@&${id}>`).join(' ')]);
  if (r.removed?.length) details.push(['Roles removed', r.removed.map((id) => `<@&${id}>`).join(' ')]);
  if (r.nick) details.push(['Nickname', r.nick]);
  return details;
}

// ---------------------------------------------------------------------------------- handlers

const handlers = {
  async setup(i) {
    const code = i.options.getString('code', true).trim().toUpperCase();
    // Link code: the workspace's one main server. Department code: an extra department server.
    const byLink = await db.from('workspaces').select('*').eq('link_code', code).maybeSingle();
    const byDept = byLink.data ? { data: null, error: null } : await db.from('workspaces').select('*').eq('department_code', code).maybeSingle();
    if (byLink.error && byDept.error) return i.reply(problem("Mantra can't reach its database right now, so it can't check the code. The bot owner needs to fix the database key."));
    const ws = byLink.data ?? byDept.data;
    if (!ws) return i.reply(problem("That code doesn't match a workspace. Copy it again from the Bot page."));
    const asDepartment = !byLink.data;

    // A server belongs to one workspace at a time.
    const { data: existing } = await db.from('workspace_servers').select('workspace_id, kind').eq('guild_id', i.guildId).maybeSingle();
    if (existing && existing.workspace_id !== ws.id) {
      return i.reply(problem('This server is already linked to another workspace. Unlink it there first, from that workspace\'s Bot page.'));
    }
    const mainLinked = ws.discord_server_id && ws.bot_connected_at && ws.discord_server_id !== i.guildId;
    if (!asDepartment && mainLinked) {
      return i.reply(
        problem(`**${ws.name}** already has its Discord server. A workspace has one main server; add this one as a department with the department code from the Bot page.`),
      );
    }
    if (asDepartment && ws.discord_server_id === i.guildId) {
      return i.reply(problem("This is already the workspace's main server."));
    }
    if (asDepartment) {
      const { count } = await db.from('workspace_servers').select('guild_id', { count: 'exact', head: true }).eq('workspace_id', ws.id).eq('kind', 'department');
      if ((count ?? 0) >= 10 && existing?.kind !== 'department') return i.reply(problem('A workspace can have up to 10 department servers.'));
    }

    const row = {
      guild_id: i.guildId,
      workspace_id: ws.id,
      kind: asDepartment ? 'department' : 'main',
      name: i.guild.name,
      icon_url: i.guild.iconURL({ size: 128 }),
      member_count: i.guild.memberCount,
    };
    await db.from('workspace_servers').upsert(row, { onConflict: 'guild_id' });
    if (!asDepartment) {
      await db.from('workspaces').update({ discord_server_id: i.guildId, bot_connected_at: new Date().toISOString() }).eq('id', ws.id);
    }
    forgetGuild(i.guildId);
    await refreshGuildCache(i.guild, ws.id);
    await syncGuildCommands(i.guild, ws);
    return i.reply(
      msg(
        card({
          eyebrow: asDepartment ? 'Setup · Department' : 'Setup',
          title: asDepartment ? 'Department server linked' : 'Server linked',
          size: 'lg',
          color: Color.good,
          body: asDepartment
            ? `This server is now a department of **${ws.name}**. Members can verify here, and role binds you add with \`/bind\` in this server work here.`
            : `This server is now part of **${ws.name}**${ws.roblox_group_name ? ` (${ws.roblox_group_name})` : ''}.`,
          thumbnail: ws.icon_url ?? ws.roblox_group_icon,
          note: 'Next, set up verification and role binds on the dashboard Bot page.',
          buttons: SITE ? [new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`${SITE}/w/${ws.id}/bot`).setLabel('Open the Bot page')] : [],
        }),
        { ephemeral: true },
      ),
    );
  },

  async verify(i) {
    const existing = await verifiedAccount(i.user.id);
    const website = SITE
      ? new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`${SITE}/verify`).setLabel(existing ? 'Switch account' : 'Verify with Roblox')
      : null;
    if (existing) {
      const ws = await workspaceForGuild(i.guildId);
      if (ws) {
        await i.deferReply({ flags: ephemeral });
        const r = await syncMember(await memberOf(i), ws);
        const pic = await headshot(existing.roblox_user_id);
        return i.editReply(
          msg(
            card({
              eyebrow: 'Verification',
              title: `Welcome back, ${existing.roblox_username}`,
              color: Color.good,
              body: 'Your roles are up to date.',
              thumbnail: pic,
              details: describeSync(r),
              buttons: website ? [website] : [],
            }),
          ),
        );
      }
      return i.reply(msg(card({ eyebrow: 'Verification', title: 'Already verified', color: Color.good, body: `You're linked to **${existing.roblox_username}**.`, buttons: website ? [website] : [] }), { ephemeral: true }));
    }
    if (!website) return i.reply(problem('Verification isn\'t set up on this bot yet. Ask a server admin.'));
    return i.reply(
      msg(
        card({
          eyebrow: 'Verification',
          title: 'Verify your Roblox account',
          size: 'lg',
          body: 'Log in with Roblox and Discord on the Mantra website. It takes a few seconds and works in every server that uses Mantra. When you\'re done, run `/update` here to get your roles.',
          buttons: [website],
        }),
        { ephemeral: true },
      ),
    );
  },

  async update(i) {
    const ws = await requireWorkspace(i);
    if (!ws) return;
    const target = await memberOf(i, i.options.getUser('member')?.id ?? i.user.id);
    if (target.id !== i.user.id && !i.memberPermissions.has(PermissionFlagsBits.ManageRoles))
      return i.reply(problem('You need Manage Roles to update someone else.'));
    await i.deferReply({ flags: target.id === i.user.id ? ephemeral : undefined });
    const r = await syncMember(target, ws);
    if (r.verified && (r.added.length || r.removed.length)) await logTo(i.guild, ws, `Updated <@${target.id}>`, describeSync(r));
    if (!r.verified) {
      return i.editReply(msg(card({ eyebrow: 'Verification', title: 'Not verified yet', body: `<@${target.id}> needs to run \`/verify\` first.`, color: Color.warn })));
    }
    return i.editReply(msg(card({ eyebrow: 'Verification', title: 'Roles updated', body: `<@${target.id}>`, details: describeSync(r), color: Color.good })));
  },

  async getinfo(i) {
    const user = i.options.getUser('member') ?? i.user;
    const acc = await verifiedAccount(user.id);
    if (!acc) return i.reply(msg(card({ eyebrow: 'Roblox profile', title: 'Not verified', body: `<@${user.id}> hasn't linked a Roblox account.`, color: Color.warn }), { ephemeral: true }));
    await i.deferReply();
    const ws = await workspaceForGuild(i.guildId);
    const [profile, rank, image] = await Promise.all([
      userById(acc.roblox_user_id).catch(() => null),
      ws?.roblox_group_id ? groupRank(acc.roblox_user_id, ws.roblox_group_id).catch(() => null) : null,
      headshot(acc.roblox_user_id),
    ]);
    const details = [
      ['Username', `@${profile?.name ?? acc.roblox_username}`],
      ['User ID', String(acc.roblox_user_id)],
      ...(rank ? [['Group rank', `${rank.name} (${rank.rank})`]] : []),
      ...(profile?.created ? [['On Roblox since', ts(profile.created, 'D')]] : []),
    ];
    return i.editReply(
      msg(
        card({
          eyebrow: 'Roblox profile',
          title: profile?.displayName ?? acc.roblox_username,
          size: 'lg',
          footer: ws?.name,
          body: profile?.description?.slice(0, 200) || null,
          thumbnail: image,
          details,
          buttons: [new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`https://www.roblox.com/users/${acc.roblox_user_id}/profile`).setLabel('Roblox profile')],
        }),
      ),
    );
  },

  async bind(i) {
    const ws = await requireWorkspace(i);
    if (!ws) return;
    const sub = i.options.getSubcommand();
    if (sub === 'list') {
      const binds = await roleBinds(ws.id);
      const lines = binds
        .sort((a, b) => a.min_rank - b.min_rank)
        .map((b) => `\`${b.min_rank === b.max_rank ? b.min_rank : `${b.min_rank}-${b.max_rank}`}\` gets <@&${b.discord_role_id}>`);
      return i.reply(msg(card({ eyebrow: 'Rank roles', title: 'Role binds', body: lines.join('\n') || 'No binds yet. Add one with `/bind add`.' }), { ephemeral: true }));
    }
    const role = i.options.getRole('role', true);
    if (sub === 'remove') {
      await db.from('role_binds').delete().eq('workspace_id', ws.id).eq('discord_role_id', role.id);
      return i.reply(msg(card({ eyebrow: 'Rank roles', title: 'Bind removed', body: `<@&${role.id}> is no longer tied to a rank.` }), { ephemeral: true }));
    }
    const min = i.options.getInteger('min_rank', true);
    const max = i.options.getInteger('max_rank') ?? min;
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    await db.from('role_binds').insert({ workspace_id: ws.id, min_rank: lo, max_rank: hi, discord_role_id: role.id, discord_role_name: role.name });
    return i.reply(msg(card({ eyebrow: 'Rank roles', title: 'Bind added', color: Color.good, body: `Ranks \`${lo === hi ? lo : `${lo}-${hi}`}\` now get <@&${role.id}>.` }), { ephemeral: true }));
  },

  async sessions(i) {
    const ws = await requireWorkspace(i);
    if (!ws) return;
    const { data } = await db
      .from('sessions')
      .select('*')
      .eq('workspace_id', ws.id)
      .neq('status', 'cancelled')
      .gte('starts_at', new Date(Date.now() - 3600_000).toISOString())
      .order('starts_at')
      .limit(5);
    if (!data?.length) return i.reply(msg(card({ eyebrow: 'Sessions', title: 'Nothing scheduled', body: 'There are no upcoming sessions right now.' }), { ephemeral: true }));
    const body = data
      .map((s) => `**${s.title}** · ${s.kind}\n${ts(s.starts_at)} (${ts(s.starts_at, 'R')}) · hosted by ${s.host_name ?? 'TBA'}`)
      .join('\n\n');
    return i.reply(msg(card({ eyebrow: 'Sessions', title: `Coming up at ${ws.name}`, size: 'lg', body, thumbnail: ws.icon_url ?? ws.roblox_group_icon, footer: ws.name })));
  },

  async loa(i) {
    const ws = await requireWorkspace(i);
    if (!ws) return;
    const acc = await verifiedAccount(i.user.id);
    if (!acc) return i.reply(problem('Run `/verify` first so your team knows who you are.'));
    const from = i.options.getString('from', true);
    const until = i.options.getString('until', true);
    const valid = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
    if (!valid(from) || !valid(until) || until < from) return i.reply(problem('Use dates like 2026-12-24, with the end on or after the start.'));
    await db.from('notices').insert({ workspace_id: ws.id, member_name: acc.roblox_username, reason: i.options.getString('reason', true), starts_on: from, ends_on: until, status: 'pending', created_by: acc.user_id ?? null });
    await logTo(i.guild, ws, `<@${i.user.id}> asked for time off`, [['Dates', `${from} to ${until}`], ['Roblox', acc.roblox_username]]);
    return i.reply(
      msg(card({ eyebrow: 'Leave of absence', title: 'Leave requested', color: Color.warn, body: 'A manager will look at it on the dashboard.', details: [['Dates', `${from} to ${until}`]] }), { ephemeral: true }),
    );
  },

  async activity(i) {
    const ws = await requireWorkspace(i);
    if (!ws) return;
    const user = i.options.getUser('member') ?? i.user;
    const acc = await verifiedAccount(user.id);
    if (!acc) return i.reply(problem(`<@${user.id}> hasn't linked a Roblox account yet. They can run /verify.`));
    const a = await pointsFor(ws, acc.roblox_user_id, user.id);
    const quota = ws.quota_points ?? 0;
    const met = quota === 0 || a.points >= quota;
    const pic = await headshot(acc.roblox_user_id);
    const counts = { game: 'Time in game', discord: 'Messages in this server', both: 'Time in game and messages in this server' }[a.mode];
    return i.reply(
      msg(
        card({
          eyebrow: 'Activity',
          title: acc.roblox_username,
          size: 'lg',
          footer: ws.name,
          body: `${counts} over the last 7 days. A minute in game and a message are worth 3 points each, and messages count once a minute at most.`,
          color: met ? Color.good : Color.warn,
          thumbnail: pic,
          details: [
            ['Points', `${a.points.toLocaleString('en-US')}`],
            ...(a.mode !== 'discord' ? [['In game', `${fmtMinutes(a.minutes)} across ${a.sessions} sessions`]] : []),
            ...(a.mode !== 'game' ? [['Messages', `${a.messages.toLocaleString('en-US')} counted`]] : []),
            ['Weekly quota', quota ? `${quota.toLocaleString('en-US')} points · ${met ? 'met' : `${(quota - a.points).toLocaleString('en-US')} to go`}` : 'Not set'],
          ],
        }),
        { ephemeral: user.id === i.user.id },
      ),
    );
  },

  async announce(i) {
    const ws = await requireWorkspace(i);
    if (!ws) return;
    const channel = i.guild.channels.cache.get(ws.announce_channel_id ?? '');
    if (!channel?.isTextBased()) return i.reply(problem('Pick an announcement channel on the dashboard Bot page first.'));
    const title = i.options.getString('title', true);
    const body = i.options.getString('message', true);
    await i.deferReply({ flags: ephemeral });
    const name = i.member?.displayName ?? i.user.username;
    const { data: a } = await db
      .from('announcements')
      .insert({ workspace_id: ws.id, title, body, author_name: name, author_avatar_url: i.user.displayAvatarURL({ size: 128 }), posted_to_discord: true, author_id: null })
      .select('id')
      .single();
    await channel.send(msg(card({ eyebrow: 'Announcement', title, size: 'lg', body, thumbnail: ws.icon_url ?? ws.roblox_group_icon, footer: `Posted by ${name}`, time: true })));
    return i.editReply(msg(card({ eyebrow: 'Announcement', title: 'Posted', color: Color.good, body: `In <#${channel.id}>${a ? ' and on the dashboard' : ''}.` })));
  },

  warn: (i) => moderate(i, 'warn'),
  timeout: (i) => moderate(i, 'timeout'),
  kick: (i) => moderate(i, 'kick'),
  ban: (i) => moderate(i, 'ban'),
  unban: (i) => moderate(i, 'unban'),

  async history(i) {
    const ws = await requireWorkspace(i);
    if (!ws) return;
    const user = i.options.getUser('member', true);
    const { data } = await db
      .from('mod_cases')
      .select('number, kind, reason, created_at, moderator_name')
      .eq('workspace_id', ws.id)
      .eq('target_discord_id', user.id)
      .order('created_at', { ascending: false })
      .limit(10);
    const lines = (data ?? []).map((c) => `\`#${c.number}\` **${c.kind.replace('_', ' ')}** · ${ts(c.created_at, 'R')}\n${c.reason.slice(0, 120)}`);
    return i.reply(
      msg(
        card({
          title: `Record for ${user.username}`,
          body: lines.join('\n\n') || 'Nothing on record.',
          thumbnail: user.displayAvatarURL({ size: 128 }),
          color: lines.length ? Color.warn : Color.good,
        }),
        { ephemeral: true },
      ),
    );
  },
};

const verb = { warn: 'Warned', timeout: 'Timed out', kick: 'Kicked', ban: 'Banned', unban: 'Unbanned' };

/** Shared logic for /warn, /timeout, /kick, /ban and /unban. */
async function moderate(i, kind) {
  const ws = await requireWorkspace(i);
  if (!ws) return;
  const reason = i.options.getString('reason', true);
  let target;
  if (kind === 'unban') {
    const id = i.options.getString('user_id', true).trim();
    if (!/^\d{17,20}$/.test(id)) return i.reply(problem("That doesn't look like a Discord user ID."));
    target = { id, username: id };
  } else {
    target = i.options.getUser('member', true);
    if (target.id === i.user.id) return i.reply(problem("You can't do that to yourself."));
    const m = await i.guild.members.fetch(target.id).catch(() => null);
    const me = await memberOf(i);
    if (m && m.roles.highest.position >= me.roles.highest.position && i.guild.ownerId !== i.user.id) {
      return i.reply(problem('They have the same or a higher role than you.'));
    }
  }
  await i.deferReply();
  const account = await verifiedAccount(target.id);
  const c = await logCase(ws, {
    kind,
    target_name: target.globalName ?? target.username,
    target_discord_id: target.id,
    target_roblox_id: account?.roblox_user_id ?? null,
    reason,
    duration_minutes: kind === 'timeout' ? i.options.getInteger('minutes', true) : null,
    moderator_name: i.member?.displayName ?? i.user.username,
  });
  if (kind !== 'unban' && target.send) await notifyMember(target, ws, c);
  const result = await applyCase(i.guild, c);
  const details = [
    ['Reason', reason],
    ...(c.duration_minutes ? [['Length', fmtMinutes(c.duration_minutes)]] : []),
    ['Moderator', `<@${i.user.id}>`],
  ];
  await logTo(i.guild, ws, `Case #${c.number} · ${verb[kind]} <@${target.id}>`, details);
  return i.editReply(
    msg(
      card({
        title: `Case #${c.number}`,
        body: `${verb[kind]} <@${target.id}>. ${result}`,
        color: kind === 'unban' || kind === 'warn' ? Color.warn : Color.dark,
        thumbnail: target.displayAvatarURL?.({ size: 128 }) ?? null,
        details,
      }),
    ),
  );
}

export async function handleInteraction(i) {
  if (i.isChatInputCommand() && MOD_NAMES.has(i.commandName)) {
    const ws = await workspaceForGuild(i.guildId).catch(() => null);
    if (!ws?.moderation_commands_enabled)
      return i.reply(problem('Moderation commands are off in this server. A workspace manager can turn them on from the dashboard Bot page.'));
  }
  try {
    if (i.isChatInputCommand()) return await handlers[i.commandName]?.(i);
  } catch (err) {
    console.error(`[${i.commandName ?? i.customId}]`, err);
    const body = 'Check that Mantra has the Manage Roles permission and that its role is above the roles it manages.';
    if (i.deferred || i.replied) await i.editReply(msg(problemCard(body))).catch(() => {});
    else await i.reply(problem(body)).catch(() => {});
  }
}
