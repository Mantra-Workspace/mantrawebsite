import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import {
  Ban,
  ChevronRight,
  Gavel,
  ClipboardCheck,
  Check,
  Circle,
  FileSignature,
  Flag,
  Inbox as InboxIcon,
  LayoutGrid,
  LifeBuoy,
  Megaphone,
  Plus,
  Search,
  Trash2,
  Gauge,
  Image as ImageIcon,
  Lightbulb,
  Scale,
  Send,
  Rocket,
  Server,
  ShieldCheck,
  Settings2,
  SlidersHorizontal,
  Tag,
  Undo2,
  Upload,
  UserRound,
  UserSearch,
  UsersRound,
  LayoutDashboard,
  MessageSquareQuote,
  GraduationCap,
} from "lucide-react";
import {
  LegalTab,
  MantraWorkspaceTab,
  MessagesTab,
  PicturesTab,
  SiteTab,
  TeamTab,
} from "@/components/mantra/admin-site";
import { ReviewsTab } from "@/components/mantra/reviews";
import { SignFirst, useAgreementToSign } from "@/components/mantra/agreements";
import { AgreementsTab, useAgreements } from "@/components/mantra/agreements-admin";
import { InterviewsTab } from "@/components/mantra/interviews-admin";
import { adminInterviews } from "@/lib/mantra/interviews.functions";
import { toast } from "sonner";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { SiteNav } from "@/components/mantra/site-chrome";
import { useDisplayName } from "@/components/mantra/user-menu";
import {
  Avatar,
  Empty,
  PageHeader,
  ErrorNote,
  Field,
  Modal,
  Spinner,
  Toggle,
  timeAgo,
} from "@/components/mantra/ui";
import { Select } from "@/components/mantra/controls";
import { FlagQueue } from "@/components/mantra/flags";
import { ModBotTab, UpdatesTab } from "@/components/mantra/modbot-admin";
import { Chips, ModHero, Todo } from "@/components/mantra/mod-kit";
import {
  CasesTab,
  ModHomeTab,
  MyActionsTab,
  PlayerHistoryTab,
  ReviewQueueTab,
  needsMe,
} from "@/components/mantra/modbot-cases";
import { ContactButton } from "@/components/mantra/contact";
import { TicketList, TicketThread } from "@/components/mantra/support";
import {
  adminDeleteWorkspace,
  adminOverview,
  adminSetPlan,
  adminSetAccountPlan,
  adminUsers,
  adminWorkspaces,
  getMe,
} from "@/lib/mantra/admin.functions";
import { PortalSwitch } from "@/components/mantra/portal-switch";
import { listMyModCases } from "@/lib/mantra/modbot.functions";
import { adminSetupStatus, adminUpdateSettings } from "@/lib/mantra/setup.functions";
import {
  listGuestSupport,
  listSupportTickets,
  updateGuestSupport,
  type GuestSupportRequest,
  type SupportTicket,
} from "@/lib/mantra/support.functions";
import {
  adminListSiteAnnouncements,
  adminSaveSiteAnnouncement,
  adminSetMemberLimit,
  adminSetWorkspaceLimit,
  adminCreatePlan,
  adminDeletePlan,
  adminUpdatePlanLimits,
  getPlanLimits,
  PLAN_FEATURES,
  planLabel,
  type PlanTier,
  adminListPlanInquiries,
  adminUpdatePlanInquiry,
  listFeatureRequests,
  reviewFeatureRequest,
  suspendWorkspace,
  type FeatureRequest,
  type PlanInquiry,
  type PlanLimits,
} from "@/lib/mantra/site.functions";
import { confirmed, asked } from "@/components/mantra/blocks";
import { AccountSheet } from "@/components/mantra/account-sheet";
import { TeamRanksTab, useSiteRanks } from "@/components/mantra/team-ranks";
import { rankNames, siteCan, type SiteCan, type SiteRank } from "@/lib/mantra/site-ranks";
import { SUPPORT_TOPICS, topicInfo, type SupportTopic } from "@/lib/mantra/support-topics";

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Mantra Portal" }, { name: "robots", content: "noindex" }] }),
  validateSearch: (search: Record<string, unknown>): { tab?: Tab; case?: string } => ({
    ...(typeof search["tab"] === "string" && search["tab"] in tabLabel
      ? { tab: search["tab"] as Tab }
      : {}),
    // A case to open, from the Case buttons in Discord.
    ...(typeof search["case"] === "string" ? { case: search["case"] } : {}),
  }),
  component: PortalPage,
});

type Tab =
  | "overview"
  | "adminhome"
  | "ranks"
  | "interviews"
  | "agreements"
  | "staffhome"
  | "support"
  | "modhome"
  | "modactions"
  | "modreview"
  | "modhistory"
  | "modcases"
  | "people"
  | "moderation"
  | "updates"
  | "pictures"
  | "accounts"
  | "workspaces"
  | "site"
  | "modbot"
  | "mantra"
  | "messages"
  | "announcements"
  | "team"
  | "reviews"
  | "legal"
  | "plans"
  | "requests"
  | "inquiries"
  | "configure";

/** Every page: its name, a short hint for the menu, and one sentence under the title. */
const TAB: Record<Tab, { label: string; hint: string; text: string; icon: typeof LayoutGrid }> = {
  overview: { label: "Overview", hint: "What's happening", text: "", icon: Gauge },
  adminhome: {
    label: "Home",
    hint: "Every page, explained",
    text: "What needs you, and where to change what.",
    icon: LayoutDashboard,
  },
  ranks: {
    label: "Team ranks",
    hint: "Add, promote or remove people",
    text: "Who is on the Mantra team, and what each rank can do.",
    icon: UsersRound,
  },
  interviews: {
    label: "Interviews",
    hint: "Train and test new team members",
    text: "Add someone to a department. They read the guides, take the exam and answer example tickets, and you set the score.",
    icon: GraduationCap,
  },
  agreements: {
    label: "Agreements",
    hint: "Who signed, and the text",
    text: "Everyone on the team signs this before they start. See who signed, open their signed copy, or change the text.",
    icon: FileSignature,
  },
  staffhome: {
    label: "Home",
    hint: "What needs you",
    text: "",
    icon: LayoutDashboard,
  },
  support: {
    label: "Support tickets",
    hint: "Tickets from people",
    text: "Questions and problems people sent to Mantra Support. Answer them here.",
    icon: LifeBuoy,
  },
  modhome: {
    label: "Home",
    hint: "What needs you",
    text: "",
    icon: LayoutDashboard,
  },
  modactions: {
    label: "My actions",
    hint: "Add evidence",
    text: "Punishments you gave with Mantra Moderation. Add a screenshot or clip to each one so a reviewer can approve it. Declined ones are undone in Discord.",
    icon: Upload,
  },
  modreview: {
    label: "Review queue",
    hint: "Approve or decline",
    text: "Punishments from Mantra Moderation. Check the evidence, then approve to keep it or decline to undo it in Discord.",
    icon: ClipboardCheck,
  },
  modhistory: {
    label: "Player history",
    hint: "Look anyone up",
    text: "Search a Discord username or ID to see every action taken on them in the servers Mantra Moderation looks after.",
    icon: UserSearch,
  },
  modcases: {
    label: "Cases",
    hint: "Warns, kicks and bans",
    text: "Every warning, timeout, kick and ban from Mantra Moderation. Each one has a number, so you can pull up anyone's history in seconds.",
    icon: Gavel,
  },
  people: {
    label: "Accounts & workspaces",
    hint: "Warn, suspend, change plans",
    text: "",
    icon: UsersRound,
  },
  moderation: {
    label: "Flags",
    hint: "Reported workspaces",
    text: "Workspaces and posts people reported, or Mantra flagged by itself. Look at each one and decide.",
    icon: Flag,
  },
  updates: {
    label: "Mantra updates",
    hint: "Post what's new to Discord",
    text: "Write what changed on Mantra and post it to the updates channel in Discord.",
    icon: Rocket,
  },
  pictures: {
    label: "Pictures",
    hint: "Approve uploads",
    text: "Workspace pictures waiting for a look before anyone else sees them.",
    icon: ImageIcon,
  },
  accounts: {
    label: "Accounts",
    hint: "People and site roles",
    text: "Everyone with a Mantra account. Open one to see its history, warn it or suspend it.",
    icon: UserRound,
  },
  workspaces: {
    label: "Workspaces",
    hint: "Every workspace",
    text: "Every workspace on Mantra: who owns it, its plan and whether the bot is connected.",
    icon: LayoutGrid,
  },
  site: {
    label: "Open or close the site",
    hint: "Maintenance mode, sign-ups, new workspaces",
    text: "Turn maintenance mode on, and switch sign-ups and new workspaces on or off.",
    icon: SlidersHorizontal,
  },
  modbot: {
    label: "Mantra Moderation",
    hint: "The bot: servers, reviewers, automations",
    text: "The Mantra Moderation bot: the servers it's in, where it posts, who reviews, and the automations it runs by itself.",
    icon: ShieldCheck,
  },
  mantra: {
    label: "Mantra server & group",
    hint: "The official Discord server and Roblox group",
    text: "The workspace for the Mantra Discord server, and the Mantra Roblox group once it's ready.",
    icon: Server,
  },
  messages: {
    label: "Inbox messages",
    hint: "Send a message to people's Mantra inbox",
    text: "Send a message to people's Mantra inbox, and to their phone or computer if they turned notifications on.",
    icon: Send,
  },
  announcements: {
    label: "Banners",
    hint: "Shown at the top of everyone's dashboard",
    text: "Banners at the top of everyone's dashboard, for maintenance, new features or anything else.",
    icon: Megaphone,
  },
  team: {
    label: "Team section",
    hint: "The people shown on the Mantra page",
    text: "The people shown on the Mantra page under the team section. Founders come first.",
    icon: UsersRound,
  },
  reviews: {
    label: "Reviews",
    hint: "What people say, on the home page",
    text: "Reviews on the home page. Pick an account, and it goes live when that person says yes.",
    icon: MessageSquareQuote,
  },
  legal: {
    label: "Legal pages",
    hint: "Terms and privacy",
    text: "The terms of service and privacy policy everyone agrees to.",
    icon: Scale,
  },
  plans: {
    label: "Plans",
    hint: "Prices, limits and features",
    text: "Each plan's name, price, limits and features. The pricing page and every workspace read these.",
    icon: Tag,
  },
  requests: {
    label: "Feature requests",
    hint: "Ideas from Ultra workspaces",
    text: "Features Ultra workspaces asked for. Approve, build and ship them from here.",
    icon: Lightbulb,
  },
  inquiries: {
    label: "Plan inquiries",
    hint: "People asking about Pro or Ultra",
    text: "People who pressed Ask about Pro or Ask about Ultra on the pricing page.",
    icon: InboxIcon,
  },
  configure: {
    label: "Setup",
    hint: "What Mantra needs to run, and what's missing",
    text: "The things Mantra needs to run, and what's still left to set up.",
    icon: Settings2,
  },
};
const tabLabel = Object.fromEntries(Object.entries(TAB).map(([k, v]) => [k, v.label])) as Record<
  Tab,
  string
