// Voice runs through LiveKit, which also provides Krisp's noise removal. The website only hands out
// short passes to a room; the sound itself never goes through Mantra. The keys are secrets of the
// hosting (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET) and never reach the browser.

function settings() {
  const url = process.env["LIVEKIT_URL"]?.trim();
  const key = process.env["LIVEKIT_API_KEY"]?.trim();
  const secret = process.env["LIVEKIT_API_SECRET"]?.trim();
  if (!url || !key || !secret) return null;
  // ws:// only for a voice server on this computer.
  if (!/^wss:\/\//.test(url) && !/^ws:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) return null;
  return { url, key, secret };
}

export const voiceReady = () => !!settings();

const b64 = (v: string | Uint8Array) => {
  const bytes = typeof v === "string" ? new TextEncoder().encode(v) : v;
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function sign(
  s: { key: string; secret: string },
  claims: Record<string, unknown>,
  seconds: number,
  now: number,
) {
  const sec = Math.floor(now / 1000);
  const head = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64(JSON.stringify({ iss: s.key, nbf: sec - 30, exp: sec + seconds, ...claims }));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(s.secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64(new Uint8Array(sig))}`;
}

/** What a host left someone in voice: talking, hearing, or neither. */
export interface VoiceRights {
  talk: boolean;
  hear: boolean;
}

/** A pass to one voice room, only for talking and listening. It has to be used right away. */
export async function voicePass(
  room: string,
  userId: string,
  name: string,
  rights: VoiceRights = { talk: true, hear: true },
  now = Date.now(),
) {
  const s = settings();
  if (!s) throw new Error("Voice isn't switched on yet.");
  const token = await sign(
    s,
    {
      sub: userId,
      name,
      video: {
        room,
        roomJoin: true,
        canSubscribe: rights.hear,
        canPublish: rights.talk,
        canPublishSources: ["microphone"],
        canPublishData: false,
      },
    },
    90,
    now,
  );
  return { url: s.url, token };
}

/** Asks the voice server to change something in a room. Someone who isn't in it is fine. */
async function roomCall(method: string, room: string, body: Record<string, unknown>) {
  const s = settings();
  if (!s) return;
  const token = await sign(s, { video: { room, roomAdmin: true } }, 60, Date.now());
  const res = await fetch(
    `${s.url.replace(/^ws/, "http").replace(/\/+$/, "")}/twirp/livekit.RoomService/${method}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ room, ...body }),
      signal: AbortSignal.timeout(8000),
    },
  ).catch(() => null);
  if (!res || (!res.ok && res.status !== 404))
    throw new Error("The voice server didn't answer. Try again.");
}

export const voiceRoom = (channelId: string) => `mantra-${channelId}`;

export const takeOutOfVoice = (channelId: string, userId: string) =>
  roomCall("RemoveParticipant", voiceRoom(channelId), { identity: userId });

export const setVoiceRights = (channelId: string, userId: string, rights: VoiceRights) =>
  roomCall("UpdateParticipant", voiceRoom(channelId), {
    identity: userId,
    permission: {
      canSubscribe: rights.hear,
      canPublish: rights.talk,
      canPublishData: false,
      canPublishSources: ["MICROPHONE"],
    },
  });
