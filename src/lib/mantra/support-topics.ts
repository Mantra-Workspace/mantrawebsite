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