>;
// What someone needs to open each page. Every action is checked again on the server.
const needs: Record<Tab, SiteCan> = {
  overview: "tickets",
  staffhome: "tickets",
  support: "tickets",
  modactions: "tickets",
  modhome: "look",
  modreview: "look",
  modhistory: "look",
  modcases: "look",
  people: "look",
  moderation: "look",
  pictures: "look",
  accounts: "look",
  workspaces: "look",
  updates: "decide",
  announcements: "banners",
  inquiries: "inquiries",
  ranks: "ranks",
  adminhome: "admin",
  interviews: "admin",
  agreements: "admin",
  site: "admin",
  modbot: "admin",
  mantra: "admin",
  messages: "admin",
  team: "admin",
  reviews: "admin",
  legal: "admin",
  plans: "admin",
  requests: "admin",
  configure: "admin",
};
/** Pages laid out like a workspace's Moderation portal; they draw their own header. */
const MOD_PAGES: Tab[] = [
  "staffhome",
  "modhome",
  "modactions",
  "modreview",
  "modhistory",
  "modcases",
  "people",
];
/**
 * Admin pages that belong together share one sidebar entry, with a switch between them under
 * the title, so the sidebar stays short. Each page keeps its own link (?tab=...).
 */
const GROUPS: {
  label: string;
  hint: string;
  icon: typeof LayoutGrid;
  text: string;
  tabs: Tab[];
}[] = [
  {
    label: "Site settings",
    hint: "Maintenance, sign-ups, setup",
    icon: SlidersHorizontal,
    text: "Maintenance, sign-ups, and what Mantra needs to run.",
    tabs: ["site", "configure"],
  },
  {
    label: "Bots & server",
    hint: "Moderation bot, Mantra server",
    icon: ShieldCheck,
    text: "The Mantra Moderation bot and the official Mantra server and group.",
    tabs: ["modbot", "mantra"],
  },
  {
    label: "Posts & messages",
    hint: "Updates, banners, inboxes",
    icon: Megaphone,
    text: "Mantra updates in Discord, dashboard banners, and messages to people's inboxes.",
    tabs: ["updates", "announcements", "messages"],
  },
  {
    label: "Plans & requests",
    hint: "Prices, inquiries, ideas",
    icon: Tag,
    text: "Plans and prices, people asking about Pro or Ultra, and feature requests.",
    tabs: ["plans", "inquiries", "requests"],
  },
  {
    label: "Website pages",
    hint: "Reviews, team section, terms",
    icon: Scale,
    text: "Home page reviews, the team section and the legal pages.",
    tabs: ["reviews", "team", "legal"],
  },
];
const groupOf = (t: Tab) => GROUPS.find((g) => g.tabs.includes(t)) ?? null;
/** Old links to pages that now live inside another one. */
const MOVED: Partial<Record<Tab, { to: Tab; view: string }>> = {
  moderation: { to: "modreview", view: "flags" },
  pictures: { to: "modreview", view: "pictures" },
  accounts: { to: "people", view: "accounts" },
  workspaces: { to: "people", view: "workspaces" },
};

type PortalId = "staff" | "moderation" | "admin";
/**
 * Three portals, each with its own menu and front page. Some pages are listed in more than one:
 * people find them in the highest portal they can open (see homeOf).
 */
const PORTALS: {
  id: PortalId;
  label: string;
  text: string;
  icon: typeof LayoutGrid;
  tabs: Tab[];
}[] = [
  {
    id: "staff",
    label: "Staff portal",
    text: "Answer support tickets",
    icon: LifeBuoy,
    tabs: ["staffhome", "support", "inquiries", "ranks", "modactions"],
  },
  {
    id: "moderation",
    label: "Moderation portal",
    text: "Cases, flags and accounts",
    icon: ShieldCheck,
    tabs: [
      "modhome",
      "modactions",
      "modreview",
      "modhistory",
      "modcases",
      "people",
      "updates",
      "announcements",
      "ranks",
    ],
  },
  {
    id: "admin",
    label: "Admin portal",
    text: "The site, bots and plans",
    icon: Settings2,
    tabs: [
      "adminhome",
      "interviews",
      "agreements",
      "ranks",
      "site",
      "modbot",
      "mantra",
      "updates",
      "messages",
      "announcements",
      "reviews",
      "team",
      "legal",
      "plans",
      "requests",
      "inquiries",
      "configure",
    ],
  },
];
/** Pages that move: into Admin for admins, else into the person's own portal. */
const MOVING: Tab[] = ["modactions", "inquiries", "ranks", "updates", "announcements"];
function homeOf(t: Tab, role: "admin" | "moderator" | "staff"): PortalId {
  if (role === "admin" && t !== "modactions") return "admin";
  if (t === "inquiries") return "staff";
  return role === "staff" ? "staff" : "moderation";
}

