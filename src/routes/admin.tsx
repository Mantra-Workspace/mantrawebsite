import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import {
  Ban,
  Check,
  Circle,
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
  Server,
  Settings2,
  SlidersHorizontal,
  Tag,
  Undo2,
  UserRound,
  UsersRound,
} from "lucide-react";
import {
  LegalTab,
  MantraWorkspaceTab,
  MessagesTab,
  PicturesTab,
  SiteTab,
  TeamTab,
} from "@/components/mantra/admin-site";
import { toast } from "sonner";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { SiteNav } from "@/components/mantra/site-chrome";
import { useDisplayName } from "@/components/mantra/user-menu";
import {
  Avatar,
  Empty,
  ErrorNote,
  Field,
  Modal,
  Spinner,
  Toggle,
  timeAgo,
} from "@/components/mantra/ui";
import { Select } from "@/components/mantra/controls";
import { FlagQueue } from "@/components/mantra/flags";
import { TicketList, TicketThread } from "@/components/mantra/support";
import {
  adminDeleteWorkspace,
  adminOverview,
  adminSetPlan,
  adminSetAccountPlan,
  adminSetSiteRole,
  adminUsers,
  adminWorkspaces,
  getMe,
  type SiteRole,
} from "@/lib/mantra/admin.functions";
import { adminSetupStatus, adminUpdateSettings } from "@/lib/mantra/setup.functions";
import { listSupportTickets } from "@/lib/mantra/support.functions";
import {
  adminListSiteAnnouncements,
  adminSaveSiteAnnouncement,
  adminSetMemberLimit,
  adminSetWorkspaceLimit,
  adminUpdatePlanLimits,
  getPlanLimits,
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

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Portal · Mantra" }, { name: "robots", content: "noindex" }] }),
  validateSearch: (search: Record<string, unknown>): { tab?: Tab } =>
    typeof search["tab"] === "string" && search["tab"] in tabLabel
      ? { tab: search["tab"] as Tab }
      : {},
  component: PortalPage,
});

type Tab =
  | "overview"
  | "site"
  | "team"
  | "legal"
  | "mantra"
  | "pictures"
  | "messages"
  | "support"
  | "moderation"
  | "accounts"
  | "workspaces"
  | "plans"
  | "requests"
  | "inquiries"
  | "announcements"
  | "configure";

const tabLabel: Record<Tab, string> = {
  overview: "Overview",
  site: "Site controls",
  team: "Team page",
  legal: "Legal pages",
  mantra: "Mantra workspace",
  pictures: "Pictures",
  messages: "Messages",
  support: "Support",
  moderation: "Moderation",
  accounts: "Accounts",
  workspaces: "Workspaces",
  plans: "Plans",
  requests: "Requests",
  inquiries: "Plan inquiries",
  announcements: "Announcements",
  configure: "Configure",
};
// Which site role can open each tab. Every action is checked again by the database.
const minRole: Record<Tab, Exclude<SiteRole, null>> = {
  overview: "staff",
  site: "admin",
  team: "admin",
  legal: "admin",
  mantra: "admin",
  pictures: "moderator",
  messages: "admin",
  support: "staff",
  moderation: "moderator",
  accounts: "moderator",
  workspaces: "moderator",
  plans: "admin",
  requests: "admin",
  inquiries: "admin",
  announcements: "admin",
  configure: "admin",
};
const level = { staff: 1, moderator: 2, admin: 3 } as const;
const planName = { free: "Free", pro: "Pro", ultra: "Ultra" } as const;
const tabIcon: Record<Tab, typeof LayoutGrid> = {
  overview: Gauge,
  site: SlidersHorizontal,
  team: UsersRound,
  legal: Scale,
  mantra: Server,
  pictures: ImageIcon,
  messages: Send,
  support: LifeBuoy,
  moderation: Flag,
  accounts: UserRound,
  workspaces: LayoutGrid,
  plans: Tag,
  requests: Lightbulb,
  inquiries: InboxIcon,
  announcements: Megaphone,
  configure: Settings2,
};
/** The side nav: one group per portal. Each person sees the groups their site role opens. */
const groups: { title: string; tabs: Tab[] }[] = [
  { title: "Staff portal", tabs: ["overview", "support"] },
  { title: "Moderation portal", tabs: ["moderation", "pictures", "accounts", "workspaces"] },
  {
    title: "Admin portal",
    tabs: [
      "site",
      "messages",
      "announcements",
      "team",
      "legal",
      "mantra",
      "plans",
      "requests",
      "inquiries",
      "configure",
    ],
  },
];
const roleTitle = {
  staff: "Staff portal",
  moderator: "Moderation portal",
  admin: "Admin portal",
} as const;

