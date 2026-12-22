// The bot's slash commands, for the dashboard's command rules. Keep in step with bot/src/commands.js.

export interface BotCommandInfo {
  name: string;
  text: string;
  group: "Everyone" | "Staff tools" | "Moderation";
  /** Always available so nobody can lock themselves out. */
  locked?: boolean;
  plan?: "Pro" | "Ultra";
}

export const BOT_COMMANDS: BotCommandInfo[] = [
  { name: "verify", text: "Link a Roblox account", group: "Everyone", locked: true },
  { name: "update", text: "Refresh roles and nickname", group: "Everyone" },
  { name: "getinfo", text: "See someone's linked Roblox account", group: "Everyone" },
  { name: "sessions", text: "Show upcoming sessions", group: "Everyone" },
  { name: "activity", text: "Activity points for the last 7 days", group: "Everyone" },
  { name: "leaderboard", text: "This week's most active staff", group: "Everyone", plan: "Pro" },
  { name: "quota", text: "Quota progress, goal and reminders", group: "Everyone" },
  { name: "profile", text: "Someone's staff profile", group: "Everyone", plan: "Pro" },
  { name: "inactive", text: "Staff with no activity lately", group: "Staff tools", plan: "Pro" },
  { name: "recap", text: "This week compared with last week", group: "Staff tools", plan: "Ultra" },
  { name: "loa", text: "Ask for time off", group: "Staff tools" },
  { name: "announce", text: "Post an announcement", group: "Staff tools" },
  { name: "verifychannel", text: "Post a verify panel", group: "Staff tools" },
  { name: "bind", text: "Manage rank to role binds", group: "Staff tools" },
  { name: "warn", text: "Warn someone", group: "Moderation" },
  { name: "timeout", text: "Time someone out", group: "Moderation" },
  { name: "kick", text: "Kick someone", group: "Moderation" },
  { name: "ban", text: "Ban someone", group: "Moderation" },
  { name: "unban", text: "Unban someone", group: "Moderation" },
  { name: "history", text: "See someone's moderation record", group: "Moderation" },
];

export const RESERVED_COMMANDS = new Set(["setup", ...BOT_COMMANDS.map((c) => c.name)]);