function PortalPage() {
  const { user, ready } = useMantraAuth();
  const navigate = useNavigate();
  const me = useServerFn(getMe);
  const meQ = useQuery({ queryKey: ["me", user?.id], queryFn: () => me(), enabled: !!user });
  const asked: Tab = Route.useSearch().tab ?? "overview";
  const moved = MOVED[asked];
  const tab: Tab = moved?.to ?? asked;
  const focusCase = Route.useSearch().case;
  const setTab = (t: Tab) =>
    navigate({ to: "/admin", search: t === "overview" ? {} : { tab: t }, replace: true });

  useEffect(() => {
    if (ready && !user) navigate({ to: "/auth", search: { next: "/admin" } });
  }, [ready, user, navigate]);

  const role = meQ.data?.siteRole ?? null;
  // Admins always get in, or nobody could change the agreement.
  const onTeam = !!role && role !== "admin";
  const toSign = useAgreementToSign(onTeam);
  const ranks = meQ.data?.siteRanks ?? [];
  const open = (t: Tab) => siteCan(ranks, needs[t]);
  const isMod = open("modreview");
  const portals = PORTALS.map((p) => ({
    ...p,
    tabs: p.tabs.filter(
      (t) => !!role && open(t) && (!MOVING.includes(t) || p.id === homeOf(t, role)),
    ),
  })).filter((p) => p.tabs.length && (p.id !== "admin" || role === "admin"));
  // With one portal there's nothing to pick, so it opens right away.
  const front: Tab = portals.length === 1 ? portals[0]!.tabs[0]! : "overview";
  const current: Tab = open(tab) && tab !== "overview" ? tab : front;
  const portal = portals.find((p) => p.tabs.includes(current)) ?? null;
  const info = TAB[current];
  const group = groupOf(current);
  const groupTabs = group ? group.tabs.filter(open) : [];

  if (!ready || meQ.isPending || (onTeam && toSign.isPending))
    return (
      <div className="site">
        <SiteNav />
        <main className="dash-main">
          <Spinner />
        </main>
      </div>
    );
  if (!role)
    return (
      <div className="site">
        <SiteNav />
        <main className="dash-main">
          <div className="empty">
            <h3>Page not found</h3>
            <p>This page doesn't exist or you don't have access to it.</p>
            <Link to="/dashboard" className="btn btn-light btn-sm">
              Back to workspaces
            </Link>
          </div>
        </main>
      </div>
    );

  if (onTeam && toSign.data)
    return (
      <div className="site">
        <SiteNav />
        <main className="dash-main">
          <SignFirst />
        </main>
      </div>
    );

  const accounts = isMod ? { myId: meQ.data!.userId, isAdmin: role === "admin" } : undefined;
  return (
    <div className="site">
      <SiteNav />
      <main className="dash-main">
        <div className={`portal ${portal ? "" : "is-front"}`}>
          {portal && (
            <aside className="portal-side" aria-label={portal.label}>
              <PortalSwitch
                portals={portals}
                current={portal.id}
                onPick={(id) => setTab(portals.find((p) => p.id === id)!.tabs[0]!)}
              />
              <nav className="portal-group" key={portal.id} aria-label="Pages">
                {portal.tabs.map((t) => {
                  const g = groupOf(t);
                  // A group shows once, at its first page this person can open.
                  const members = g ? g.tabs.filter(open) : [t];
                  if (g && members[0] !== t) return null;
                  const T = TAB[t];
                  const Icon = g ? g.icon : T.icon;
                  return (
                    <button
                      key={t}
                      className={`side-item ${members.includes(current) ? "is-active" : ""}`}
                      onClick={() => setTab(members.includes(current) ? current : t)}
                    >
                      <Icon size={16} strokeWidth={1.8} />
                      <span className="side-item-text">
                        <span>{g && members.length > 1 ? g.label : T.label}</span>
                        <small>{g && members.length > 1 ? g.hint : T.hint}</small>
                      </span>
                    </button>
                  );
                })}
              </nav>
              {portals.length > 1 && (
                <button className="portal-all" onClick={() => setTab("overview")}>
                  <LayoutGrid size={14} /> All portals
                </button>
              )}
            </aside>
          )}
          <div className="portal-main" key={current}>
            {MOD_PAGES.includes(current) ? (
              <div className="mp-page">
                {current === "staffhome" && <StaffHomeTab onOpen={setTab} accounts={accounts} />}
                {current === "modhome" && <ModHomeTab onOpen={setTab} />}
                {current === "modactions" && <MyActionsTab focus={focusCase} />}
                {current === "modreview" && (
                  <ReviewHub
                    focus={focusCase}
                    start={
                      moved?.view === "flags" || moved?.view === "pictures" ? moved.view : "cases"
                    }
                  />
                )}
                {current === "people" && (
                  <PeopleHub
                    myId={meQ.data!.userId}
                    isAdmin={role === "admin"}
                    start={moved?.view === "workspaces" ? "workspaces" : "accounts"}
                  />
                )}
                {current === "modhistory" && <PlayerHistoryTab />}
                {current === "modcases" && <CasesTab />}
              </div>
            ) : current === "overview" ? (
              <PortalFront portals={portals} onOpen={setTab} ranks={ranks} />
            ) : group && groupTabs.length > 1 ? (
              <>
                <PageHeader
                  eyebrow={portal?.label ?? "Mantra"}
                  title={group.label}
                  text={info.text}
                />
                <div className="mp-page admin-switch">
                  <Chips
                    value={current}
                    onChange={setTab}
                    options={groupTabs.map((t) => ({ key: t, label: TAB[t].label }))}
                  />
                </div>
              </>
            ) : (
              <PageHeader eyebrow={portal?.label ?? "Mantra"} title={info.label} text={info.text} />
            )}
            {current === "overview" && isMod && <Overview />}
            {current === "adminhome" && <AdminHomeTab onOpen={setTab} />}
            {current === "ranks" && <TeamRanksTab />}
            {current === "interviews" && <InterviewsTab />}
            {current === "agreements" && <AgreementsTab />}
            {current === "support" && <SupportTab accounts={accounts} />}
            {current === "modbot" && <ModBotTab />}
            {current === "updates" && <UpdatesTab />}
            {current === "plans" && <PlansTab />}
            {current === "requests" && <RequestsTab />}
            {current === "inquiries" && <InquiriesTab />}
            {current === "announcements" && <AnnouncementsTab />}
            {current === "configure" && <ConfigureTab />}
            {current === "site" && <SiteTab />}
            {current === "team" && <TeamTab />}
            {current === "reviews" && <ReviewsTab />}
            {current === "legal" && <LegalTab />}
            {current === "mantra" && <MantraWorkspaceTab />}
            {current === "messages" && <MessagesTab />}
          </div>
        </div>
      </main>
    </div>
  );
}

/** One review queue for everything: Discord cases, reported workspaces and pictures. */
function ReviewHub({
  focus,
  start,
}: {
  focus?: string | undefined;
  start: "cases" | "flags" | "pictures";
}) {
  const [view, setView] = useState(start);
  const switcher = (
    <div className="mp-switch">
      <Chips
        label="Review"
        icon={ClipboardCheck}
        value={view}
        onChange={setView}
        options={[
          { key: "cases", label: "Discord cases" },
          { key: "flags", label: "Flags" },
          { key: "pictures", label: "Pictures" },
        ]}
      />
    </div>
  );
  if (view === "cases") return <ReviewQueueTab focus={focus} switcher={switcher} />;
  return (
    <>
      <ModHero
        icon={ClipboardCheck}
        eyebrow="Mantra Moderation"
        title="Review queue"
        text={
          view === "flags"
            ? "Workspaces and posts people reported, or Mantra flagged by itself. Look at each one and decide."
            : "Workspace pictures waiting for a look before anyone else sees them."
        }
      />
      {switcher}
      <div className="mp-legacy">{view === "flags" ? <ModerationTab /> : <PicturesTab />}</div>
    </>
  );
}

/** Accounts and workspaces on one page, with a switch between them. */
function PeopleHub({
  myId,
  isAdmin,
  start,
}: {
  myId: string;
  isAdmin: boolean;
  start: "accounts" | "workspaces";
}) {
  const [view, setView] = useState(start);
  return (
    <>
      <ModHero
        icon={UsersRound}
        eyebrow="Mantra Moderation"
        title="Accounts & workspaces"
        text={
          view === "accounts"
            ? "Everyone with a Mantra account. Open one to see its history, warn it or suspend it."
            : "Every workspace on Mantra: who owns it, its plan and whether the bot is connected."
        }
      />
      <div className="mp-switch">
        <Chips
          label="Show"
          icon={UsersRound}
          value={view}
          onChange={setView}
          options={[
            { key: "accounts", label: "Accounts" },
            { key: "workspaces", label: "Workspaces" },
          ]}
        />
      </div>
      <div className="mp-legacy">
        {view === "accounts" ? (
          <AccountsTab myId={myId} isAdmin={isAdmin} />
        ) : (
          <WorkspacesTab isAdmin={isAdmin} />
        )}
      </div>
    </>
  );
}

/** /admin itself: one card per portal, with what waits inside. */
function PortalFront({
  portals,
  onOpen,
  ranks,
}: {
  portals: typeof PORTALS;
  onOpen: (tab: Tab) => void;
  ranks: SiteRank[];
}) {
  const { name } = useDisplayName();
  const load = useServerFn(adminOverview);
  const q = useQuery({ queryKey: ["admin", "overview"], queryFn: () => load() });
  const d = q.data;
  const waiting: Record<PortalId, [number | undefined, string]> = {
    staff: [d?.open_tickets, "open ticket"],
    moderation: [d?.open_flags, "flag to review"],
    admin: [d?.pending_requests, "feature request"],
  };
  const line = ([n, what]: [number | undefined, string]) => {
    if (n === undefined) return "…";
    if (!n) return "Nothing waiting";
    return `${n} ${n === 1 ? what : what.replace(/^(open ticket|flag|feature request)/, "$1s")}`;
  };
  return (
    <section className="front">
      <h1>Hey, {name.split(" ")[0]}</h1>
      <p>You're {rankNames(ranks)}. Pick a portal.</p>
      <div className="front-grid">
        {portals.map((p) => (
          <button key={p.id} className="front-card" onClick={() => onOpen(p.tabs[0]!)}>
            <p.icon size={26} strokeWidth={1.8} />
            <strong>{p.label}</strong>
            <span>{p.text}</span>
            <small className={waiting[p.id][0] ? "is-waiting" : ""}>
              {line(waiting[p.id])}
              <ChevronRight size={15} />
            </small>
          </button>
        ))}
      </div>
    </section>
  );
}

