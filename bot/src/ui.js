import {
  ActionRowBuilder,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  ThumbnailBuilder,
} from 'discord.js';

// Every bot message is one Components V2 container, laid out the same way:
//
//   small label (eyebrow)                         [thumbnail]
//   Title (large for posts, medium for replies)
//   body text
//   ·· space ··
//   Label   value          <- compact detail lines
//   Label   value
//   ·· space ··
//   note / image / buttons
//   Powered by Mantra · context · time
//
// Spacing uses invisible separators (no divider lines).

// Discord's own palette, so cards sit naturally in the app.
export const Color = {
  brand: 0x5865f2, // blurple
  good: 0x57f287, // green
  warn: 0xfee75c, // yellow
  bad: 0xed4245, // red
  dark: 0x2b2d31, // Discord's dark surface
  muted: 0x4e5058, // Discord's grey
  discord: 0x5865f2,
};

const MAX = 3900;
const text = (content) => new TextDisplayBuilder().setContent(String(content).slice(0, MAX));
const space = (large = false) =>
  new SeparatorBuilder().setDivider(false).setSpacing(large ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);
const EM = ' ';

/** Detail lines: bold label, a wide space, then the value. Long values go under the label. */
function detailLines(details) {
  return details
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(([label, value]) => {
      const v = String(value);
      return v.length > 60 || v.includes('\n') ? `**${label}**\n${v}` : `**${label}**${EM}${v}`;
    })
    .join('\n');
}

/**
 * @param {object} o
 * @param {string} [o.eyebrow] small label above the title, e.g. "Verification" or "Case #12"
 * @param {string} [o.title]
 * @param {'lg'|'md'} [o.size] lg for posts people should notice (announcements, sessions)
 * @param {string|null} [o.body]
 * @param {number} [o.color]
 * @param {string|null} [o.thumbnail] small image beside the heading
 * @param {string|null} [o.image] large image under the details
 * @param {[string, string|null|undefined][]} [o.details] label/value pairs
 * @param {string} [o.note] small text near the end
 * @param {import('discord.js').ButtonBuilder[]} [o.buttons]
 * @param {string} [o.footer] extra context for the footer line, e.g. the workspace name
 * @param {boolean} [o.time] add "sent x ago" to the footer
 */
export function card({ eyebrow, title, size = 'md', body, color = Color.brand, thumbnail, image, details, note, buttons, footer, time = false }) {
  const c = new ContainerBuilder().setAccentColor(color);
  const heading = [
    eyebrow ? `-# ${eyebrow}` : null,
    title ? `${size === 'lg' ? '##' : '###'} ${title}` : null,
    body || null,
  ]
    .filter(Boolean)
    .join('\n');

  if (heading && thumbnail) {
    c.addSectionComponents(
      new SectionBuilder().addTextDisplayComponents(text(heading)).setThumbnailAccessory(new ThumbnailBuilder().setURL(thumbnail)),
    );
  } else if (heading) {
    c.addTextDisplayComponents(text(heading));
  }

  const lines = details?.length ? detailLines(details) : '';
  if (lines) {
    c.addSeparatorComponents(space());
    c.addTextDisplayComponents(text(lines));
  }
  if (note) {
    c.addSeparatorComponents(space());
    c.addTextDisplayComponents(text(note.startsWith('-# ') ? note : `-# ${note}`));
  }
  if (image) {
    c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(image)));
  }
  if (buttons?.length) {
    c.addSeparatorComponents(space());
    c.addActionRowComponents(new ActionRowBuilder().addComponents(...buttons.slice(0, 5)));
  }
  const foot = ['Powered by Mantra', footer, time ? `<t:${Math.floor(Date.now() / 1000)}:R>` : null].filter(Boolean).join(' · ');
  c.addSeparatorComponents(space());
  c.addTextDisplayComponents(text(`-# ${foot}`));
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
  return card({ eyebrow: 'Something went wrong', title: "That didn't work", body, color: Color.bad });
}
export const problem = (body) => msg(problemCard(body), { ephemeral: true });
