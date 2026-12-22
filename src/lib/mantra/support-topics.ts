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
    label: "Account & sign-in",
    text: "Can't log in, linking Roblox or Discord, or profile problems",
  },
  workspace: {
    label: "Workspace help",
    text: "Setting up staff, sessions, activity or permissions",
  },
  bot: {
    label: "Bot problems",
    text: "Verification, role binds, alt lock or moderation not working",
  },
  report: {
    label: "Report a group or user",
    text: "Someone is using Mantra to scam or harass people",
  },
  billing: { label: "Plans & upgrades", text: "Get Pro or Ultra, or ask for a custom plan" },
  general: { label: "General question", text: "Anything else about Mantra" },
};

/** The usual fix, shown before someone sends a ticket. */
export const topicTips: Record<SupportTopic, string> = {
  account:
    "You need both Roblox and Discord linked to sign in with them. Forgot your PIN? Tell us here and an admin can reset it.",
  workspace:
    "Staff missing or on the wrong rank? Open Team in your workspace and press Sync first.",
  bot: "Open Integrations and check the bot is connected. If it isn't, run /setup again with a new link code.",
  report: "Include the group ID or username, what happened, and links if you have them.",
  billing: "Tell us which workspace it's for and which plan you want.",
  general: "Most setup questions are answered in the Docs.",
};