type AccountAccess = { myId: string; isAdmin: boolean } | undefined;

/** The Staff portal's front page: what's waiting, and the tickets that waited longest. */
function StaffHomeTab({
  onOpen,
  accounts,
}: {
  onOpen: (tab: Tab) => void;
  accounts: AccountAccess;
}) {
  const { name } = useDisplayName();
  const load = useServerFn(listSupportTickets);
  const loadGuests = useServerFn(listGuestSupport);
  const loadMine = useServerFn(listMyModCases);
  const [openId, setOpenId] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["support-tickets", "all"],
    queryFn: () => load({ data: { scope: "all" } }),
    refetchInterval: 15000,
  });
  const { can, ranks } = useSiteRanks();
  const guests = useQuery({
    queryKey: ["support-guests"],
    queryFn: () => loadGuests(),
    enabled: can("solve"),
  });
  const mine = useQuery({
    queryKey: ["my-mod-cases"],
    queryFn: () => loadMine(),
    enabled: !accounts,
  });
  if (openId)
    return <TicketThread id={openId} onBack={() => setOpenId(null)} asStaff accounts={accounts} />;
  const open = q.data
    ?.filter((t) => t.status === "open")
    .sort((a, b) => a.updated_at.localeCompare(b.updated_at));
  const failed = q.error ?? guests.error ?? mine.error;
  return (
    <>
      <ModHero
        icon={LifeBuoy}
        eyebrow="Staff portal"
        title={`Hi, ${name.split(" ")[0]}`}
        text={`${ranks.length ? `You're ${rankNames(ranks)}. ` : ""}Here's who is waiting for an answer.`}
      />
      {can("solve") && (
        <div className="card contact-bar">
          <div>
            <strong>Need to reach someone?</strong>
            <small>Write to anyone with a Mantra account. They can answer you here.</small>
          </div>
          <ContactButton onSent={setOpenId} />
        </div>
      )}
      {failed ? (
        <ErrorNote error={failed} />
      ) : (
        <Todo
          clear="Every ticket has an answer."
          items={[
            {
              key: "tickets",
              icon: LifeBuoy,
              label: "Tickets to answer",
              text: "From people with an account",
              value: open?.length,
              onPick: () => onOpen("support"),
            },
            ...(can("solve")
              ? [
                  {
                    key: "guests",
                    icon: InboxIcon,
                    label: "Messages to answer by email",
                    text: "From people who aren't logged in",
                    value: guests.data?.filter((g) => g.status === "new").length,
                    onPick: () => onOpen("support"),
                  },
                ]
              : []),
            // Moderators have this one on their own portal's home.
            ...(accounts
              ? []
              : [
                  {
                    key: "mine",
                    icon: Upload,
                    label: "Your cases missing evidence",
                    text: "Add a screenshot or clip",
                    value: mine.data?.cases.filter(needsMe).length,
                    onPick: () => onOpen("modactions"),
                  },
                ]),
          ]}
        />
      )}
      {!!open?.length && (
        <section className="staff-next">
          <h2>Waiting longest</h2>
          <TicketList tickets={open.slice(0, 5)} onOpen={setOpenId} showOpener />
        </section>
      )}
    </>
  );
}

/** The Admin portal's front page: what's waiting, then every page with what it's for. */
function AdminHomeTab({ onOpen }: { onOpen: (tab: Tab) => void }) {
  const loadOverview = useServerFn(adminOverview);
  const loadInquiries = useServerFn(adminListPlanInquiries);
  const loadSetup = useServerFn(adminSetupStatus);
  const stats = useQuery({ queryKey: ["admin", "overview"], queryFn: () => loadOverview() });
  const asks = useQuery({
    queryKey: ["admin", "plan-inquiries"],
    queryFn: () => loadInquiries(),
  });
  const setup = useQuery({ queryKey: ["admin", "setup"], queryFn: () => loadSetup() });
  const loadInterviews = useServerFn(adminInterviews);
  const interviews = useQuery({ queryKey: ["admin-interviews"], queryFn: () => loadInterviews() });
  const agreements = useAgreements();
  const failed = stats.error ?? asks.error ?? setup.error;
  return (
    <>
      {failed ? (
        <ErrorNote error={failed} />
      ) : (
        <Todo
          clear="Nothing on the site needs you right now."
          items={[
            {
              key: "interviews",
              icon: GraduationCap,
              label: "Trainings to mark",
              text: "Read their answers and send the result",
              // The rest of the page still works when this one can't load.
              value: interviews.error
                ? 0
                : interviews.data?.interviews.filter((i) => i.status === "waiting").length,
              onPick: () => onOpen("interviews"),
            },
            {
              key: "agreements",
              icon: FileSignature,
              label: "Agreements not signed yet",
              text: "See who, and send a reminder",
              value: agreements.error
                ? 0
                : agreements.data?.agreements.filter((a) => a.status === "waiting").length,
              onPick: () => onOpen("agreements"),
            },
            {
              key: "setup",
              icon: Settings2,
              label: "Setup steps left",
              text: "Things Mantra needs to run",
              value: setup.data?.checks.filter((c) => !c.done).length,
              onPick: () => onOpen("configure"),
            },
            {
              key: "inquiries",
              icon: InboxIcon,
              label: "People asking about a plan",
              text: "Reply to them by email",
              value: asks.data?.filter((r) => r.status === "new").length,
              onPick: () => onOpen("inquiries"),
            },
            {
              key: "requests",
              icon: Lightbulb,
              label: "Feature requests",
              text: "Approve or decline them",
              value: stats.data?.pending_requests,
              onPick: () => onOpen("requests"),
            },
          ]}
        />
      )}
      <div className="admin-tasks">
        {[
          { label: "People", tabs: ["interviews", "agreements", "ranks", "people"] as Tab[] },
          ...GROUPS,
        ].map((g) => (
          <section key={g.label} className="card">
            <h2>{g.label}</h2>
            {g.tabs.map((t) => (
              <button key={t} type="button" onClick={() => onOpen(t)}>
                <span>
                  <strong>{TAB[t].label}</strong>
                  <small>{TAB[t].hint}</small>
                </span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            ))}
          </section>
        ))}
      </div>
    </>
  );
}

function Overview() {
  const load = useServerFn(adminOverview);
  const q = useQuery({ queryKey: ["admin", "overview"], queryFn: () => load() });
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <Spinner />;
  const stats = [
    ["Verified Discord members", q.data.verified],
    ["Servers with the bot", q.data.bots],
    ["Activity this week (hours)", Math.round(q.data.activity_minutes_7d / 60)],
    ["Mod cases this week", q.data.mod_cases_7d],
    ["Feature requests waiting", q.data.pending_requests],
    ["Admins", q.data.admins],
  ] as const;
  return (
    <div className="stat-grid stat-grid-3">
      {stats.map(([label, value]) => (
        <div key={label} className="stat">
          <span className="stat-label">{label}</span>
          <strong>{value.toLocaleString()}</strong>
        </div>
      ))}
    </div>
  );
}

function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <label className="search">
      <Search size={15} />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label="Search"
      />
    </label>
  );
}

// ------------------------------------------------------------------------------ support
type SupportView = "open" | "mine" | "email" | "answered" | "closed";

function SupportTab({ accounts }: { accounts: AccountAccess }) {
  const load = useServerFn(listSupportTickets);
  const loadGuests = useServerFn(listGuestSupport);
  const { can, myId } = useSiteRanks();
  const [view, setView] = useState<SupportView>("open");
  const [openId, setOpenId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [topic, setTopic] = useState<SupportTopic | "all">("all");
  const q = useQuery({
    queryKey: ["support-tickets", "all"],
    queryFn: () => load({ data: { scope: "all" } }),
    refetchInterval: 15000,
  });
  const guests = useQuery({
    queryKey: ["support-guests"],
    queryFn: () => loadGuests(),
    enabled: can("solve"),
    refetchInterval: 30000,
  });
  if (openId)
    return <TicketThread id={openId} onBack={() => setOpenId(null)} asStaff accounts={accounts} />;
  const all = q.data ?? [];
  const inView = (t: SupportTicket, v: SupportView) =>
    v === "mine"
      ? !!t.claimed_by && t.claimed_by === myId && t.status !== "closed"
      : t.status === v;
  const count = (v: SupportView) => all.filter((t) => inView(t, v)).length;
  const rated = all.filter((t) => t.rating);
  const helped = rated.filter((t) => t.rating === 1).length;
  const needle = search.trim().toLowerCase();
  const wanted = (t: { topic: SupportTopic }, words: string) =>
    (topic === "all" || t.topic === topic) && (!needle || words.toLowerCase().includes(needle));
  const shown = all
    .filter((t) => inView(t, view) && wanted(t, `#${t.number} ${t.subject} ${t.opener_name}`))
    // Whoever has waited longest comes first; everything else is newest first.
    .sort((a, b) =>
      view === "open"
        ? a.updated_at.localeCompare(b.updated_at)
        : b.updated_at.localeCompare(a.updated_at),
    );
  const mails = (guests.data ?? []).filter((g) => wanted(g, `${g.subject} ${g.name} ${g.email}`));
  const source = view === "email" ? guests : q;
  return (
    <div className="page-wide">
      <div className="mp-page admin-switch">
        <Chips
          value={view}
          onChange={setView}
          options={[
            { key: "open", label: "Needs a reply", count: q.data ? count("open") : null },
            { key: "mine", label: "Yours", count: q.data ? count("mine") : null },
            ...(can("solve")
              ? [
                  {
                    key: "email" as const,
                    label: "Reply by email",
                    count: guests.data
                      ? guests.data.filter((g) => g.status === "new").length
                      : null,
                  },
                ]
              : []),
            { key: "answered", label: "Replied", count: q.data ? count("answered") : null },
            { key: "closed", label: "Solved", count: q.data ? count("closed") : null },
          ]}
        />
      </div>
      <div className="toolbar">
        <SearchBox
          value={search}
          onChange={setSearch}
          placeholder={
            view === "email" ? "Search subject, name or email…" : "Search subject, name or #number…"
          }
        />
        <div className="toolbar-select">
          <Select
            size="sm"
            label="Topic"
            value={topic}
            onChange={setTopic}
            options={[
              { value: "all" as const, label: "All topics" },
              ...SUPPORT_TOPICS.map((t) => ({ value: t, label: topicInfo[t].label })),
            ]}
          />
        </div>
        {can("solve") && <ContactButton onSent={setOpenId} />}
      </div>
      {view === "closed" && rated.length > 0 && (
        <p className="muted rate-total">
          {helped} of {rated.length} {rated.length === 1 ? "person" : "people"} who answered said we
          helped.
        </p>
      )}
      {source.error ? (
        <ErrorNote error={source.error} />
      ) : !source.data ? (
        <Spinner />
      ) : !(view === "email" ? mails : shown).length ? (
        <Empty
          icon={<LifeBuoy size={22} />}
          title={
            needle || topic !== "all"
              ? "Nothing matches that"
              : view === "open"
                ? "Everyone has an answer"
                : "Nothing here"
          }
          text={
            view === "email"
              ? "Messages from people who aren't logged in show up here. You answer them by email."
              : view === "open"
                ? "New tickets show up here, longest waiting first."
                : view === "mine"
                  ? "Tickets you take or answer show up here."
                  : "Tickets move here by themselves."
          }
        />
      ) : view === "email" ? (
        <GuestMessages list={mails} />
      ) : (
        <TicketList tickets={shown} onOpen={setOpenId} showOpener />
      )}
    </div>
  );
}

/** Messages from people without an account. New ones first, answered in your own email app. */
function GuestMessages({ list }: { list: GuestSupportRequest[] }) {
  const save = useServerFn(updateGuestSupport);
  const client = useQueryClient();
  const mark = useMutation({
    mutationFn: (v: { id: string; status: GuestSupportRequest["status"] }) => save({ data: v }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["support-guests"] }),
    onError: (e) => toast.error(e.message),
  });
  const sorted = [...list].sort((a, b) => Number(b.status === "new") - Number(a.status === "new"));
  return (
    <div className="card list">
      {sorted.map((g) => (
        <div key={g.id} className="list-row guest-row">
          <div className="post-head">
            <div className="list-grow">
              <strong>{g.subject}</strong>
              <small className="muted">
                {g.name}, {g.email}, {topicInfo[g.topic]?.label ?? g.topic}, {timeAgo(g.created_at)}
              </small>
            </div>
            {g.status !== "new" && (
              <span className="chip">{g.status === "replied" ? "Replied" : "Solved"}</span>
            )}
          </div>
          <p>{g.message}</p>
          <div className="guest-actions">
            <a
              className="btn btn-outline btn-sm"
              href={`mailto:${encodeURIComponent(g.email)}?subject=${encodeURIComponent(`Re: ${g.subject}`)}`}
            >
              Reply by email
            </a>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={mark.isPending}
              onClick={() =>
                mark.mutate({ id: g.id, status: g.status === "new" ? "replied" : "new" })
              }
            >
              {g.status === "new" ? "Mark as replied" : "Move back to new"}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

// --------------------------------------------------------------------------- moderation
function ModerationTab() {
  const [ticket, setTicket] = useState<string | null>(null);
  if (ticket) return <TicketThread id={ticket} onBack={() => setTicket(null)} asStaff />;
  return (
    <>
      <p className="muted">
        Reports from Support and from people who flag a workspace or user. Open the ticket to reply,
        then mark the flag as handled.
      </p>
      <FlagQueue
        scope="site"
        renderExtra={(f) =>
          f.kind === "ticket" && f.target_id ? (
            <button className="text-link" onClick={() => setTicket(f.target_id!)}>
              Open the ticket
            </button>
          ) : null
        }
      />
    </>
  );
}

// ----------------------------------------------------------------------------- accounts
type AccountFilter = "all" | "suspended" | "warned" | "team" | "email";

function AccountsTab({ myId, isAdmin }: { myId: string; isAdmin: boolean }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<AccountFilter>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const load = useServerFn(adminUsers);
  const q = useQuery({
    queryKey: ["admin", "users", search],
    queryFn: () => load({ data: { search } }),
    placeholderData: (previous) => previous,
  });
  const all = q.data ?? [];
  const is: Record<AccountFilter, (u: (typeof all)[number]) => boolean> = {
    all: () => true,
    suspended: (u) => u.suspended,
    warned: (u) => u.warnings > 0,
    team: (u) => u.site_ranks.length > 0,
    email: (u) => !u.providers.length,
  };
  const shown = all.filter(is[filter]);
  return (
    <div className="page-wide">
      <div className="toolbar">
        <SearchBox
          value={search}
          onChange={setSearch}
          placeholder={
            isAdmin ? "Search name, email or Roblox username…" : "Search name or Roblox username…"
          }
        />
      </div>
      <div className="segmented wrap acct-filter" role="tablist">
        {(
          [
            ["all", "Everyone"],
            ["suspended", "Suspended"],
            ["warned", "Warned"],
            ["team", "Mantra team"],
            ["email", "Email only"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={filter === k}
            className={filter === k ? "is-active" : ""}
            onClick={() => setFilter(k)}
          >
            {label} <span className="muted">{all.filter(is[k]).length}</span>
          </button>
        ))}
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data ? (
        <Spinner />
      ) : !shown.length ? (
        <Empty
          icon={<UsersRound size={22} />}
          title="No accounts here"
          text={search ? "Nobody matches that search." : "Nobody is in this list right now."}
        />
      ) : (
        <div className="card list acct-list">
          {shown.map((u) => {
            const name =
              u.display_name ?? (u.roblox_username ? `@${u.roblox_username}` : "No name yet");
            const signIn =
              u.providers.map((p) => (p === "discord" ? "Discord" : "Roblox")).join(" and ") ||
              "email";
            return (
              <button key={u.id} className="list-row acct-row" onClick={() => setOpenId(u.id)}>
                <Avatar name={u.display_name ?? "?"} src={u.avatar_url} size={40} />
                <span className="list-grow">
                  <strong>
                    {name}
                    {u.id === myId ? " (you)" : ""}
                  </strong>
                  <small>
                    {u.email ?? (u.roblox_username ? `@${u.roblox_username}` : "Not verified")}
                  </small>
                </span>
                <small className="muted acct-when">
                  Uses {signIn}, joined {timeAgo(u.created_at)}
                </small>
                <span className="acct-chips">
                  {u.suspended && <span className="chip chip-bad">Suspended</span>}
                  {!u.suspended && u.warnings > 0 && (
                    <span className="chip chip-pending">
                      {u.warnings === 1 ? "1 warning" : `${u.warnings} warnings`}
                    </span>
                  )}
                  {u.site_ranks.length > 0 && (
                    <span className="chip chip-active">{rankNames(u.site_ranks)}</span>
                  )}
                  <span className="chip">{(u.plan ?? "free").replace(/-/g, " ")}</span>
                </span>
                <ChevronRight size={16} className="acct-go" />
              </button>
            );
          })}
        </div>
      )}
      <p className="field-hint">
        Open an account to warn or suspend it
        {isAdmin ? ", change its ranks or plan, reset its PIN or delete it" : ""}. Suspended people
        can still open a support ticket to appeal.
      </p>
      <AccountSheet userId={openId} myId={myId} isAdmin={isAdmin} onClose={() => setOpenId(null)} />
    </div>
  );
}

// --------------------------------------------------------------------------- workspaces
function WorkspacesTab({ isAdmin }: { isAdmin: boolean }) {
  const { can } = useSiteRanks();
  const [search, setSearch] = useState("");
  const load = useServerFn(adminWorkspaces);
  const setPlan = useServerFn(adminSetPlan);
  const remove = useServerFn(adminDeleteWorkspace);
  const suspend = useServerFn(suspendWorkspace);
  const memberLimit = useServerFn(adminSetMemberLimit);
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["admin", "workspaces", search],
    queryFn: () => load({ data: { search } }),
  });
  const plans = usePlanOptions();
  const refresh = (msg: string) => {
    toast.success(msg);
    // Workspace pages, plan tabs and the admin tables all read this: refresh everything.
    void client.invalidateQueries();
  };
  const plan = useMutation({
    mutationFn: (v: { workspaceId: string; plan: string }) => setPlan({ data: v }),
    onSuccess: () => refresh("Plan updated."),
    onError: (e) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: (workspaceId: string) => remove({ data: { workspaceId } }),
    onSuccess: () => refresh("Workspace deleted."),
    onError: (e) => toast.error(e.message),
  });
  const sus = useMutation({
    mutationFn: (v: { workspaceId: string; suspend: boolean; reason?: string }) =>
      suspend({ data: v }),
    onSuccess: (_r, v) => refresh(v.suspend ? "Workspace suspended." : "Workspace restored."),
    onError: (e) => toast.error(e.message),
  });
  const ml = useMutation({
    mutationFn: (v: { workspaceId: string; limit: number | null }) => memberLimit({ data: v }),
    onSuccess: () => refresh("People limit updated."),
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="page-wide">
      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="Search workspaces…" />
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data ? (
        <Spinner />
      ) : (
        <div className="table-wrap card">
          <table className="table">
            <thead>
              <tr>
                <th>Workspace</th>
                <th>Owner</th>
                <th>People</th>
                <th>Plan</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {q.data.map((w) => (
                <tr key={w.id} className={w.suspended_at ? "is-suspended" : ""}>
                  <td>
                    <div className="person">
                      <span>
                        <Link
                          to="/w/$workspaceId"
                          params={{ workspaceId: w.id }}
                          className="table-link"
                        >
                          {w.name}
                        </Link>
                        <small>
                          {w.roblox_group_name ?? "No group"},{" "}
                          {w.bot_connected_at ? "bot connected" : "no bot"}
                          {w.suspended_at ? ", suspended" : ""}
                        </small>
                      </span>
                    </div>
                  </td>
                  <td>{w.owner_name ?? "Unknown"}</td>
                  <td>
                    {w.members}
                    {isAdmin && (
                      <input
                        className="cell-input"
                        type="number"
                        min={1}
                        max={100000}
                        key={w.member_limit_override ?? "plan"}
                        defaultValue={w.member_limit_override ?? ""}
                        placeholder="Plan limit"
                        title="Leave empty to use the plan's own limit"
                        aria-label="People limit"
                        onBlur={(e) => {
                          const raw = e.target.value.trim();
                          const limit = raw === "" ? null : Number(raw);
                          if (limit === w.member_limit_override) return;
                          if (limit !== null && (!Number.isInteger(limit) || limit < 1)) {
                            toast.error("Use 1 or more, or leave it empty for the plan limit.");
                            e.target.value = String(w.member_limit_override ?? "");
                            return;
                          }
                          ml.mutate({ workspaceId: w.id, limit });
                        }}
                      />
                    )}
                  </td>
                  <td>
                    {isAdmin ? (
                      <div className="cell-select">
                        <Select
                          size="sm"
                          label="Plan"
                          value={w.plan}
                          onChange={(v) => plan.mutate({ workspaceId: w.id, plan: v })}
                          options={plans.options}
                        />
                      </div>
                    ) : (
                      <span className="chip">{plans.name(w.plan)}</span>
                    )}
                  </td>
                  <td>
                    <div className="row-actions">
                      {!can("decide") ? null : w.suspended_at ? (
                        <button
                          className="btn btn-outline btn-sm"
                          onClick={() => sus.mutate({ workspaceId: w.id, suspend: false })}
                        >
                          <Undo2 size={14} /> Restore
                        </button>
                      ) : (
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            void asked(`Suspend ${w.name}?`, {
                              body: "Members will see the reason you give.",
                              confirmLabel: "Suspend",
                              danger: true,
                              input: { placeholder: "Why?", required: true, multiline: true },
                            }).then(
                              (reason) =>
                                reason && sus.mutate({ workspaceId: w.id, suspend: true, reason }),
                            )
                          }
                        >
                          <Ban size={14} /> Suspend
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          className="icon-btn bad"
                          aria-label="Delete workspace"
                          onClick={() =>
                            void asked(`Delete ${w.name}?`, {
                              body: "Everything in it is deleted for everyone. This can't be undone.",
                              confirmLabel: "Delete forever",
                              danger: true,
                              input: { match: w.name },
                            }).then((v) => v !== null && del.mutate(w.id))
                          }
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!q.data.length && <p className="muted pad">No workspaces match.</p>}
        </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------------------------- plans
/** Every plan as dropdown options, for the account and workspace plan pickers. */
function usePlanOptions() {
  const load = useServerFn(getPlanLimits);
  const q = useQuery({ queryKey: ["plan-limits"], queryFn: () => load() });
  const options = (q.data ?? []).map((p) => ({
    value: p.plan,
    label: planLabel(p),
    hint: p.is_public ? undefined : "Custom, not on the pricing page",
  }));
  const name = (id: string) =>
    planLabel(
      q.data?.find((p) => p.plan === id),
      id,
    );
  return { options: options.length ? options : fallbackPlans, name };
}
const fallbackPlans = [
  { value: "free", label: "Free", hint: undefined },
  { value: "pro", label: "Pro", hint: undefined },
  { value: "ultra", label: "Ultra", hint: undefined },
];

function PlansTab() {
  const load = useServerFn(getPlanLimits);
  const create = useServerFn(adminCreatePlan);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["plan-limits"], queryFn: () => load() });
  const [creating, setCreating] = useState(false);
  const [base, setBase] = useState<PlanTier>("pro");
  const make = useMutation({
    mutationFn: (v: { plan: string; name: string; is_public: boolean }) =>
      create({ data: { ...v, base_tier: base } }),
    onSuccess: () => {
      toast.success("Plan created. Set its limits below.");
      setCreating(false);
      void client.invalidateQueries();
    },
    onError: (e) => toast.error(e.message),
  });
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <Spinner />;
  if (!q.data.length)
    return <Empty title="No plans yet" text="Run docs/database.sql to create them." />;
  return (
    <div className="portal-stack">
      <div className="note note-info">
        <strong>One place for plans</strong>
        <span>
          Prices, limits and features you save here show up straight away on the pricing page, in
          every workspace's Plan tab and in the bot.
        </span>
      </div>
      <div className="toolbar">
        <button className="btn btn-light btn-sm" onClick={() => setCreating(true)}>
          <Plus size={14} /> New custom plan
        </button>
      </div>
      <div className="plan-grid">
        {q.data.map((p) => (
          <PlanCard key={p.plan} p={p} />
        ))}
      </div>
      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="New custom plan"
        description="Starts as a copy of the plan it's based on. You can change everything after."
      >
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            make.mutate({
              plan: String(f.get("plan")).trim().toLowerCase(),
              name: String(f.get("name")).trim(),
              is_public: f.get("public") === "on",
            });
          }}
        >
          <div className="form-row">
            <Field label="Name">
              <input name="name" required maxLength={40} placeholder="Freshway Partner" />
            </Field>
            <Field label="Plan id" hint="Lowercase letters, numbers and dashes.">
              <input
                name="plan"
                required
                pattern="[a-z0-9-]{2,24}"
                maxLength={24}
                placeholder="freshway-partner"
              />
            </Field>
          </div>
          <Field label="Based on" block hint="Decides which API endpoints it unlocks.">
            <Select
              label="Based on"
              value={base}
              onChange={setBase}
              options={[
                { value: "free", label: "Free" },
                { value: "pro", label: "Pro" },
                { value: "ultra", label: "Ultra" },
              ]}
            />
          </Field>
          <label className="check-row">
            <input type="checkbox" name="public" />
            <span>Show it on the pricing page (leave off for a private deal)</span>
          </label>
          <div className="form-actions">
            <button className="btn btn-light" disabled={make.isPending}>
              Create plan
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

/** One plan, edited as a draft and saved in one go. */
function PlanCard({ p }: { p: PlanLimits }) {
  const update = useServerFn(adminUpdatePlanLimits);
  const remove = useServerFn(adminDeletePlan);
  const client = useQueryClient();
  const [draft, setDraft] = useState<PlanLimits>(p);
  useEffect(() => setDraft(p), [p]);
  const builtIn = ["free", "pro", "ultra"].includes(p.plan);
  const dirty = JSON.stringify(draft) !== JSON.stringify(p);
  const set = (v: Partial<PlanLimits>) => setDraft((d) => ({ ...d, ...v }));
  const save = useMutation({
    mutationFn: () => {
      const { plan, ...rest } = draft;
      const values = {
        name: rest.name?.trim() || planLabel(p),
        price: rest.price?.trim() || "Ask us",
        // Only when changed, so plans still save before the v21 database update.
        ...(rest.robux_price !== p.robux_price ? { robux_price: rest.robux_price } : {}),
        ...(rest.robux_link !== p.robux_link
          ? { robux_link: rest.robux_link?.trim() || null }
          : {}),
        tagline: rest.tagline?.trim() || null,
        base_tier: rest.base_tier,
        is_public: rest.is_public,
        sort: rest.sort,
        highlights: rest.highlights.map((h) => h.trim()).filter(Boolean),
        max_workspaces: rest.max_workspaces,
        max_members: rest.max_members,
        api_requests_per_day: rest.api_requests_per_day,
        max_custom_commands: rest.max_custom_commands,
        ...Object.fromEntries(PLAN_FEATURES.map((f) => [f.key, !!draft[f.key]])),
      };
      return update({ data: { plan, values: values as never } });
    },
    onSuccess: () => {
      toast.success(`${planLabel(draft)} saved.`);
      // Plans feed the pricing page, workspace plan tabs and admin tables: refresh them all.
      void client.invalidateQueries();
    },
    onError: (e) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: () => remove({ data: { plan: p.plan } }),
    onSuccess: () => {
      toast.success("Plan deleted. Anyone on it is back on Free.");
      void client.invalidateQueries();
    },
    onError: (e) => toast.error(e.message),
  });
  const num = (
    key: "max_workspaces" | "max_members" | "api_requests_per_day" | "max_custom_commands",
    nullable: boolean,
  ) => (
    <input
      className="cell-input"
      type="number"
      min={0}
      value={draft[key] ?? ""}
      placeholder={nullable ? "Unlimited" : "0"}
      aria-label={key}
      onChange={(e) =>
        set({
          [key]:
            e.target.value === "" ? (nullable ? null : 0) : Math.max(0, Number(e.target.value)),
        } as Partial<PlanLimits>)
      }
    />
  );
  return (
    <section className={`card section-card plan-edit ${dirty ? "is-dirty" : ""}`}>
      <div className="card-head">
        <div>
          <h2>{planLabel(draft)}</h2>
          <p>
            <code>{p.plan}</code>, based on {draft.base_tier}
            {draft.is_public ? "" : ", private"}
          </p>
        </div>
        {!builtIn && (
          <button
            className="icon-btn bad"
            aria-label={`Delete ${planLabel(p)}`}
            onClick={() =>
              void confirmed(`Delete ${planLabel(p)}?`, {
                body: "Workspaces and accounts on it go back to Free.",
                confirmLabel: "Delete plan",
                danger: true,
              }).then((ok) => ok && del.mutate())
            }
          >
            <Trash2 size={15} />
          </button>
        )}
      </div>
      <div className="form">
        <div className="form-row">
          <Field label="Name">
            <input
              value={draft.name ?? ""}
              maxLength={40}
              onChange={(e) => set({ name: e.target.value })}
            />
          </Field>
          <Field label="Price" hint="Shown as is, for example $4.99">
            <input
              value={draft.price ?? ""}
              maxLength={30}
              onChange={(e) => set({ price: e.target.value })}
            />
          </Field>
        </div>
        {draft.base_tier !== "free" && (
          <div className="form-row">
            <Field
              label="Price in Robux (optional)"
              hint="Empty means it can't be paid with Robux."
            >
              <input
                type="number"
                min={1}
                max={10000000}
                value={draft.robux_price ?? ""}
                onChange={(e) => set({ robux_price: Math.round(Number(e.target.value)) || null })}
              />
            </Field>
            <Field label="Roblox link (optional)" hint="The game pass or item people buy.">
              <input
                type="url"
                value={draft.robux_link ?? ""}
                maxLength={300}
                placeholder="https://www.roblox.com/game-pass/..."
                onChange={(e) => set({ robux_link: e.target.value || null })}
              />
            </Field>
          </div>
        )}
        <Field label="One line about it">
          <input
            value={draft.tagline ?? ""}
            maxLength={160}
            onChange={(e) => set({ tagline: e.target.value })}
          />
        </Field>
      </div>
      <div className="settings-list">
        <div className="setting">
          <div>
            <strong>On the pricing page</strong>
            <p>Off keeps it private, for deals you set up by hand.</p>
          </div>
          <Toggle
            label="On the pricing page"
            checked={draft.is_public}
            onChange={(v) => set({ is_public: v })}
          />
        </div>
        {!builtIn && (
          <div className="setting">
            <div>
              <strong>Based on</strong>
              <p>Decides which API endpoints it unlocks.</p>
            </div>
            <div className="cell-select">
              <Select
                size="sm"
                label="Based on"
                value={draft.base_tier}
                onChange={(v) => set({ base_tier: v })}
                options={[
                  { value: "free", label: "Free" },
                  { value: "pro", label: "Pro" },
                  { value: "ultra", label: "Ultra" },
                ]}
              />
            </div>
          </div>
        )}
        <div className="setting">
          <div>
            <strong>Workspaces per person</strong>
            <p>Empty means unlimited.</p>
          </div>
          {num("max_workspaces", true)}
        </div>
        <div className="setting">
          <div>
            <strong>People per workspace</strong>
            <p>Empty means unlimited.</p>
          </div>
          {num("max_members", true)}
        </div>
        <div className="setting">
          <div>
            <strong>API requests per day</strong>
          </div>
          {num("api_requests_per_day", false)}
        </div>
        {PLAN_FEATURES.map((f) => (
          <div className="setting" key={f.key}>
            <div>
              <strong>{f.label}</strong>
              <p>{f.text}</p>
            </div>
            <Toggle
              label={f.label}
              checked={!!draft[f.key]}
              onChange={(v) => set({ [f.key]: v } as Partial<PlanLimits>)}
            />
          </div>
        ))}
        {draft.custom_commands && (
          <div className="setting">
            <div>
              <strong>Custom commands allowed</strong>
            </div>
            {num("max_custom_commands", false)}
          </div>
        )}
        <div className="setting setting-stack">
          <div>
            <strong>Extra lines on the pricing card</strong>
            <p>One per line. Limits and switches above are listed for you.</p>
          </div>
          <textarea
            rows={3}
            value={draft.highlights.join("\n")}
            onChange={(e) => set({ highlights: e.target.value.split("\n").slice(0, 12) })}
          />
        </div>
      </div>
      <div className="form-actions">
        {dirty && (
          <button className="btn btn-ghost btn-sm" onClick={() => setDraft(p)}>
            Discard
          </button>
        )}
        <button
          className="btn btn-light btn-sm"
          disabled={!dirty || save.isPending}
          onClick={() => save.mutate()}
        >
          {save.isPending ? "Saving…" : "Save plan"}
        </button>
      </div>
    </section>
  );
}

// ----------------------------------------------------------------------------- requests
const statusOptions = [
  { value: "submitted", label: "Waiting for review" },
  { value: "approved", label: "Approved" },
  { value: "building", label: "Being built" },
  { value: "shipped", label: "Live" },
  { value: "declined", label: "Declined" },
] as const;

function RequestsTab() {
  const load = useServerFn(listFeatureRequests);
  const review = useServerFn(reviewFeatureRequest);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["feature-requests", "all"], queryFn: () => load({ data: {} }) });
  const act = useMutation({
    mutationFn: (v: { id: string; status: FeatureRequest["status"]; note?: string }) =>
      review({ data: v }),
    onSuccess: () => {
      toast.success("Updated. The workspace sees the new status.");
      void client.invalidateQueries();
    },
    onError: (e) => toast.error(e.message),
  });
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <Spinner />;
  if (!q.data.length)
    return <Empty title="No requests yet" text="Ultra workspaces can request custom features." />;
  return (
    <div className="card list">
      {q.data.map((r) => (
        <div key={r.id} className="list-row list-top">
          <div className="list-grow">
            <strong>
              #{r.number} {r.title}
            </strong>
            <small>
              {r.workspace?.name ?? "Workspace"}, {r.kind === "bot" ? "Bot" : "Website"},{" "}
              {timeAgo(r.created_at)}
            </small>
            <p className="request-details">{r.details}</p>
            {r.admin_note && <small>Note: {r.admin_note}</small>}
          </div>
          <div className="cell-select">
            <Select
              size="sm"
              label="Status"
              value={r.status}
              options={[...statusOptions]}
              onChange={(v) => {
                if (v !== "declined" && v !== "approved") {
                  act.mutate({ id: r.id, status: v });
                  return;
                }
                void asked(v === "approved" ? "Approve this request?" : "Decline this request?", {
                  body: "Optional: a note the workspace will see.",
                  kind: v === "approved" ? "approve" : "decline",
                  about: { label: r.workspace?.name ?? "Workspace", text: r.title },
                  confirmLabel: v === "approved" ? "Approve" : "Decline",
                  danger: v === "declined",
                  input: { multiline: true, placeholder: "Note for the workspace" },
                }).then((note) => {
                  if (note === null) return;
                  act.mutate({ id: r.id, status: v, ...(note ? { note } : {}) });
                });
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------------ announcements
function AnnouncementsTab() {
  const load = useServerFn(adminListSiteAnnouncements);
  const save = useServerFn(adminSaveSiteAnnouncement);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["site-announcements", "admin"], queryFn: () => load() });
  const [open, setOpen] = useState(false);
  const [tone, setTone] = useState<"info" | "warning" | "success">("info");
  const act = useMutation({
    mutationFn: (v: Parameters<typeof save>[0]["data"]) => save({ data: v }),
    onSuccess: () => {
      void client.invalidateQueries();
      setOpen(false);
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="page-wide">
      <div className="section-row">
        <p className="muted">Shown at the top of everyone's dashboard while they're on.</p>
        <button className="btn btn-light btn-sm" onClick={() => setOpen(true)}>
          <Plus size={14} /> New notice
        </button>
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data ? (
        <Spinner />
      ) : !q.data.length ? (
        <Empty
          icon={<Megaphone size={22} />}
          title="No notices"
          text="Post one for maintenance, new features or anything else."
        />
      ) : (
        <div className="card list">
          {q.data.map((a) => (
            <div key={a.id} className="list-row">
              <span className={`banner-dot tone-${a.tone}`} />
              <div className="list-grow">
                <strong>{a.title}</strong>
                <small>
                  {a.body || "No extra text"}, {timeAgo(a.created_at)}
                </small>
              </div>
              <Toggle
                label="Showing"
                checked={a.active}
                onChange={(v) => act.mutate({ id: a.id, active: v })}
              />
              <button
                className="icon-btn bad"
                aria-label="Delete notice"
                onClick={() =>
                  void confirmed("Delete this dashboard notice?", {
                    body: "It disappears from every dashboard right away.",
                    confirmLabel: "Delete",
                    danger: true,
                  }).then((ok) => ok && act.mutate({ id: a.id, remove: true }))
                }
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </div>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="New dashboard notice">
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            act.mutate({ title: String(f.get("title")), body: String(f.get("body") ?? ""), tone });
          }}
        >
          <Field label="Title">
            <input
              name="title"
              required
              minLength={2}
              maxLength={120}
              placeholder="Maintenance tonight at 22:00 UTC"
            />
          </Field>
          <Field label="Details">
            <textarea name="body" rows={3} maxLength={1000} />
          </Field>
          <Field label="Style" block>
            <Select
              label="Style"
              value={tone}
              onChange={setTone}
              options={[
                { value: "info", label: "Info", hint: "Something good to know" },
                { value: "warning", label: "Warning", hint: "Downtime or a change" },
                { value: "success", label: "Good news", hint: "Something to celebrate" },
              ]}
            />
          </Field>
          <div className="form-actions">
            <button className="btn btn-light" disabled={act.isPending}>
              Post notice
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// ------------------------------------------------------------------------ plan inquiries
function InquiriesTab() {
  const load = useServerFn(adminListPlanInquiries);
  const save = useServerFn(adminUpdatePlanInquiry);
  const client = useQueryClient();
  const key = ["admin", "plan-inquiries"];
  const q = useQuery({ queryKey: key, queryFn: () => load() });
  const act = useMutation({
    mutationFn: (v: { id: string; status: PlanInquiry["status"] }) => save({ data: v }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: key });
      toast.success("Updated.");
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="page-wide">
      <p className="muted">
        People who asked about Pro or Ultra on the pricing page. Reply by email, then set the status
        here.
      </p>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data ? (
        <Spinner />
      ) : !q.data.length ? (
        <Empty
          icon={<InboxIcon size={22} />}
          title="No plan inquiries yet"
          text="When someone uses the Ask about Pro or Ask about Ultra button on the pricing page, it shows up here."
        />
      ) : (
        <div className="feed">
          {q.data.map((r) => (
            <article key={r.id} className="card post">
              <div className="post-head">
                <div className="list-grow">
                  <strong>{r.name}</strong>
                  <small className="muted">
                    <a className="link" href={`mailto:${r.email}`}>
                      {r.email}
                    </a>
                    , {timeAgo(r.created_at)}
                  </small>
                </div>
                <span className={`chip ${r.plan === "ultra" ? "chip-plan" : ""}`}>
                  {r.plan === "ultra" ? "Ultra" : "Pro"}
                </span>
                <Select
                  size="sm"
                  label={`Status for ${r.name}`}
                  value={r.status}
                  options={[
                    { value: "new", label: "New" },
                    { value: "replied", label: "Replied" },
                    { value: "closed", label: "Closed" },
                  ]}
                  onChange={(v) => act.mutate({ id: r.id, status: v as PlanInquiry["status"] })}
                />
              </div>
              {r.group_name && <p className="muted">Group: {r.group_name}</p>}
              <p className="post-body">{r.message}</p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------- configure
function ConfigureTab() {
  const load = useServerFn(adminSetupStatus);
  const update = useServerFn(adminUpdateSettings);
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["admin", "setup"],
    queryFn: () => load(),
    refetchInterval: 15000,
  });
  const [clientId, setClientId] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (v: { discordClientId: string | null; dismiss: boolean }) => update({ data: v }),
    onSuccess: () => {
      toast.success("Saved.");
      void client.invalidateQueries();
    },
    onError: (e) => toast.error(e.message),
  });
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <Spinner />;
  const done = q.data.checks.filter((c) => c.done).length;
  return (
    <div className="two-col">
      <section className="card">
        <div className="card-head">
          <div>
            <h2>{q.data.complete ? "All set" : "Finish setting up Mantra"}</h2>
            <p>
              {q.data.complete
                ? "Sign-in, the bot and the database are all working."
                : `${done} of ${q.data.checks.length} done.`}
            </p>
          </div>
        </div>
        {q.data.checks.map((c) => (
          <div key={c.id} className={`setup-check ${c.done ? "is-done" : ""}`}>
            {c.done ? <Check size={17} /> : <Circle size={17} />}
            <div>
              <strong>{c.label}</strong>
              <p>{c.help}</p>
            </div>
          </div>
        ))}
      </section>
      <section className="card">
        <div className="card-head">
          <div>
            <h2>Discord bot</h2>
            <p>Used for the "Invite bot" button in every workspace.</p>
          </div>
        </div>
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({
              discordClientId: (clientId ?? q.data.discordClientId) || null,
              dismiss: false,
            });
          }}
        >
          <Field
            label="Application ID"
            hint="Discord Developer Portal → your app → General Information. This is public, not a secret."
          >
            <input
              value={clientId ?? q.data.discordClientId}
              onChange={(e) => setClientId(e.target.value.replace(/\D/g, ""))}
              inputMode="numeric"
              placeholder="123456789012345678"
            />
          </Field>
          <p className="field-hint">
            The bot token, the Supabase service key and MANTRA_TOKEN_KEY are secrets. They live in
            the bot's .env and the website's server settings, never in this form.
          </p>
          <div className="form-actions">
            <button className="btn btn-light" disabled={save.isPending}>
              Save
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
