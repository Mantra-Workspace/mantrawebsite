// Splitting a message into plain text, links and names, and finding the @name being typed.

export type Piece = { kind: "text" | "link" | "name"; text: string };

/** Links have to be real web addresses; everything else stays plain text. */
export function pieces(content: string, names: string[]): Piece[] {
  const known = [...names].filter(Boolean).sort((a, b) => b.length - a.length);
  const escaped = known.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(
    `(https?://[^\\s<>"]+)${escaped.length ? `|(@(?:${escaped.join("|")})(?![\\p{L}\\p{N}_]))` : ""}`,
    "giu",
  );
  const out: Piece[] = [];
  let at = 0;
  for (const m of content.matchAll(re)) {
    // A full stop or bracket after a link belongs to the sentence.
    const text = m[1] ? m[1].replace(/[.,!?;:)\]'"]+$/, "") : m[0];
    if (m.index > at) out.push({ kind: "text", text: content.slice(at, m.index) });
    out.push({ kind: m[1] ? "link" : "name", text });
    at = m.index + text.length;
  }
  if (at < content.length) out.push({ kind: "text", text: content.slice(at) });
  return out;
}

/** The "@al" someone is typing right before the cursor. */
export function typingName(text: string, cursor: number) {
  const m = /(?:^|\s)@([\p{L}\p{N}_]*)$/u.exec(text.slice(0, cursor));
  return m ? { query: m[1]!.toLowerCase(), start: cursor - m[1]!.length - 1 } : null;
}
