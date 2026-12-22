// Which addresses are safe to send people to. Shared by the server and the browser.

/** A page on this site, like /dashboard. Anything a browser could read as another site is refused. */
export function safePath(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.startsWith("/")) return undefined;
  // Browsers read "\" as "/" and drop tabs and line breaks, so "/\evil.com" leaves the site.
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return undefined;
  try {
    if (new URL(value, "http://mantra.local").origin !== "http://mantra.local") return undefined;
  } catch {
    return undefined;
  }
  return value.startsWith("//") ? undefined : value;
}

/** A normal https link. Never javascript:, data: or anything else a click could run. */
export const isWebLink = (value: unknown): value is string =>
  typeof value === "string" && /^https:\/\//i.test(value);

// The push services browsers use. The bot calls these addresses, so nothing else is accepted.
const PUSH_HOSTS =
  /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/i;

export function isPushEndpoint(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.port && !url.username && PUSH_HOSTS.test(url.hostname);
  } catch {
    return false;
  }
}
