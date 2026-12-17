import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { db, forgetGuild, roleBinds, verifiedAccount, workspaceForGuild } from './db.js';
import { groupRank, headshot, userById, userByName, verificationPhrase } from './roblox.js';
import { logTo, refreshGuildCache, syncMember } from './sync.js';
import { applyCase, logCase, notifyMember } from './moderation.js';

const SITE = (process.env.MANTRA_URL ?? '').replace(/\/$/, '');
const ephemeral = MessageFlags.Ephemeral;
const embed = (title, description, color = 0xffffff) => new EmbedBuilder().setColor(color).setTitle(title).setDescription(description ?? null);
/** Always a full GuildMember (interaction members can be partial API objects). */
const memberOf = (i, id = i.user.id) => i.guild.members.fetch(id);
const fail = (text) => ({ embeds: [embed('Something went wrong', text, 0xf87171)], flags: ephemeral });

export const definitions = [
  new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Link this server to your Mantra workspace')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((o) => o.setName('code').setDescription('The link code from your workspace Bot page').setRequired(true)),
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
    .setDescription('Manage Roblox rank → Discord role binds')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) =>
      s
        .setName('add')
        .setDescription('Give a role to a range of group ranks')
        .addRoleOption((o) => o.setName('role').setDescription('Discord role').setRequired(true))
        .addIntegerOption((o) => o.setName('min_rank').setDescription('Lowest rank (0–255)').setMinValue(0).setMaxValue(255).setRequired(true))
        .addIntegerOption((o) => o.setName('max_rank').setDescription('Highest rank (defaults to min)').setMinValue(0).setMaxValue(255)),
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
    .setDescription('In-game time over the last 7 days')
    .addUserOption((o) => o.setName('member').setDescription('Someone else (defaults to you)')),
  new SlashCommandBuilder()
    .setName('announce')
    .setDescription('Post an announcement here and on the dashboard')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((o) => o.setName('title').setDescription('Title').setRequired(true).setMaxLength(120))
    .addStringOption((o) => o.setName('message').setDescription('What you want to say').setRequired(true).setMaxLength(2000)),
  ...modCommands(),
  new SlashCommandBuilder()
    .setName('history')
    .setDescription("See someone's moderation record")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('member').setDescription('Who to look up').setRequired(true)),
].map((c) => c.setDMPermission(false).toJSON());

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
      .addIntegerOption((o) => o.setName('minutes').setDescription('How long (max 40320 = 28 days)').setMinValue(1).setMaxValue(40320).setRequired(true))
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
  const ws = await workspaceForGuild(interaction.guildId);
  if (!ws) {
    await interaction.reply(fail('This server is not linked to Mantra yet. An admin can run `/setup` with the code from the dashboard.'));
    return null;
  }
  if (ws.suspended_at) {
    await interaction.reply(fail('This workspace is suspended by Mantra moderators, so the bot is paused here.'));
    return null;
  }
  return ws;
}

// ---------------------------------------------------------------------------------- handlers

