import { ButtonBuilder, ButtonStyle } from 'discord.js';
import { db } from './db.js';
import { Color, card, msg } from './ui.js';

// The Mantra team agreement. People sign it on the website; the bot tells them it's waiting,
// reminds them when an admin asks for that, and confirms when it's signed.

function messageFor(row) {
  const site = process.env.MANTRA_URL?.replace(/\/$/, '');
  const url = site?.startsWith('https://') ? `${site}/agreement` : null;
  const open = (label) => (url ? [new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url)] : []);
  if (row.tell === 'signed') {
    return card({
      eyebrow: 'Mantra team',
      title: 'Your agreement is signed',
      size: 'lg',
      color: Color.good,
      body: `Thank you, and welcome to the team. You can start as **${row.role}** now.`,
      details: [
        ['Signed as', row.signed_name],
        ['Date', row.answered_at && `<t:${Math.floor(Date.parse(row.answered_at) / 1000)}:D>`],
      ],
      buttons: open('See my signed copy'),
    });
  }
  return card({
    eyebrow: 'Mantra team',
    title: row.tell === 'remind' ? 'Your agreement is still waiting' : 'Sign your team agreement',
    size: 'lg',
    body: [
      `You have to sign this document before you can work at Mantra as **${row.role}**.`,
      'It covers what you do, how we treat people, private information, your account and how you can leave. It is volunteer work: **there are no payments right now.**',
      url ? 'Read all of it, then sign at the bottom of the page.' : 'Open Mantra, go to your dashboard and press "Read and sign".',
    ].join('\n\n'),
    buttons: open('Read and sign'),
  });
}

let busy = false;
export async function runAgreements(client) {
  if (busy) return;
  busy = true;
  try {
    const { data: rows, error } = await db.from('team_agreements').select('id, tell').not('tell', 'is', null).order('created_at').limit(10);
    if (error || !rows.length) return; // an error here means the v21 database update hasn't run yet
    for (const seen of rows) {
      // Take it off the list first, so nobody ever gets the same message twice.
      const { data: got } = await db.from('team_agreements').update({ tell: null }).eq('id', seen.id).eq('tell', seen.tell).select('*');
      const row = got?.[0];
      if (!row?.discord_id) continue;
      const sent = await client.users
        .fetch(row.discord_id)
        .then((u) => u.send(msg(messageFor({ ...row, tell: seen.tell }))))
        .then(() => true, (e) => (console.error('agreement message', e.message), false));
      await db.from('team_agreements').update({ dm_state: sent ? 'sent' : 'closed' }).eq('id', row.id);
    }
  } finally {
    busy = false;
  }
}

export function startAgreements(client) {
  const run = () => runAgreements(client).catch((e) => console.error('agreements', e.message));
  run();
  setInterval(run, 6000);
}
