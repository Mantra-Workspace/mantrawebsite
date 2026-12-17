import {
  ActionRowBuilder,
  ContainerBuilder,
  MessageFlags,
  SectionBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} from 'discord.js';

// Every bot message is one Components V2 container: accent colour, heading, body,
// optional details and buttons, and a small "Powered by Mantra" line. No dividers.

export const Color = {
  brand: 0x2f6b45,
  good: 0x2f6b45,
  warn: 0xc98a46,
  bad: 0xb4432f,
  dark: 0x141712,
};

const text = (content) => new TextDisplayBuilder().setContent(String(content).slice(0, 3900));

/**
 * @param {object} o
 * @param {string} [o.title]
 * @param {string} [o.body]
 * @param {number} [o.color]
 * @param {string|null} [o.thumbnail] image shown beside the heading
 * @param {[string, string][]} [o.details] label/value pairs
 * @param {string} [o.note] extra text under the details
 * @param {import('discord.js').ButtonBuilder[]} [o.buttons]
 */
export function card({ title, body, color = Color.brand, thumbnail, details, note, buttons }) {
  const c = new ContainerBuilder().setAccentColor(color);
  const head = [title ? `### ${title}` : null, body].filter(Boolean).join('\n');
  if (head && thumbnail) {
    c.addSectionComponents(
      new SectionBuilder().addTextDisplayComponents(text(head)).setThumbnailAccessory(new ThumbnailBuilder().setURL(thumbnail)),
    );
  } else if (head) {
    c.addTextDisplayComponents(text(head));
  }
  if (details?.length) {
    c.addTextDisplayComponents(text(details.map(([label, value]) => `-# ${label}\n${value}`).join('\n')));
  }
  if (note) c.addTextDisplayComponents(text(note));
  if (buttons?.length) c.addActionRowComponents(new ActionRowBuilder().addComponents(...buttons.slice(0, 5)));
  c.addTextDisplayComponents(text('-# Powered by Mantra'));
  return c;
}

/**
 * Message payload for a card. Mentions render but don't ping unless allowed.
 * Use `ephemeral` only on first replies (not on edits).
 */
export function msg(container, { ephemeral = false, mentions } = {}) {
  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0),
    allowedMentions: mentions ?? { parse: [] },
  };
}

/** A short "that didn't work" card. */
export function problemCard(body) {
  return card({ title: "That didn't work", body, color: Color.bad });
}
export const problem = (body) => msg(problemCard(body), { ephemeral: true });