const handlers = {
  async setup(i) {
    const code = i.options.getString('code', true).trim().toUpperCase();
    const { data: ws } = await db.from('workspaces').select('*').eq('link_code', code).maybeSingle();
    if (!ws) return i.reply(fail('That code does not match any workspace. Copy it again from the Bot page.'));
    const { data: other } = await db.from('workspaces').select('id, name').eq('discord_server_id', i.guildId).not('bot_connected_at', 'is', null).neq('id', ws.id).maybeSingle();
    if (other) await db.from('workspaces').update({ bot_connected_at: null }).eq('id', other.id);
    await db.from('workspaces').update({ discord_server_id: i.guildId, bot_connected_at: new Date().toISOString() }).eq('id', ws.id);
    forgetGuild(i.guildId);
    await refreshGuildCache(i.guild, ws.id);
    return i.reply({
      embeds: [
        embed('Connected to Mantra', `This server is now linked to **${ws.name}**${ws.roblox_group_name ? ` (${ws.roblox_group_name})` : ''}.\n\nNext: set up verification and role binds on the dashboard.`, 0x4ade80),
      ],
      flags: ephemeral,
    });
  },

  async verify(i) {
    const existing = await verifiedAccount(i.user.id);
    const buttons = [];
    if (SITE) buttons.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`${SITE}/verify`).setLabel('Verify on the website'));
    buttons.push(new ButtonBuilder().setStyle(ButtonStyle.Secondary).setCustomId('verify:code').setLabel('Verify with a code'));
    if (existing) {
      const ws = await workspaceForGuild(i.guildId);
      if (ws) {
        await i.deferReply({ flags: ephemeral });
        const r = await syncMember(await memberOf(i), ws);
        return i.editReply({ embeds: [embed(`Welcome back, ${existing.roblox_username}`, describeSync(r), 0x4ade80)], components: [new ActionRowBuilder().addComponents(buttons.at(-1).setLabel('Switch account'))] });
      }
      return i.reply({ embeds: [embed('Already verified', `You are linked to **${existing.roblox_username}**.`)], flags: ephemeral });
    }
    return i.reply({
      embeds: [embed('Verify your Roblox account', 'Link once and every Mantra server will know who you are.\n\n**Website**: sign in with Discord and Roblox.\n**Code**: paste a short phrase into your Roblox profile.')],
      components: [new ActionRowBuilder().addComponents(buttons)],
      flags: ephemeral,
    });
  },

  async update(i) {
    const ws = await requireWorkspace(i);
    if (!ws) return;
    const target = await memberOf(i, i.options.getUser('member')?.id ?? i.user.id);
    if (target.id !== i.user.id && !i.memberPermissions.has(PermissionFlagsBits.ManageRoles))
      return i.reply(fail('You need Manage Roles to update someone else.'));
    await i.deferReply({ flags: target.id === i.user.id ? ephemeral : undefined });
    const r = await syncMember(target, ws);
    if (r.verified && (r.added.length || r.removed.length)) await logTo(i.guild, ws, `Updated <@${target.id}> · ${describeSync(r)}`);
    return i.editReply({ embeds: [embed(r.verified ? 'Roles updated' : 'Not verified', r.verified ? describeSync(r) : `<@${target.id}> needs to run \`/verify\` first.`, r.verified ? 0x4ade80 : 0xfbbf24)] });
  },

  async getinfo(i) {
    const user = i.options.getUser('member') ?? i.user;
    const acc = await verifiedAccount(user.id);
    if (!acc) return i.reply({ embeds: [embed('Not verified', `<@${user.id}> has not linked a Roblox account.`)], flags: ephemeral });
    await i.deferReply();
    const ws = await workspaceForGuild(i.guildId);
    const [profile, rank, image] = await Promise.all([
      userById(acc.roblox_user_id).catch(() => null),
      ws?.roblox_group_id ? groupRank(acc.roblox_user_id, ws.roblox_group_id).catch(() => null) : null,
      headshot(acc.roblox_user_id),
    ]);
    const e = embed(profile?.displayName ?? acc.roblox_username, profile?.description?.slice(0, 200) || null)
      .setURL(`https://www.roblox.com/users/${acc.roblox_user_id}/profile`)
      .addFields(
        { name: 'Username', value: `@${profile?.name ?? acc.roblox_username}`, inline: true },
        { name: 'User ID', value: String(acc.roblox_user_id), inline: true },
        ...(rank ? [{ name: 'Group rank', value: `${rank.name} (${rank.rank})`, inline: true }] : []),
        ...(profile?.created ? [{ name: 'Joined Roblox', value: `<t:${Math.floor(new Date(profile.created).getTime() / 1000)}:D>`, inline: true }] : []),
      )
      .setFooter({ text: `Verified via ${acc.method}` });
    if (image) e.setThumbnail(image);
    return i.editReply({ embeds: [e] });
  },

  async bind(i) {
    const ws = await requireWorkspace(i);
    if (!ws) return;
    const sub = i.options.getSubcommand();
    if (sub === 'list') {
      const binds = await roleBinds(ws.id);
      const lines = binds.sort((a, b) => a.min_rank - b.min_rank).map((b) => `\`${b.min_rank === b.max_rank ? b.min_rank : `${b.min_rank}–${b.max_rank}`}\` → <@&${b.discord_role_id}>`);
      return i.reply({ embeds: [embed('Role binds', lines.join('\n') || 'No binds yet. Add one with `/bind add`.')], flags: ephemeral });
    }
    const role = i.options.getRole('role', true);
    if (sub === 'remove') {
      await db.from('role_binds').delete().eq('workspace_id', ws.id).eq('discord_role_id', role.id);
      return i.reply({ embeds: [embed('Bind removed', `<@&${role.id}> is no longer bound.`)], flags: ephemeral });
    }
    const min = i.options.getInteger('min_rank', true);
    const max = i.options.getInteger('max_rank') ?? min;
    await db.from('role_binds').insert({ workspace_id: ws.id, min_rank: Math.min(min, max), max_rank: Math.max(min, max), discord_role_id: role.id, discord_role_name: role.name });
    return i.reply({ embeds: [embed('Bind added', `Ranks \`${Math.min(min, max)}–${Math.max(min, max)}\` now get <@&${role.id}>.`, 0x4ade80)], flags: ephemeral });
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
    if (!data?.length) return i.reply({ embeds: [embed('No upcoming sessions', 'Nothing is scheduled right now.')], flags: ephemeral });
    const lines = data.map((s) => `**${s.title}** · ${s.kind}\n<t:${Math.floor(new Date(s.starts_at).getTime() / 1000)}:F> · hosted by ${s.host_name ?? 'TBA'}`);
    return i.reply({ embeds: [embed(`Upcoming at ${ws.name}`, lines.join('\n\n'))] });
  },

  async loa(i) {
    const ws = await requireWorkspace(i);
    if (!ws) return;
    const acc = await verifiedAccount(i.user.id);
    if (!acc) return i.reply(fail('Run `/verify` first so your team knows who you are.'));
    const from = i.options.getString('from', true);
    const until = i.options.getString('until', true);
    const valid = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
    if (!valid(from) || !valid(until) || until < from) return i.reply(fail('Use dates like 2026-12-24, with the end on or after the start.'));
    await db.from('notices').insert({ workspace_id: ws.id, member_name: acc.roblox_username, reason: i.options.getString('reason', true), starts_on: from, ends_on: until, status: 'pending', created_by: acc.user_id ?? null });
    await logTo(i.guild, ws, `<@${i.user.id}> (${acc.roblox_username}) requested leave ${from} → ${until}.`);
    return i.reply({ embeds: [embed('Notice submitted', `Your leave from **${from}** to **${until}** is waiting for a manager.`, 0x4ade80)], flags: ephemeral });
  },

  async activity(i) {
    const ws = await requireWorkspace(i);
    if (!ws) return;
    const user = i.options.getUser('member') ?? i.user;
    const acc = await verifiedAccount(user.id);
    if (!acc) return i.reply(fail(`<@${user.id}> hasn't linked a Roblox account yet. They can run /verify.`));
    const since = new Date(Date.now() - 7 * 86400000).toISOString();
    const { data } = await db
      .from('activity_logs')
      .select('minutes')
      .eq('workspace_id', ws.id)
      .eq('roblox_user_id', acc.roblox_user_id)
      .gte('started_at', since);
    const minutes = (data ?? []).reduce((n, r) => n + r.minutes, 0);
    const quota = ws.activity_quota_minutes ?? 0;
    const fmt = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);
    const met = quota === 0 || minutes >= quota;
    return i.reply({
      embeds: [
        embed(
          `${acc.roblox_username} · last 7 days`,
          `**${fmt(minutes)}** in game across ${(data ?? []).length} sessions.\n${quota ? `Weekly quota: ${fmt(quota)} · ${met ? 'met' : `${fmt(quota - minutes)} to go`}` : 'No weekly quota set.'}`,
          met ? 0x2f6b45 : 0xc98a46,
        ),
      ],
      flags: user.id === i.user.id ? ephemeral : undefined,
    });
  },

  async announce(i) {
    const ws = await requireWorkspace(i);
    if (!ws) return;
    const channel = i.guild.channels.cache.get(ws.announce_channel_id ?? '');
    if (!channel?.isTextBased()) return i.reply(fail('Pick an announcement channel on the dashboard Bot page first.'));
    const title = i.options.getString('title', true);
    const body = i.options.getString('message', true);
    await i.deferReply({ flags: ephemeral });
    const name = i.member?.displayName ?? i.user.username;
    const { data: a } = await db
      .from('announcements')
      .insert({ workspace_id: ws.id, title, body, author_name: name, author_avatar_url: i.user.displayAvatarURL({ size: 128 }), posted_to_discord: true, author_id: null })
      .select('id')
      .single();
    const e = new EmbedBuilder().setColor(0x2f6b45).setTitle(title).setDescription(body).setFooter({ text: `Posted by ${name}` }).setTimestamp();
    await channel.send({ embeds: [e], allowedMentions: { parse: [] } });
    return i.editReply({ embeds: [embed('Posted', `In <#${channel.id}>${a ? ' and on the dashboard' : ''}.`, 0x2f6b45)] });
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
    const lines = (data ?? []).map((c) => `\`#${c.number}\` **${c.kind.replace('_', ' ')}** · <t:${Math.floor(Date.parse(c.created_at) / 1000)}:R> · ${c.reason.slice(0, 80)}`);
    return i.reply({ embeds: [embed(`Record for ${user.username}`, lines.join('\n') || 'Clean record. Nothing logged.')], flags: ephemeral });
  },

};

