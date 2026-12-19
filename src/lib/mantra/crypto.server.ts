// Encrypts custom bot tokens before they're stored. AES-256-GCM with MANTRA_TOKEN_KEY
// (32 random bytes, base64). The bot decrypts with the same key; browsers never see it.
// Format: base64(iv) + "." + base64(ciphertext with auth tag)

function keyBytes() {
  // Dev-only fallback so token fields work in local development without extra setup.
  const raw =
    process.env["MANTRA_TOKEN_KEY"] ??
    (process.env["NODE_ENV"] === "development" ? btoa("0123456789abcdef0123456789abcdef") : undefined);
  if (!raw)
    throw new Error("The server is missing MANTRA_TOKEN_KEY, so custom bots are turned off.");
  const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
  if (bytes.length !== 32) throw new Error("MANTRA_TOKEN_KEY must be 32 bytes, base64 encoded.");
  return bytes;
}

const b64 = (buf: ArrayBuffer | Uint8Array) =>
  btoa(
    String.fromCharCode(...new Uint8Array(buf instanceof Uint8Array ? buf : new Uint8Array(buf))),
  );

export async function encryptSecret(plain: string) {
  const key = await crypto.subtle.importKey("raw", keyBytes(), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plain),
  );
  return `${b64(iv)}.${b64(data)}`;
}

export async function decryptSecret(cipher: string) {
  const [ivText, dataText] = cipher.split(".");
  if (!ivText || !dataText) throw new Error("That saved secret is damaged. Connect it again.");
  const bytes = (t: string) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", keyBytes(), "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes(ivText) },
    key,
    bytes(dataText),
  );
  return new TextDecoder().decode(plain);
}
