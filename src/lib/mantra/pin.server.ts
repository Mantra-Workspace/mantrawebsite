import { serviceClient } from "./service.server";

// Account PINs. A PIN is an optional second check after the Roblox and Discord sign-in.
// Only a salted PBKDF2 hash is stored, in a table only the server can read.

const ITERATIONS = 120_000;
export const PIN_MAX_ATTEMPTS = 5;
/** How long PIN entry locks after each run of five wrong tries. It gets longer every time. */
const LOCK_MINUTES = [15, 60, 240, 1440];
export function lockMinutes(failed: number) {
  if (!failed || failed % PIN_MAX_ATTEMPTS) return 0;
  return LOCK_MINUTES[Math.min(failed / PIN_MAX_ATTEMPTS, LOCK_MINUTES.length) - 1]!;
}
const howLong = (mins: number) =>
  mins >= 120 ? `${Math.ceil(mins / 60)} hours` : `${mins} minute${mins === 1 ? "" : "s"}`;

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
const unhex = (s: string) => new Uint8Array((s.match(/../g) ?? []).map((h) => parseInt(h, 16)));

async function derive(pin: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    key,
    256,
  );
  return hex(new Uint8Array(bits));
}

/** Four to eight digits, and not an obvious one like 1234 or 0000. */
export function pinProblem(pin: string): string | null {
  if (!/^\d{4,8}$/.test(pin)) return "Use 4 to 8 numbers.";
  if (/^(\d)\1+$/.test(pin)) return "Don't use the same number over and over.";
  const up = "0123456789012345";
  const down = "9876543210987654";
  if (up.includes(pin) || down.includes(pin)) return "Don't use numbers in a row like 1234.";
  return null;
}

export async function hashPin(pin: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITERATIONS}$${hex(salt)}$${await derive(pin, salt, ITERATIONS)}`;
}

async function matches(pin: string, stored: string) {
  const [kind, iter, salt, hash] = stored.split("$");
  if (kind !== "pbkdf2" || !iter || !salt || !hash) return false;
  const got = await derive(pin, unhex(salt), Number(iter));
  let diff = got.length ^ hash.length;
  for (let i = 0; i < Math.max(got.length, hash.length); i++)
    diff |= (got.charCodeAt(i) || 0) ^ (hash.charCodeAt(i) || 0);
  return diff === 0;
}

type PinRow = { pin_hash: string; failed_attempts: number; locked_until: string | null };

async function row(uid: string): Promise<PinRow | null> {
  const { data, error } = await serviceClient()
    .from("account_pins")
    .select("pin_hash, failed_attempts, locked_until")
    .eq("user_id", uid)
    .maybeSingle();
  if (error) {
    // Table not created yet: nobody has a PIN. Any other problem must not wave people through.
    if (error.code === "PGRST205" || error.code === "42P01") return null;
    throw new Error("Your PIN could not be checked. Try again in a moment.");
  }
  return (data as PinRow | null) ?? null;
}

export async function hasPin(uid: string) {
  return !!(await row(uid));
}

export async function pinLockedUntil(uid: string) {
  const r = await row(uid);
  return r?.locked_until && Date.parse(r.locked_until) > Date.now() ? r.locked_until : null;
}

/**
 * Checks a PIN and counts failures. Five wrong tries lock it for 15 minutes, five more for an
 * hour, and so on up to a day. Accounts without a PIN always pass.
 */
export async function checkPin(uid: string, pin: string): Promise<{ ok: boolean; error?: string }> {
  const r = await row(uid);
  if (!r) return { ok: true };
  if (r.locked_until && Date.parse(r.locked_until) > Date.now()) {
    const mins = Math.ceil((Date.parse(r.locked_until) - Date.now()) / 60000);
    return {
      ok: false,
      error: `Too many wrong PINs. Try again in ${howLong(mins)}.`,
    };
  }
  // The try is counted before the PIN is looked at, and only if nobody else counted one since.
  // Guesses sent all at once can't share a single try that way.
  const failed = r.failed_attempts + 1;
  const mins = lockMinutes(failed);
  const db = serviceClient();
  const { data: counted, error } = await db
    .from("account_pins")
    .update({
      failed_attempts: failed,
      locked_until: mins ? new Date(Date.now() + mins * 60000).toISOString() : null,
    })
    .eq("user_id", uid)
    .eq("failed_attempts", r.failed_attempts)
    .select("user_id");
  if (error || !counted?.length)
    return { ok: false, error: "Your PIN could not be checked. Try again in a moment." };
  if (await matches(pin, r.pin_hash)) {
    await db
      .from("account_pins")
      .update({ failed_attempts: 0, locked_until: null })
      .eq("user_id", uid);
    return { ok: true };
  }
  if (mins)
    return { ok: false, error: `Too many wrong PINs. PIN entry is locked for ${howLong(mins)}.` };
  const left = PIN_MAX_ATTEMPTS - (failed % PIN_MAX_ATTEMPTS);
  return {
    ok: false,
    error: `That PIN isn't right. ${left} ${left === 1 ? "try" : "tries"} left.`,
  };
}

export async function savePin(uid: string, pin: string) {
  const { error } = await serviceClient()
    .from("account_pins")
    .upsert(
      {
        user_id: uid,
        pin_hash: await hashPin(pin),
        failed_attempts: 0,
        locked_until: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );
  if (error) {
    if (error.code === "PGRST205" || error.code === "42P01")
      throw new Error("Mantra database update pending: apply docs/database.sql.");
    throw new Error("Your PIN could not be saved. Try again.");
  }
}

export async function deletePin(uid: string) {
  const { error } = await serviceClient().from("account_pins").delete().eq("user_id", uid);
  if (error) throw new Error("The PIN could not be removed. Try again.");
}