/** Shared logic for /warn, /timeout, /kick, /ban and /unban. */
async function moderate(i, kind) {
  const ws = await requireWorkspace(i);
  if (!ws) return;
  const reason = i.options.getString('reason', true);
  let target;
  if (kind === 'unban') {
    const id = i.options.getString('user_id', true).trim();
    if (!/^\d{17,20}$/.test(id)) return i.reply(fail('That doesn\'t look like a Discord user ID.'));
    target = { id, username: id };
  } else {
    target = i.options.getUser('member', true);
    if (target.id === i.user.id) return i.reply(fail("You can't do that to yourself."));
    const m = await i.guild.members.fetch(target.id).catch(() => null);
    const me = await memberOf(i);
    if (m && m.roles.highest.position >= me.roles.highest.position && i.guild.ownerId !== i.user.id) {
      return i.reply(fail('They have the same or a higher role than you.'));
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
  await logTo(i.guild, ws, `Case #${c.number} · **${kind}** <@${target.id}> by <@${i.user.id}> · ${reason}`);
  return i.editReply({ embeds: [embed(`Case #${c.number} · ${kind}`, `<@${target.id}>: ${reason}\n${result}`, 0x141712)] });
}

function describeSync(r) {
  const parts = [];
  if (r.rank) parts.push(`Rank **${r.rank.name}** (${r.rank.rank})`);
  if (r.added?.length) parts.push(`Added ${r.added.map((id) => `<@&${id}>`).join(' ')}`);
  if (r.removed?.length) parts.push(`Removed ${r.removed.map((id) => `<@&${id}>`).join(' ')}`);
  if (r.nick) parts.push(`Nickname **${r.nick}**`);
  return parts.join('\n') || 'Everything is already up to date.';
}

// ------------------------------------------------------------------ code-based verification

const pending = new Map(); // discordId -> { userId, name, phrase, expires }

async function handleComponent(i) {
  if (i.customId === 'verify:code') {
    const modal = new ModalBuilder()
      .setCustomId('verify:username')
      .setTitle('Verify with a code')
      .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('username').setLabel('Your Roblox username').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(20)));
    return i.showModal(modal);
  }
  if (i.customId === 'verify:username') {
    const name = i.fields.getTextInputValue('username').trim();
    const user = await userByName(name).catch(() => null);
    if (!user) return i.reply(fail(`No Roblox user called **${name}**.`));
    const phrase = verificationPhrase();
    pending.set(i.user.id, { userId: user.id, name: user.name, phrase, expires: Date.now() + 15 * 60_000 });
    return i.reply({
      embeds: [embed(`Almost there, ${user.name}`, `1. Open your Roblox profile and edit your **About**.\n2. Paste this phrase anywhere in it:\n\`\`\`${phrase}\`\`\`3. Save, then press **Done**. You can remove the phrase afterwards.`)],
      components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('verify:check').setStyle(ButtonStyle.Success).setLabel('Done'))],
      flags: ephemeral,
    });
  }
  if (i.customId === 'verify:check') {
    const p = pending.get(i.user.id);
    if (!p || p.expires < Date.now()) return i.reply(fail('That code expired. Run `/verify` again.'));
    await i.deferUpdate();
    const profile = await userById(p.userId).catch(() => null);
    if (!profile?.description?.includes(p.phrase))
      return i.followUp({ ...fail("We couldn't find the phrase in your About yet. Roblox can take a minute to update; try **Done** again."), flags: ephemeral });
    pending.delete(i.user.id);
    await db.from('verified_accounts').upsert({ discord_id: i.user.id, roblox_user_id: p.userId, roblox_username: p.name, method: 'code', verified_at: new Date().toISOString() });
    const ws = await workspaceForGuild(i.guildId);
    const r = ws ? await syncMember(await memberOf(i), ws) : null;
    if (ws) await logTo(i.guild, ws, `<@${i.user.id}> verified as **${p.name}**.`);
    return i.editReply({ embeds: [embed(`Verified as ${p.name}`, r ? describeSync(r) : 'You are all set.', 0x4ade80)], components: [] });
  }
}

export async function handleInteraction(i) {
  try {
    if (i.isChatInputCommand()) return await handlers[i.commandName]?.(i);
    if (i.isButton() || i.isModalSubmit()) return await handleComponent(i);
  } catch (err) {
    console.error(`[${i.commandName ?? i.customId}]`, err);
    const reply = fail('That did not work. Check that Mantra has the Manage Roles permission and that its role is above the roles it manages.');
    if (i.deferred || i.replied) await i.editReply(reply).catch(() => {});
    else await i.reply(reply).catch(() => {});
  }
}

