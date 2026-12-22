import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { underLimit } from "./rate-limit.server";

// Cover art for the Music Corner, from Apple's public music search (no key needed).
// Runs on the server so the browser never calls a third party directly.

export const songArtwork = createServerFn({ method: "GET" })
  .inputValidator(
    z.object({
      title: z.string().trim().min(1).max(100),
      artist: z.string().trim().min(1).max(100),
    }),
  )
  .handler(async ({ data }) => {
    if (!underLimit("artwork", 300, 60_000)) return { cover: null as string | null };
    const term = encodeURIComponent(`${data.title} ${data.artist}`);
    try {
      const res = await fetch(`https://itunes.apple.com/search?term=${term}&entity=song&limit=1`, {
        headers: { accept: "application/json" },
      });
      if (!res.ok) return { cover: null as string | null };
      const body = (await res.json()) as { results?: { artworkUrl100?: string }[] };
      const art = body.results?.[0]?.artworkUrl100;
      return { cover: art ? art.replace("100x100bb", "300x300bb") : null };
    } catch {
      return { cover: null as string | null };
    }
  });
