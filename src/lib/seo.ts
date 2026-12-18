export const SITE_URL = "https://mantra.bydeer.dev";
export const OG_IMAGE = `${SITE_URL}/og-image.png`;
export const OG_IMAGE_WIDTH = "1200";
export const OG_IMAGE_HEIGHT = "630";
export const OG_IMAGE_ALT = "Mantra — staff management for Roblox groups";

/** Social preview tags shared by every public page. */
export function socialMeta(title: string, description: string, path = "/") {
  return [
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:type", content: "website" },
    { property: "og:url", content: pageUrl(path) },
    { property: "og:site_name", content: "Mantra" },
    { property: "og:image", content: OG_IMAGE },
    { property: "og:image:width", content: OG_IMAGE_WIDTH },
    { property: "og:image:height", content: OG_IMAGE_HEIGHT },
    { property: "og:image:alt", content: OG_IMAGE_ALT },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: description },
    { name: "twitter:image", content: OG_IMAGE },
    { name: "twitter:image:alt", content: OG_IMAGE_ALT },
  ];
}

/** Full public URL of a page, e.g. pageUrl("/pricing"). */
export function pageUrl(path: string) {
  return path === "/" ? `${SITE_URL}/` : `${SITE_URL}${path}`;
}

/** Tells search engines which URL is the real one for a page (no ?query duplicates). */
export function canonicalLink(path: string) {
  return { rel: "canonical", href: pageUrl(path) };
}
