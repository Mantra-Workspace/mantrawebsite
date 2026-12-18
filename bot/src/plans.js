import { db } from './db.js';

// What each plan includes, read from plan_limits (the admin portal edits it) and refreshed every
// minute. Custom plans count as the tier they are based on.

const cache = new Map(); // plan id -> plan_limits row

/** Used before the first load, or if the database is older than the plan columns. */
const DEFAULTS = {
  free: [],
  pro: ['custom_invite', 'auto_flag', 'auto_docs', 'custom_bot_token', 'session_reminders', 'slot_claims', 'leaderboard'],
  ultra: [
    'custom_invite', 'auto_flag', 'auto_docs', 'custom_bot_token', 'session_reminders', 'slot_claims', 'leaderboard',
    'custom_commands', 'quota_reports', 'feature_requests',
  ],
};

export async function loadPlans() {
  const { data, error } = await db.from('plan_limits').select('*');
  if (error || !data) return;
  cache.clear();
  for (const p of data) cache.set(p.plan, p);
}

export function startPlanRefresh() {
  loadPlans().catch(() => {});
  setInterval(() => loadPlans().catch(() => {}), 60_000);
}

export const planOf = (ws) => cache.get(ws?.plan ?? 'free') ?? null;

/** 'free', 'pro' or 'ultra'. */
export function tierOf(ws) {
  const p = planOf(ws);
  if (p?.base_tier) return p.base_tier;
  return ws?.plan === 'pro' || ws?.plan === 'ultra' ? ws.plan : 'free';
}

export const isPro = (ws) => tierOf(ws) !== 'free';

/** Does the workspace's plan include this switch from plan_limits? */
export function hasFeature(ws, key) {
  const p = planOf(ws);
  if (p && key in p) return !!p[key];
  return DEFAULTS[tierOf(ws)].includes(key);
}

export const planName = (ws) => planOf(ws)?.name ?? (tierOf(ws) === 'free' ? 'Free' : tierOf(ws) === 'pro' ? 'Pro' : 'Ultra');

export const PRO_NOTE = 'This is part of Mantra Pro. The workspace owner can upgrade on the Mantra website.';
export const ULTRA_NOTE = 'This is part of Mantra Ultra. The workspace owner can upgrade on the Mantra website.';
