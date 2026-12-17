import { createDecipheriv } from 'node:crypto';

// Decrypts workspace bot tokens saved by the website (AES-256-GCM, see
// src/lib/mantra/crypto.server.ts). Needs the same MANTRA_TOKEN_KEY as the website.
export function decryptToken(cipher) {
  const raw = process.env.MANTRA_TOKEN_KEY;
  if (!raw) throw new Error('MANTRA_TOKEN_KEY is not set');
  const key = Buffer.from(raw, 'base64');
  const [ivB64, dataB64] = String(cipher).split('.');
  const iv = Buffer.from(ivB64, 'base64');
  const data = Buffer.from(dataB64, 'base64');
  const tag = data.subarray(data.length - 16);
  const body = data.subarray(0, data.length - 16);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
}