function PortalPage() {
  const { user, ready } = useMantraAuth();
  const navigate = useNavigate();
  const me = useServerFn(getMe);
  const meQ = useQuery({ queryKey: ["me", user?.id], queryFn: () => me(), enabled: !!user });
  const tab: Tab = Route.useSearch().tab ?? "overview";
  const setTab = (t: Tab) =>
    navigate({ to: "/admin", search: t === "overview" ? {} : { tab: t }, replace: true });

  useEffect(() => {
    if (ready && !user) navigate({ to: "/auth", search: { next: "/admin" } });
  }, [ready, user, navigate]);

  const role = meQ.data?.siteRole ?? null;
  const tabs = role
    ? (Object.keys(tabLabel) as Tab[]).filter((t) => level[role] >= level[minRole[t]])
    : [];
  const current = tabs.includes(tab) ? tab : "overview";

  return (
    <div className="site">
      <SiteNav />
      <main className="dash-main">
        {!ready || meQ.isPending ? (
          <Spinner />
        ) : !role ? (
          <div className="empty">
            <h3>Page not found</h3>
            <p>This page doesn't exist or you don't have access to it.</p>
            <Link to="/dashboard" className="btn btn-light btn-sm">
              Back to workspaces
            </Link>
          </div>
        ) : (
          <div className="portal">
            <aside className="portal-side" aria-label="Portal">
              {groups.map((g) => {
                const visible = g.tabs.filter((t) => tabs.includes(t));
                if (!visible.length) return null;
                return (
                  <div key={g.title} className="portal-group">
                    <span className="side-label">{g.title}</span>
                    {visible.map((t) => {
                      const Icon = tabIcon[t];
                      return (
                        <button
                          key={t}
                          className={`side-item ${current === t ? "is-active" : ""}`}
                          onClick={() => setTab(t)}
                        >
                          <Icon size={16} strokeWidth={1.8} />
                          {tabLabel[t]}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </aside>
            <div className="portal-main" key={current}>
              {current === "overview" ? (
                <PortalHero role={role} />
              ) : (
                <div className="portal-title">
                  <span className="eyebrow">
                    {groups.find((g) => g.tabs.includes(current))?.title}
                  </span>
                  <h1>{tabLabel[current]}</h1>
                </div>
              )}
              {current === "overview" && <Overview />}
              {current === "support" && <SupportTab />}
              {current === "moderation" && <ModerationTab />}
              {current === "accounts" && (
                <AccountsTab myId={meQ.data!.userId} isAdmin={role === "admin"} />
              )}
              {current === "workspaces" && <WorkspacesTab isAdmin={role === "admin"} />}
              {current === "plans" && <PlansTab />}
              {current === "requests" && <RequestsTab />}
              {current === "inquiries" && <InquiriesTab />}
              {current === "announcements" && <AnnouncementsTab />}
              {current === "configure" && <ConfigureTab />}
              {current === "site" && <SiteTab />}
              {current === "team" && <TeamTab />}
              {current === "legal" && <LegalTab />}
              {current === "mantra" && <MantraWorkspaceTab />}
              {current === "pictures" && <PicturesTab />}
              {current === "messages" && <MessagesTab />}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function PortalHero({ role }: { role: Exclude<SiteRole, null> }) {
  const { name, avatar } = useDisplayName();
  const load = useServerFn(adminOverview);
  const q = useQuery({ queryKey: ["admin", "overview"], queryFn: () => load() });
  const d = q.data;
  const stats = [
    { label: "Open tickets", value: d?.open_tickets, icon: LifeBuoy },
    { label: "Flags to review", value: d?.open_flags, icon: Flag },
    { label: "Workspaces", value: d?.workspaces, icon: LayoutGrid },
    { label: "Accounts", value: d?.users, icon: UsersRound },
  ];
  return (
    <section className="portal-hero">
      <div className="portal-hero-top">
        <Avatar name={name} src={avatar} size={64} />
        <div>
          <span className="eyebrow">{roleTitle[role]}</span>
          <h1>Hey, {name.split(" ")[0]}</h1>
          <p>You're signed in as Mantra {role}.</p>
        </div>
      </div>
      <div className="portal-stats">
        {stats.map((s) => (
          <div key={s.label} className="portal-stat">
            <s.icon size={17} />
            <strong>{s.value === undefined ? "–" : s.value.toLocaleString()}</strong>
            <span>{s.label}</span>
          </div>
        ))}
      </div>
    </section>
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
function SupportTab() {
  const load = useServerFn(listSupportTickets);
  const [filter, setFilter] = useState<"open" | "answered" | "closed" | "all">("open");
  const [openId, setOpenId] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["support-tickets", "all"],
    queryFn: () => load({ data: { scope: "all" } }),
    refetchInterval: 15000,
  });
  if (openId) return <TicketThread id={openId} onBack={() => setOpenId(null)} asStaff />;
  const all = q.data ?? [];
  const count = (s: "open" | "answered" | "closed") => all.filter((t) => t.status === s).length;
  const shown = all.filter((t) => filter === "all" || t.status === filter);
  return (
    <div className="page-wide">
      <div className="segmented wrap" role="tablist">
        {(
          [
            ["open", `Waiting on staff (${count("open")})`],
            ["answered", `Replied (${count("answered")})`],
            ["closed", `Finished (${count("closed")})`],
            ["all", "All"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={filter === k}
            className={filter === k ? "is-active" : ""}
            onClick={() => setFilter(k)}
          >
            {label}
          </button>
        ))}
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data ? (
        <Spinner />
      ) : !shown.length ? (
        <Empty icon={<LifeBuoy size={22} />} title="Nothing here" text="No tickets in this list." />
      ) : (
        <TicketList tickets={shown} onOpen={setOpenId} showOpener />
      )}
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
        Reports from Support Central and from people who flag a workspace or user. Open the ticket
        to reply, then mark the flag as handled.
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
const roleOptions = [
  { value: "none", label: "No site role" },
  { value: "staff", label: "Staff", hint: "Answers support tickets" },
  { value: "moderator", label: "Moderator", hint: "Reviews flags and can view workspaces" },
  { value: "admin", label: "Admin", hint: "Everything" },
] as const;

function AccountsTab({ myId, isAdmin }: { myId: string; isAdmin: boolean }) {
  const [search, setSearch] = useState("");
  const load = useServerFn(adminUsers);
  const setRole = useServerFn(adminSetSiteRole);
  const setLimit = useServerFn(adminSetWorkspaceLimit);
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["admin", "users", search],
    queryFn: () => load({ data: { search } }),
  });
  const role = useMutation({
    mutationFn: (v: { userId: string; role: "admin" | "moderator" | "staff" | "none" }) =>
      setRole({ data: v }),
    onSuccess: () => {
      toast.success("Role updated.");
      client.invalidateQueries({ queryKey: ["admin"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const setAccountPlan = useServerFn(adminSetAccountPlan);
  const accountPlan = useMutation({
    mutationFn: (v: { userId: string; plan: "free" | "pro" | "ultra" }) =>
      setAccountPlan({ data: v }),
    onSuccess: () => {
      toast.success("Plan updated.");
      client.invalidateQueries({ queryKey: ["admin", "users"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const limit = useMutation({
    mutationFn: (v: { userId: string; limit: number | null }) => setLimit({ data: v }),
    onSuccess: () => toast.success("Workspace limit updated."),
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="page-wide">
      <div className="toolbar">
        <SearchBox
          value={search}
          onChange={setSearch}
          placeholder="Search by name or Roblox username…"
        />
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
                <th>Account</th>
                <th>Signed in with</th>
                <th>Joined</th>
                <th>Site role</th>
                {isAdmin && <th>Plan</th>}
              </tr>
            </thead>
            <tbody>
              {q.data.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="person">
                      <Avatar name={u.display_name ?? "?"} src={u.avatar_url} />
                      <span>
                        <strong>
                          {u.display_name ?? "Unnamed"}
                          {u.id === myId ? " (you)" : ""}
                        </strong>
                        <small>
                          {u.roblox_username ? `@${u.roblox_username}` : "Not verified"}
                        </small>
                      </span>
                    </div>
                  </td>
                  <td className="cap">
                    {u.providers.map((p) => p.replace("custom:", "")).join(", ") || "Email"}
                  </td>
                  <td className="muted">{timeAgo(u.created_at)}</td>
                  <td>
                    {isAdmin && u.id !== myId ? (
                      <div className="cell-select">
                        <Select
                          size="sm"
                          label="Site role"
                          value={u.site_role ?? "none"}
                          options={[...roleOptions]}
                          onChange={(v) =>
                            void (
                              v !== "admin"
                                ? Promise.resolve(true)
                                : confirmed(`Make ${u.display_name ?? "this account"} an admin?`, {
                                    body: "Admins can change every setting on Mantra, including other people's roles.",
                                    confirmLabel: "Make admin",
                                  })
                            ).then((ok) => ok && role.mutate({ userId: u.id, role: v }))
                          }
                        />
                      </div>
                    ) : (
                      <span className={`chip cap ${u.site_role ? "chip-active" : ""}`}>
                        {u.site_role ?? "None"}
                      </span>
                    )}
                  </td>
                  {isAdmin && (
                    <td>
                      <Select
                        size="sm"
                        label="Plan"
                        value={u.plan ?? "free"}
                        onChange={(v) =>
                          void (
                            v === (u.plan ?? "free")
                              ? Promise.resolve(false)
                              : confirmed(
                                  `Move ${u.display_name ?? "this account"} to ${planName[v]}?`,
                                  {
                                    body: "Every workspace they own switches to this plan, and new ones start on it.",
                                    confirmLabel: `Set ${planName[v]}`,
                                  },
                                )
                          ).then((ok) => ok && accountPlan.mutate({ userId: u.id, plan: v }))
                        }
                        options={[
                          { value: "free", label: "Free" },
                          { value: "pro", label: "Pro" },
                          { value: "ultra", label: "Ultra" },
                        ]}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {!q.data.length && <p className="muted pad">No accounts match.</p>}
        </div>
      )}
      <p className="field-hint">
        People need to sign up first. Search by their display name or verified Roblox username, then
        pick a role. Their plan applies to every workspace they own.
      </p>
    </div>
  );
}

// --------------------------------------------------------------------------- workspaces
function WorkspacesTab({ isAdmin }: { isAdmin: boolean }) {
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
  const refresh = (msg: string) => {
    toast.success(msg);
    client.invalidateQueries({ queryKey: ["admin"] });
  };
  const plan = useMutation({
    mutationFn: (v: { workspaceId: string; plan: "free" | "pro" | "ultra" }) =>
      setPlan({ data: v }),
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
                          {w.roblox_group_name ?? "No group"} ·{" "}
                          {w.bot_connected_at ? "bot connected" : "no bot"}
                          {w.suspended_at ? " · suspended" : ""}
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
                        min={0}
                        max={100000}
                        placeholder={
                          w.member_limit_override
                            ? `Limit ${w.member_limit_override}`
                            : "Plan limit"
                        }
                        aria-label="People limit"
                        onBlur={(e) => {
                          if (e.target.value === "") return;
                          ml.mutate({ workspaceId: w.id, limit: Number(e.target.value) });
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
                          options={[
                            { value: "free", label: "Free" },
                            { value: "pro", label: "Pro" },
                            { value: "ultra", label: "Ultra" },
                          ]}
                        />
                      </div>
                    ) : (
                      <span className="chip cap">{w.plan}</span>
                    )}
                  </td>
                  <td>
                    <div className="row-actions">
                      {w.suspended_at ? (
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
                              body: `This deletes it for everyone and can't be undone. Type "${w.name}" to confirm.`,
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
const planFlags: [keyof PlanLimits, string][] = [
  ["custom_invite", "Custom invite codes"],
  ["auto_flag", "Auto flag"],
  ["auto_docs", "Live documents"],
  ["custom_bot_token", "Their own bot"],
  ["feature_requests", "Feature requests"],
];

function PlansTab() {
  const load = useServerFn(getPlanLimits);
  const update = useServerFn(adminUpdatePlanLimits);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["plan-limits"], queryFn: () => load() });
  const save = useMutation({
    mutationFn: (v: { plan: PlanLimits["plan"]; values: Partial<PlanLimits> }) =>
      update({ data: { plan: v.plan, values: v.values as never } }),
    onSuccess: () => {
      toast.success("Plan updated.");
      client.invalidateQueries({ queryKey: ["plan-limits"] });
      client.invalidateQueries({ queryKey: ["workspace-plan"] });
    },
    onError: (e) => toast.error(e.message),
  });
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <Spinner />;
  if (!q.data.length)
    return <Empty title="No plans yet" text="Run docs/database.sql to create them." />;
  const num = (
    plan: PlanLimits["plan"],
    key: "max_workspaces" | "max_members" | "api_requests_per_day",
    value: number | null,
  ) => (
    <input
      className="cell-input"
      type="number"
      min={0}
      defaultValue={value ?? ""}
      placeholder="Unlimited"
      aria-label={key}
      onBlur={(e) => {
        const v = e.target.value === "" ? null : Number(e.target.value);
        if (v === value) return;
        if (key === "api_requests_per_day" && v === null) return;
        save.mutate({ plan, values: { [key]: v } });
      }}
    />
  );
  return (
    <div className="plan-grid">
      {q.data.map((p) => (
        <section key={p.plan} className="card section-card">
          <div className="card-head">
            <h2 className="cap">{p.plan}</h2>
            <span className="chip chip-plan cap">{p.plan}</span>
          </div>
          <div className="settings-list">
            <div className="setting">
              <div>
                <strong>Workspaces per person</strong>
                <p>Empty means unlimited.</p>
              </div>
              {num(p.plan, "max_workspaces", p.max_workspaces)}
            </div>
            <div className="setting">
              <div>
                <strong>People per workspace</strong>
                <p>Invite limit. Empty means unlimited.</p>
              </div>
              {num(p.plan, "max_members", p.max_members)}
            </div>
            <div className="setting">
              <div>
                <strong>API requests per day</strong>
              </div>
              {num(p.plan, "api_requests_per_day", p.api_requests_per_day)}
            </div>
            {planFlags.map(([key, label]) => (
              <div className="setting" key={key}>
                <div>
                  <strong>{label}</strong>
                </div>
                <Toggle
                  label={label}
                  checked={!!p[key]}
                  onChange={(v) => save.mutate({ plan: p.plan, values: { [key]: v } })}
                />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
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
      client.invalidateQueries({ queryKey: ["feature-requests"] });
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
              {r.workspace?.name ?? "Workspace"} · {r.kind === "bot" ? "Bot" : "Website"} ·{" "}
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
      client.invalidateQueries({ queryKey: ["site-announcements"] });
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
                  {a.body || "No extra text"} · {timeAgo(a.created_at)}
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
        People who asked about Pro or Ultra on the pricing page. Reply by email, then set the
        status here.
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
                    </a>{" "}
                    · {timeAgo(r.created_at)}
                  </small>
                </div>
                <span className={`chip ${r.plan === "ultra" ? "chip-plan" : ""}`}>
                  {planName[r.plan]}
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
                  onChange={(v) =>
                    act.mutate({ id: r.id, status: v as PlanInquiry["status"] })
                  }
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
      client.invalidateQueries({ queryKey: ["admin", "setup"] });
      client.invalidateQueries({ queryKey: ["site-settings"] });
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
