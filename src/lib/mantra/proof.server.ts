import { serviceClient } from "./service.server";
import type { Evidence } from "./types";

// Screenshots and clips people upload as proof. They live in a private bucket; the browser only
// ever gets links that stop working after an hour.

const FILE_TYPES: Record<string, { ext: string; max: number }> = {
  "image/png": { ext: "png", max: 8 },
  "image/jpeg": { ext: "jpg", max: 8 },
  "image/webp": { ext: "webp", max: 8 },
  "image/gif": { ext: "gif", max: 8 },
  "video/mp4": { ext: "mp4", max: 8 },
  "video/webm": { ext: "webm", max: 8 },
};

/** Saves an uploaded file under the folder and returns where it is. */
export async function storeProof(folder: string, dataUrl: string) {
  const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  const type = m ? FILE_TYPES[m[1]!] : undefined;
  if (!m || !type) throw new Error("Use a picture (PNG, JPG, WEBP, GIF) or a clip (MP4, WEBM).");
  const bytes = Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0));
  if (bytes.length > type.max * 1_048_576) throw new Error(`Pick a file under ${type.max} MB.`);
  const path = `${folder}/${crypto.randomUUID()}.${type.ext}`;
  const up = await serviceClient()
    .storage.from("evidence")
    .upload(path, bytes, { contentType: m[1]!, upsert: false });
  if (up.error)
    throw new Error(
      "The file could not be uploaded. Apply docs/database.sql if this keeps happening.",
    );
  return { path, type: m[1]! };
}

/** Swaps stored file paths for short-lived links the browser can open. */
export async function signEvidence<T extends { evidence?: Evidence[] | null }>(
  rows: T[],
): Promise<T[]> {
  const paths = rows.flatMap((r) => (r.evidence ?? []).filter((e) => e.path).map((e) => e.path!));
  if (!paths.length) return rows;
  const { data } = await serviceClient().storage.from("evidence").createSignedUrls(paths, 3600);
  const urls = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
  return rows.map((r) => ({
    ...r,
    evidence: (r.evidence ?? []).map((e) => (e.path ? { ...e, url: urls.get(e.path) ?? "" } : e)),
  }));
}
