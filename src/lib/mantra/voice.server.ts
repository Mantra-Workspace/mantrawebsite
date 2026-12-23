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

/** A pass to one voice room, only for talking and listening. It has to be used within 5 minutes. */
export async function voicePass(room: string, userId: string, name: string, now = Date.now()) {
  const s = settings();
  if (!s) throw new Error("Voice isn't switched on yet.");
  const sec = Math.floor(now / 1000);
  const head = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64(
    JSON.stringify({
      iss: s.key,
      sub: userId,
      name,
      nbf: sec - 30,
      exp: sec + 300,
      video: {
        room,
        roomJoin: true,
        canSubscribe: true,
        canPublish: true,
        canPublishSources: ["microphone"],
        canPublishData: false,
      },
    }),
  );
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(s.secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${head}.${body}`));
  return { url: s.url, token: `${head}.${body}.${b64(new Uint8Array(sig))}` };
}
