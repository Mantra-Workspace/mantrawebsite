// Account moderation: warnings and suspensions for people's Mantra accounts.
// Stored in the login record's app_metadata, which only the server can change (people can
// edit their own user_metadata, never this). They can read it, so staff names stay out of it.

export const ACCOUNT_MOD_KEY = "mantra_moderation";
/** The record travels with email sign-ins, so it stays short. */
const LOG_LIMIT = 10;

export type AccountLogEntry = {
  kind: "warn" | "suspend" | "restore";
  reason: string;
  at: string;
  /** Account id of the staff member. */
  by: string;
  until: string | null;
};
export type Suspension = { reason: string; at: string; until: string | null };
export type AccountModeration = { suspended: Suspension | null; log: AccountLogEntry[] };

const str = (v: unknown) => (typeof v === "string" ? v : "");
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";

export function readModeration(appMetadata: unknown): AccountModeration {
  const raw = isObject(appMetadata) ? appMetadata[ACCOUNT_MOD_KEY] : null;
  if (!isObject(raw)) return { suspended: null, log: [] };
  const s = raw["suspended"];
  return {
    suspended: isObject(s)
      ? { reason: str(s["reason"]), at: str(s["at"]), until: str(s["until"]) || null }
      : null,
    log: (Array.isArray(raw["log"]) ? raw["log"] : []).filter(isObject).map((e) => ({
      kind: e["kind"] === "suspend" || e["kind"] === "restore" ? e["kind"] : "warn",
      reason: str(e["reason"]),
      at: str(e["at"]),
      by: str(e["by"]),
      until: str(e["until"]) || null,
    })),
  };
}

/** The suspension that counts right now, or null when there is none or its time is up. */
export function activeSuspension(m: AccountModeration, now = Date.now()): Suspension | null {
  if (!m.suspended) return null;
  if (m.suspended.until && new Date(m.suspended.until).getTime() <= now) return null;
  return m.suspended;
}

export function applyAction(
  m: AccountModeration,
  action: { kind: AccountLogEntry["kind"]; reason: string; by: string; days?: number | null },
  now = Date.now(),
): AccountModeration {
  const at = new Date(now).toISOString();
  const until =
    action.kind === "suspend" && action.days
      ? new Date(now + action.days * 86400000).toISOString()
      : null;
  const entry: AccountLogEntry = {
    kind: action.kind,
    reason: action.reason,
    at,
    by: action.by,
    until,
  };
  return {
    suspended:
      action.kind === "suspend"
        ? { reason: action.reason, at, until }
        : action.kind === "restore"
          ? null
          : m.suspended,
    log: [entry, ...m.log].slice(0, LOG_LIMIT),
  };
}
