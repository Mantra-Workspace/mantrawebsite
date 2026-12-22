import {
  Activity,
  Bot,
  CalendarDays,
  Cable,
  ClipboardCheck,
  FileText,
  Gavel,
  History,
  KeyRound,
  LayoutDashboard,
  LayoutGrid,
  ListChecks,
  Megaphone,
  MessagesSquare,
  Plane,
  Plug,
  Scale,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  TrendingUp,
  Upload,
  UserCog,
  UserSearch,
  UsersRound,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import type { Perm, PermSet } from "@/lib/mantra/perms";

// A workspace is split into portals, so people only see the part they work in:
// staff do their day to day in the Staff portal, moderators in the Moderation portal,
// leadership in Management, and admins set things up in Admin.

export type PortalId = "staff" | "moderation" | "management" | "admin";
export type BadgeKey = "pendingReview" | "needsEvidence" | "pendingAppeals";

export interface PortalPage {
  to: string;
  label: string;
  /** Short, for the sidebar. */
  hint: string;
  /** A sentence for the portal's home page. */
  about: string;
  icon: LucideIcon;
  /** Pages in a row with the same group get one small heading in the menu. */
  group?: string;
  /** One word for the phone tab bar, when the label is too long. */
  tab?: string;
  perm?: Perm;
  badge?: BadgeKey;
  search?: Record<string, string>;
}

export interface Portal {
  id: PortalId;
  label: string;
  short: string;
  text: string;
  icon: LucideIcon;
  /** Who sees this portal at all. */
  visible: (p: PermSet) => boolean;
  pages: PortalPage[];
}

export const PORTALS: Portal[] = [
  {
    id: "staff",
    label: "Staff portal",
    short: "Staff",
    text: "Your day to day: sessions to sign up for, your activity, time off and team news.",
    icon: UsersRound,
    visible: () => true,
    pages: [
      {
        to: "sessions",
        label: "Sessions",
        hint: "Shifts, trainings, slots",
        about: "See what's coming up and sign up as co-host or helper.",
        icon: CalendarDays,
      },
      {
        to: "activity",
        label: "Activity",
        hint: "Points and quota",
        about: "Your time in game and messages, and how close you are to the weekly goal.",
        icon: Activity,
      },
      {
        to: "notices",
        label: "Leave",
        hint: "Ask for time off",
        about: "Ask for time off so nobody counts you as inactive while you're away.",
        icon: Plane,
      },
      {
        to: "staff",
        label: "Team",
        hint: "Everyone and their rank",
        about: "Everyone on staff, their rank and how active they've been this week.",
        icon: UsersRound,
      },
      {
        to: "announcements",
        label: "Announcements",
        tab: "News",
        hint: "Updates for all staff",
        about: "Important updates from leadership. Some ask you to confirm you've read them.",
        icon: Megaphone,
      },
      {
        to: "wall",
        label: "Wall",
        hint: "Casual posts",
        about: "A relaxed place for the team to post and chat.",
        icon: MessagesSquare,
      },
      {
        to: "documents",
        label: "Documents",
        hint: "Handbooks and guides",
        about: "Handbooks, rules and guides you can come back to any time.",
        icon: FileText,
      },
    ],
  },
  {
    id: "moderation",
    label: "Moderation portal",
    short: "Moderation",
    text: "Punishments in your game and Discord: add evidence, review them, handle appeals and look players up.",
    icon: ShieldCheck,
    visible: (p) => p.moderation || p.review,
    pages: [
      {
        to: "mod-home",
        label: "Moderation home",
        tab: "Home",
        hint: "What needs you today",
        about: "What's waiting on you, the team's latest punishments and a shortcut to every page.",
        icon: LayoutDashboard,
      },
      {
        to: "my-actions",
        label: "My actions",
        hint: "Your punishments and evidence",
        about:
          "Punishments you gave in the game. Upload a screenshot or clip so they can be approved.",
        icon: Upload,
        badge: "needsEvidence",
      },
      {
        to: "review",
        label: "Review queue",
        tab: "Review",
        hint: "Keep or undo punishments",
        about:
          "Check the evidence on punishments. Approve keeps them, decline undoes them in the game.",
        icon: ClipboardCheck,
        perm: "review",
        badge: "pendingReview",
      },
      {
        to: "appeals",
        label: "Appeals",
        hint: "Players asking for a second look",
        about: "Players asking for a punishment to be undone. Read their side, then decide.",
        icon: Scale,
        perm: "review",
        badge: "pendingAppeals",
      },
      {
        to: "players",
        label: "Player history",
        tab: "Players",
        hint: "Look anyone up",
        about: "Everything that ever happened to a player, in your game and your Discord server.",
        icon: UserSearch,
        perm: "moderation",
      },
      {
        to: "adonis",
        label: "In-game log",
        hint: "Every Adonis command, and setup",
        about: "Every Adonis command used in your game, and how they're logged and reviewed.",
        icon: Terminal,
        perm: "moderation",
      },
      {
        to: "moderation",
        label: "Discord cases",
        hint: "Warns, kicks and bans",
        about: "Warnings, timeouts, kicks and bans in your Discord server.",
        icon: ShieldAlert,
        perm: "moderation",
      },
    ],
  },
  {
    id: "management",
    label: "Management portal",
    short: "Management",
    text: "Leadership tools: promotions and warnings, approving time off, and a record of every change.",
    icon: UserCog,
    visible: (p) => p.records || p.leave_review || p.admin,
    pages: [
      {
        to: "actions",
        label: "Promotions & warnings",
        tab: "Records",
        hint: "Staff records",
        about: "Promote, demote, warn and note things on a staff member's record.",
        icon: Gavel,
        perm: "records",
      },
      {
        to: "notices",
        label: "Leave approvals",
        tab: "Leave",
        hint: "Approve time off",
        about: "Approve or decline the time off your staff asked for.",
        icon: Plane,
        perm: "leave_review",
      },
      {
        to: "insights",
        label: "Insights",
        hint: "Trends and streaks (Pro)",
        about: "Four weeks of activity side by side: who's improving and who needs a nudge.",
        icon: TrendingUp,
        perm: "records",
      },
      {
        to: "audit",
        label: "Audit log",
        hint: "Everything that changed",
        about: "Who changed what, and when, across the whole workspace.",
        icon: History,
        perm: "admin",
      },
    ],
  },
  {
    id: "admin",
    label: "Admin portal",
    short: "Admin",
    text: "Set the workspace up. Start with the checklist, then change anything from this menu.",
    icon: Settings,
    visible: (p) => p.admin,
    pages: [
      {
        to: "settings",
        label: "Start here",
        tab: "Start",
        hint: "What to set up next",
        about: "A checklist of what's set up and what isn't, with a button to each page.",
        icon: ListChecks,
        group: "Workspace",
        search: { tab: "start" },
      },
      {
        to: "settings",
        label: "Workspace basics",
        tab: "Basics",
        hint: "Name, group, weekly goal",
        about: "Your workspace name and picture, Roblox group, weekly goal and Music Corner.",
        icon: Settings,
        group: "Workspace",
      },
      {
        to: "settings",
        label: "Session types",
        tab: "Types",
        hint: "Trainings, shifts, slots",
        about: "The kinds of sessions you run and their co-host and helper slots.",
        icon: CalendarDays,
        group: "Workspace",
        search: { tab: "sessions" },
      },
      {
        to: "settings",
        label: "Plan",
        hint: "What's included",
        about: "Your plan, what it includes and how to get more.",
        icon: LayoutGrid,
        group: "Workspace",
        search: { tab: "plan" },
      },
      {
        to: "settings",
        label: "Invites & access",
        tab: "Access",
        hint: "Who can join and what they see",
        about: "Invite people, and decide what each Roblox rank can see and do.",
        icon: UserPlus,
        group: "People",
        search: { tab: "access" },
      },
      {
        to: "roles",
        label: "Roles",
        hint: "Make roles, sync to Discord",
        about: "Make roles like Trainer or Event Host. The bot gives them out in Discord.",
        icon: KeyRound,
        group: "People",
      },
      {
        to: "bot",
        label: "Discord bot",
        tab: "Bot",
        hint: "Server, channels, commands",
        about: "Connect your server, pick channels and decide who can use each command.",
        icon: Bot,
        group: "Connected to Mantra",
      },
      {
        to: "integrations",
        label: "Roblox & servers",
        tab: "Roblox",
        hint: "Group, servers, reports",
        about:
          "Link your Roblox group and API key, connect Discord servers, and set weekly activity reports.",
        icon: Cable,
        group: "Connected to Mantra",
      },
      {
        to: "settings",
        label: "Game, Trello & API",
        tab: "Game",
        hint: "Track game time, send cards",
        about: "Track time in your Roblox game, send cards to Trello, or use the API.",
        icon: Plug,
        group: "Connected to Mantra",
        search: { tab: "connections" },
      },
    ],
  },
];

/** Portals this person can open, each with only the pages they can use. */
export function portalsFor(perms: PermSet | undefined, prefer?: PortalId | null) {
  if (!perms) return [];
  const list = PORTALS.filter((p) => p.visible(perms))
    .map((p) => ({ ...p, pages: p.pages.filter((pg) => !pg.perm || perms[pg.perm]) }))
    .filter((p) => p.pages.length > 0);
  // Admins and moderators get their own portal first, so it is the one they land in.
  if (prefer) {
    list.sort((a, b) => Number(b.id === prefer) - Number(a.id === prefer));
  }
  return list;
}

/** The portal a role should start in (admin for workspace admins, moderation for site mods). */
export function preferredPortal(opts: {
  workspaceAdmin: boolean;
  siteRole: "admin" | "moderator" | "staff" | null | undefined;
}): PortalId {
  if (opts.workspaceAdmin || opts.siteRole === "admin") return "admin";
  if (opts.siteRole === "moderator") return "moderation";
  return "staff";
}

/** Which portal a page belongs to, preferring the one already open. */
export function portalOfPage(
  portals: Portal[],
  page: string,
  current: PortalId | null,
): PortalId | null {
  const open = portals.find((p) => p.id === current);
  if (open?.pages.some((pg) => pg.to === page)) return open.id;
  return portals.find((p) => p.pages.some((pg) => pg.to === page))?.id ?? null;
}
