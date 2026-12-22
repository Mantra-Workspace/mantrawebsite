// Topics people can pick when they ask for help. Shared by the page and the server.
export const SUPPORT_TOPICS = [
  "account",
  "workspace",
  "bot",
  "report",
  "billing",
  "general",
] as const;
export type SupportTopic = (typeof SUPPORT_TOPICS)[number];

export const topicInfo: Record<SupportTopic, { label: string; text: string }> = {
  account: {
    label: "Logging in and my account",
    text: "Can't log in, linking Roblox or Discord, PIN, suspension",
  },
  workspace: {
    label: "My workspace",
    text: "Staff, roles, invites, sessions or activity",
  },
  bot: {
    label: "The Discord bot",
    text: "It doesn't answer, or roles and nicknames are wrong",
  },
  report: {
    label: "Report a group or person",
    text: "Someone uses Mantra to scam or harass people",
  },
  billing: { label: "Plans and upgrades", text: "Get Pro or Ultra, or ask for higher limits" },
  general: { label: "General question", text: "Any other question about Mantra" },
};

type HelpAnswer = { q: string; a: string; link?: { to: "/verify" | "/pricing"; label: string } };

/** The usual fixes, shown before someone writes to us. */
export const topicAnswers: Record<SupportTopic, HelpAnswer[]> = {
  account: [
    {
      q: "I can't log in",
      a: "Log in the same way you signed up. The Roblox and Discord buttons work once both are linked to your account. If your email or password isn't accepted, write to us below.",
    },
    {
      q: "I forgot my PIN",
      a: "Only the Mantra team can remove a PIN. Write to us below and tell us your Roblox username.",
    },
    {
      q: "How do I link Roblox and Discord?",
      a: "Open the Verification page while you're logged in and link them there, one after the other.",
      link: { to: "/verify", label: "Open Verification" },
    },
  ],
  workspace: [
    {
      q: "Someone can't join my workspace",
      a: "Open the Admin portal in your workspace, then Invites & access. Check that their Roblox rank is allowed in, and send them the invite link from that page again.",
    },
    {
      q: "Staff are missing or have the wrong rank",
      a: "Open Staff in your workspace and press the sync button. It reads the ranks from your Roblox group again.",
    },
    {
      q: "Someone can't see a page",
      a: "In the Admin portal, open Invites & access to change what their rank can do, or open Roles and give them a role that allows it.",
    },
  ],
  bot: [
    {
      q: "The bot doesn't answer",
      a: "Open the Admin portal in your workspace, then Discord bot. It shows if the bot is connected. If it isn't, invite it again and run the /setup command shown there in your server.",
    },
    {
      q: "People don't get their roles",
      a: "They need to link their Roblox account with /verify first. Then check your Discord server settings under Roles: the bot's own role has to be above the roles it gives out. After that, press Update Discord now on the Roles page.",
    },
    {
      q: "A nickname or rank is out of date",
      a: "Run /update in your server and pick the person. The bot checks their Roblox rank again.",
    },
  ],
  report: [
    {
      q: "What should I send?",
      a: "The group ID or username, what happened and when, and links to any proof you have. Our moderators look at every report.",
    },
  ],
  billing: [
    {
      q: "What do Pro and Ultra include?",
      a: "The Pricing page lists the limits and features of every plan.",
      link: { to: "/pricing", label: "Open Pricing" },
    },
    {
      q: "I reached a limit",
      a: "Write to us below with your workspace name and what you need more of. We can raise some limits for you.",
    },
  ],
  general: [],
};
