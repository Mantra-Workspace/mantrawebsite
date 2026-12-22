import webpush from 'web-push';
import { db } from './db.js';

// Push notifications. Every row in `notifications` (support replies, announcements, leave
// decisions, promotions, messages from Mantra) is sent to the person's phones and browsers
// once, if they turned notifications on and want that kind.

const PUBLIC = process.env.VAPID_PUBLIC_KEY;
const PRIVATE = process.env.VAPID_PRIVATE_KEY;
const SITE = (process.env.MANTRA_URL ?? 'https://mantra.bydeer.dev').replace(/\/$/, '');

/** Which setting on /settings controls each kind of notification. */
const PREF_FOR = {
  announcement: 'announcements',
  notice: 'workspace',
  action: 'workspace',
  picture: 'workspace',
  support: 'support',
  broadcast: 'mantra',
};

const prefsCache = new Map(); // userId -> { prefs, at }
async function prefsFor(userId) {
  const hit = prefsCache.get(userId);
  if (hit && Date.now() - hit.at < 300_000) return hit.prefs;
  const { data } = await db.auth.admin.getUserById(userId);
  const prefs = data?.user?.user_metadata?.notification_prefs ?? {};
  prefsCache.set(userId, { prefs, at: Date.now() });
  return prefs;
}

/** Only the push services browsers really use, so a saved address can't point this server elsewhere. */
const PUSH_HOSTS = /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/i;
function isPushEndpoint(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && !url.username && PUSH_HOSTS.test(url.hostname);
  } catch {
    return false;
  }
}

let busy = false;
async function sendPending() {
  if (busy) return;
  busy = true;
  try {
    // Only recent ones: turning notifications on shouldn't replay old news.
    const since = new Date(Date.now() - 15 * 60_000).toISOString();
    const { data: rows, error } = await db
      .from('notifications')
      .select('id, user_id, kind, title, body, link')
      .is('pushed_at', null)
      .gte('created_at', since)
      .order('created_at')
      .limit(200);
    if (error || !rows?.length) return;
    // Claim them first so a restart never sends one twice.
    const ids = rows.map((r) => r.id);
    await db.from('notifications').update({ pushed_at: new Date().toISOString() }).in('id', ids);

    const users = [...new Set(rows.map((r) => r.user_id))];
    const { data: subs } = await db.from('push_subscriptions').select('*').in('user_id', users);
    const byUser = new Map();
    for (const s of subs ?? []) byUser.set(s.user_id, [...(byUser.get(s.user_id) ?? []), s]);

    for (const n of rows) {
      const devices = byUser.get(n.user_id);
      if (!devices?.length) continue;
      const prefs = await prefsFor(n.user_id);
      const key = PREF_FOR[n.kind];
      if (key && prefs[key] === false) continue;
      const payload = JSON.stringify({
        title: n.title,
        body: n.body ?? '',
        link: n.link ?? '/dashboard?tab=inbox',
        tag: n.id,
      });
      for (const d of devices) {
        if (!isPushEndpoint(d.endpoint)) continue;
        await webpush
          .sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, { TTL: 86400 })
          .catch(async (err) => {
            // The browser threw the subscription away: forget it.
            if (err?.statusCode === 404 || err?.statusCode === 410) {
              await db.from('push_subscriptions').delete().eq('endpoint', d.endpoint);
            }
          });
      }
    }
  } finally {
    busy = false;
  }
}

export async function startPush() {
  if (!PUBLIC || !PRIVATE) {
    console.log('Push: off (no VAPID keys in bot/.env)');
    return;
  }
  webpush.setVapidDetails(SITE, PUBLIC, PRIVATE);
  // Publish the public key so the website can subscribe browsers to it.
  const { error } = await db.from('site_settings').update({ push_public_key: PUBLIC }).eq('id', 1);
  console.log(error ? 'Push: waiting for the database update (run docs/database.sql)' : 'Push: on');
  setInterval(() => sendPending().catch(() => {}), 10_000);
}
