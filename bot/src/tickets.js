import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { db } from './db.js';

// Tickets are private threads in the workspace's support channel. Messages are copied to
// the dashboard, and dashboard replies are posted back into the thread.

const threadToTicket = new Map(); // threadId -> { id, workspace_id, support_role_id }

const closeRow = () =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket:close').setStyle(ButtonStyle.Secondary).setLabel('Close ticket'),
  );

export async function openTicket(interaction, ws, subject, category) {
  const channel = interaction.guild.channels.cache.get(ws.support_channel_id ?? '');
  if (!channel || channel.type !== ChannelType.GuildText) {
    throw new Error('Tickets aren\'t set up yet. An admin needs to pick a ticket channel on the Bot page.');
  }
  const { data: ticket, error } = await db
    .from('tickets')
    .insert({
      workspace_id: ws.id,
      subject,
      category,
      opener_name: interaction.user.globalName ?? interaction.user.username,
      opener_discord_id: interaction.user.id,
      opener_avatar_url: interaction.user.displayAvatarURL({ size: 128 }),
    })
    .select()
    .single();
  if (error) throw error;

  const thread = await channel.threads.create({
    name: `ticket-${ticket.number}-${interaction.user.username}`.slice(0, 90),
    type: ChannelType.PrivateThread,
    invitable: false,
    reason: `Ticket #${ticket.number}`,
  });
  await thread.members.add(interaction.user.id);
  await db.from('tickets').update({ discord_thread_id: thread.id }).eq('id', ticket.id);
  threadToTicket.set(thread.id, { id: ticket.id, workspace_id: ws.id, support_role_id: ws.support_role_id });

  const intro = new EmbedBuilder()
    .setColor(0x2f6b45)
    .setTitle(`#${ticket.number} · ${subject}`)
    .setDescription(`Thanks <@${interaction.user.id}>. Tell us what's going on and someone from the team will reply here.`)
    .setFooter({ text: `Category: ${category}` });
  // Mentioning the support role adds that team to the private thread.
  await thread.send({
    content: ws.support_role_id ? `<@&${ws.support_role_id}>` : undefined,
    embeds: [intro],
    components: [closeRow()],
    allowedMentions: { roles: ws.support_role_id ? [ws.support_role_id] : [] },
  });
  return thread;
}

async function ticketForThread(threadId) {
  if (threadToTicket.has(threadId)) return threadToTicket.get(threadId);
  const { data } = await db
    .from('tickets')
    .select('id, workspace_id, workspace:workspaces(support_role_id)')
    .eq('discord_thread_id', threadId)
    .maybeSingle();
  const value = data ? { id: data.id, workspace_id: data.workspace_id, support_role_id: data.workspace?.support_role_id ?? null } : null;
  threadToTicket.set(threadId, value);
  return value;
}

/** Copies messages written in a ticket thread to the dashboard. */
export async function mirrorMessage(message) {
  if (message.author.bot || !message.channel.isThread()) return;
  const t = await ticketForThread(message.channel.id);
  if (!t) return;
  const staff =
    !!(t.support_role_id && message.member?.roles.cache.has(t.support_role_id)) ||
    !!message.member?.permissions.has(PermissionFlagsBits.ManageMessages);
  const content = [message.content, ...message.attachments.map((a) => a.url)].filter(Boolean).join('\n').slice(0, 4000);
  if (!content) return;
  await db.from('ticket_messages').insert({
    workspace_id: t.workspace_id,
    ticket_id: t.id,
    author_name: message.member?.displayName ?? message.author.username,
    author_discord_id: message.author.id,
    author_avatar_url: (message.member ?? message.author).displayAvatarURL({ size: 128 }),
    from_staff: staff,
    source: 'discord',
    content,
    delivered_at: new Date().toISOString(),
  });
  await db
    .from('tickets')
    .update({ status: staff ? 'answered' : 'open', updated_at: new Date().toISOString() })
    .eq('id', t.id)
    .neq('status', 'closed');
}

export async function closeFromButton(interaction) {
  const t = await ticketForThread(interaction.channelId);
  if (!t) return interaction.reply({ content: 'This isn\'t a ticket thread.', flags: MessageFlags.Ephemeral });
  await db
    .from('tickets')
    .update({ status: 'closed', closed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', t.id);
  await interaction.reply({ content: `Ticket closed by <@${interaction.user.id}>.` });
  // The poller archives and locks the thread.
}

/** Runs on a timer: posts dashboard replies and archives/unarchives threads to match the dashboard. */
export async function syncTickets(client) {
  const { data: pending } = await db
    .from('ticket_messages')
    .select('id, content, author_name, ticket:tickets(discord_thread_id, number)')
    .eq('source', 'dashboard')
    .is('delivered_at', null)
    .order('created_at')
    .limit(25);
  for (const m of pending ?? []) {
    const thread = m.ticket?.discord_thread_id ? await client.channels.fetch(m.ticket.discord_thread_id).catch(() => null) : null;
    if (!thread) continue; // another bot instance, or the thread is gone
    if (thread.archived) await thread.setArchived(false).catch(() => {});
    const e = new EmbedBuilder().setColor(0x2f6b45).setAuthor({ name: `${m.author_name} · staff` }).setDescription(m.content);
    await thread.send({ embeds: [e] });
    await db.from('ticket_messages').update({ delivered_at: new Date().toISOString() }).eq('id', m.id);
  }

  const { data: closing } = await db
    .from('tickets')
    .select('id, discord_thread_id, status, discord_closed')
    .or('and(status.eq.closed,discord_closed.eq.false),and(status.neq.closed,discord_closed.eq.true)')
    .not('discord_thread_id', 'is', null)
    .limit(25);
  for (const t of closing ?? []) {
    const thread = await client.channels.fetch(t.discord_thread_id).catch(() => null);
    if (!thread) continue;
    if (t.status === 'closed') {
      await thread.send('This ticket is closed. Open a new one with /ticket if you need anything else.').catch(() => {});
      await thread.setLocked(true).catch(() => {});
      await thread.setArchived(true).catch(() => {});
      await db.from('tickets').update({ discord_closed: true }).eq('id', t.id);
    } else {
      await thread.setArchived(false).catch(() => {});
      await thread.setLocked(false).catch(() => {});
      await thread.send({ content: 'This ticket was reopened.', components: [closeRow()] }).catch(() => {});
      await db.from('tickets').update({ discord_closed: false }).eq('id', t.id);
    }
  }
}
