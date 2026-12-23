import {
  Activity,
  Bot,
  CalendarClock,
  CalendarDays,
  Gamepad2,
  Cable,
  ClipboardCheck,
  FileText,
  Gavel,
  GraduationCap,
  Hash,
  History,
  KeyRound,
  LayoutDashboard,
  LayoutGrid,
  ListChecks,
  ListTodo,
  Megaphone,
  MessagesSquare,
  Plane,
  Plug,
  Scale,
  ScrollText,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  TrendingUp,
  Trophy,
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
export type BadgeKey =
  "pendingReview" | "needsEvidence" | "pendingAppeals" | "myTasks" | "tasksToCheck" | "unread";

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
        to: "coming-up",
        label: "Coming up",
        tab: "Ahead",
        hint: "Everything ahead",
        about: "The next 30 days in one list: sessions, your tasks, polls and team news.",
        icon: CalendarClock,
        group: "This week",
      },
      {
        to: "sessions",
        label: "Sessions",
        hint: "Shifts, trainings, slots",
        about: "See what's coming up and sign up as co-host or helper.",
        icon: CalendarDays,
        group: "This week",
      },
      {
        to: "tasks",
        label: "Tasks",
        hint: "What you've been asked to do",
        about: "Jobs someone gave you. Add proof and send them in.",
        icon: ListTodo,
        badge: "myTasks",
        group: "This week",
      },
      {
        to: "in-game",
        label: "In game",
        hint: "Who's playing right now",
        about: "Which staff are in your main game, training center and application center.",
        icon: Gamepad2,
        group: "This week",
      },
      {
        to: "chat",
        label: "Channels",
        hint: "Talk, voice, messages",
        about: "Text channels, voice channels and private messages with your team.",
        icon: Hash,
        badge: "unread",
        group: "Talk",
      },
      {
        to: "announcements",
        label: "Announcements",
        tab: "News",
        hint: "Updates for all staff",
        about: "Important updates from leadership. Some ask you to confirm you've read them.",
        icon: Megaphone,
        group: "Talk",
      },
      {
        to: "wall",
        label: "Wall",
        hint: "Casual posts",
        about: "A relaxed place for the team to post and chat.",
        icon: MessagesSquare,
        group: "Talk",
      },
      {
        to: "activity",
        label: "Activity",
        hint: "Points and quota",
        about: "Your time in game and messages, and how close you are to the weekly goal.",
        icon: Activity,
        group: "You",
      },
      {
        to: "notices",
        label: "Leave",
        hint: "Ask for time off",
        about: "Ask for time off so nobody counts you as inactive while you're away.",
        icon: Plane,
        group: "You",
      },
      {
        to: "trainings",
        label: "Trainings",
        hint: "What you've passed",
        about: "Which trainings you've passed, what's missing and how often you show up.",
        icon: GraduationCap,
        group: "You",
      },
      {
        to: "getting-started",
        label: "Getting started",
        tab: "Start",
        hint: "Rules and first steps",
        about: "The workspace's rules, and the steps for new staff.",
        icon: ScrollText,
        group: "You",
      },
      {
        to: "staff",
        label: "Team",
        hint: "Everyone and their rank",
        about: "Everyone on staff, their rank and how active they've been this week.",
        icon: UsersRound,
        group: "Team",
      },
      {
        to: "documents",
        label: "Documents",
        hint: "Handbooks and guides",
        about: "Handbooks, rules and guides you can come back to any time.",
        icon: FileText,
        group: "Team",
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
    visible: (p) => p.records || p.leave_review || p.tasks || p.trainings || p.admin,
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
        to: "promotions",
        label: "Ready for promotion",
        tab: "Promote",
        hint: "Who meets your rules",
        about: "Set what a promotion takes. Mantra shows who's ready and you decide.",
        icon: Trophy,
        perm: "records",
      },
      {
        to: "tasks",
        label: "Tasks to check",
        tab: "Tasks",
        hint: "Give tasks, review proof",
        about: "Give people jobs and check the proof they send in.",
        icon: ListTodo,
        perm: "tasks",
        badge: "tasksToCheck",
      },
      {
        to: "trainings",
        label: "Trainings & attendance",
        tab: "Trainings",
        hint: "Who passed, who shows up",
        about: "Mark trainings, and see who signs up for sessions and never comes.",
        icon: GraduationCap,
        perm: "trainings",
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
        to: "welcome",
        label: "Rules & new staff",
        tab: "Rules",
        hint: "What people agree to on joining",
        about: "Write your workspace's rules and the steps new staff go through.",
        icon: ScrollText,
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
