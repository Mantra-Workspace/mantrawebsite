import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  BadgeCheck,
  Inbox as InboxIcon,
  KeyRound,
  Flag,
  LayoutGrid,
  LifeBuoy,
  Plus,
  RefreshCw,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import { Inbox, useInbox } from "@/components/mantra/inbox";
import { VerificationPanel } from "@/components/mantra/verification-panel";
import { DiscordIcon, RobloxIcon } from "@/components/mantra/brand";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { SiteNav } from "@/components/mantra/site-chrome";
import { CreateWorkspaceModal, JoinWorkspaceModal } from "@/components/mantra/create-workspace";
import { useDisplayName } from "@/components/mantra/user-menu";
import { ErrorNote } from "@/components/mantra/ui";
import { LinkAccounts } from "@/components/mantra/link-accounts";
import { listMyWorkspaces } from "@/lib/mantra/api.functions";
import { adminOverview, getMe } from "@/lib/mantra/admin.functions";
import { getSiteAnnouncements } from "@/lib/mantra/site.functions";
import { socialMeta } from "@/lib/seo";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Mantra Workspaces" },
      { name: "description", content: "Your Mantra workspaces." },
      { name: "robots", content: "noindex" },
      ...socialMeta("Mantra Workspaces", "Your Mantra workspaces."),
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { tab?: DashTab } =>
    ["workspaces", "inbox", "verification"].includes(String(search["tab"]))
      ? { tab: search["tab"] as DashTab }
      : {},
  component: Dashboard,
});

type DashTab = "workspaces" | "inbox" | "verification";

function Dashboard() {
  const { user, ready } = useMantraAuth();
  const tab: DashTab = Route.useSearch().tab ?? "workspaces";
  const inbox = useInbox(!!user);
  const unread = (inbox.data ?? []).filter((n) => !n.read_at).length;
  const navigate = useNavigate();
  const load = useServerFn(listMyWorkspaces);
  const { name } = useDisplayName();
  const [create, setCreate] = useState(false);
  const [join, setJoin] = useState(false);
  const loadNotices = useServerFn(getSiteAnnouncements);
  const notices = useQuery({
    queryKey: ["site-announcements", "public"],
    queryFn: () => loadNotices(),
    staleTime: 60000,
  });
  const loadMe = useServerFn(getMe);
  const me = useQuery({
    queryKey: ["me", user?.id],
    queryFn: () => loadMe(),
    enabled: !!user,
    staleTime: 300000,
  });
  const siteRole = me.data?.siteRole ?? null;
  const loadAdminOverview = useServerFn(adminOverview);
  const adminStats = useQuery({
    queryKey: ["admin", "overview"],
    queryFn: () => loadAdminOverview(),
    enabled: !!siteRole,
    retry: 1,
  });
  const list = useQuery({
    queryKey: ["workspaces", user?.id],
    queryFn: () => load(),
    enabled: !!user,
    placeholderData: keepPreviousData,
    retry: 1,
  });

  useEffect(() => {
    if (ready && !user) navigate({ to: "/auth", search: { next: "/dashboard" } });
  }, [ready, user, navigate]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <div className="dash">
      <SiteNav />
      <main className="dash-main">
        <div className="dash-head intro-1">
          <div>
            <span className="eyebrow">{greeting}</span>
            <h1>{user ? `Welcome back, ${name.split(" ")[0]}` : "Your workspaces"}</h1>
            <p>Pick a workspace or make a new one.</p>
          </div>
          <div className="page-actions">
            {siteRole && (
              <Link to="/admin" className="btn btn-light">
                <ShieldCheck size={15} />
                {siteRole === "admin"
                  ? "Admin portal"
                  : siteRole === "moderator"
                    ? "Moderation portal"
                    : "Staff portal"}
              </Link>
            )}
            <button className="btn btn-outline" onClick={() => setJoin(true)} disabled={!user}>
              <KeyRound size={15} /> Join with code
            </button>
            <button className="btn btn-light" onClick={() => setCreate(true)} disabled={!user}>
              <Plus size={16} /> New workspace
            </button>
          </div>
        </div>

        <LinkAccounts user={user} />

        {siteRole && (
          <section className="dash-admin" aria-label="Mantra site portal">
            <div className="dash-admin-head">
              <span className="dash-admin-icon">
                <ShieldCheck size={18} />
              </span>
              <div className="list-grow">
                <strong>
                  {siteRole === "admin"
                    ? "Mantra admin portal"
                    : siteRole === "moderator"
                      ? "Mantra moderation portal"
                      : "Mantra staff portal"}
                </strong>
                <small>
                  {siteRole === "admin"
                    ? "Site controls, people, plans and moderation across Mantra."
                    : siteRole === "moderator"
                      ? "Review flags, cases, accounts and workspaces across Mantra."
                      : "Support tickets from people across Mantra."}
                </small>
              </div>
              <Link to="/admin" className="btn btn-light btn-sm">
                Open portal <ArrowUpRight size={14} />
              </Link>
            </div>
            {adminStats.data && (
              <div className="dash-admin-stats">
                {[
                  { label: "Open tickets", value: adminStats.data.open_tickets, icon: LifeBuoy },
                  { label: "Flags to review", value: adminStats.data.open_flags, icon: Flag },
                  { label: "Workspaces", value: adminStats.data.workspaces, icon: LayoutGrid },
                  { label: "Accounts", value: adminStats.data.users, icon: UsersRound },
                ].map((s) => (
                  <Link
                    key={s.label}
                    to="/admin"
                    search={
                      s.label === "Open tickets"
                        ? { tab: "support" as const }
                        : s.label === "Flags to review"
                          ? { tab: "moderation" as const }
                          : { tab: "people" as const }
                    }
                    className="dash-admin-stat"
                  >
                    <s.icon size={15} />
                    <strong>{s.value.toLocaleString()}</strong>
                    <span>{s.label}</span>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}

        <div className="dash-tabs segmented" role="tablist">
          {(
            [
              ["workspaces", "Workspaces", LayoutGrid],
              ["inbox", "Inbox", InboxIcon],
              ["verification", "Verification", BadgeCheck],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              className={tab === id ? "is-active" : ""}
              onClick={() =>
                navigate({ to: "/dashboard", search: id === "workspaces" ? {} : { tab: id } })
              }
            >
              <Icon size={14} /> {label}
              {id === "inbox" && unread > 0 && <span className="tab-count">{unread}</span>}
            </button>
          ))}
        </div>

        {tab === "inbox" && <Inbox />}
        {tab === "verification" && <VerificationPanel />}

        {(notices.data ?? []).map((n) => (
          <div key={n.id} className={`banner banner-${n.tone}`}>
            <span className={`banner-dot tone-${n.tone}`} />

            <div className="list-grow">
              <strong>{n.title}</strong>

              {n.body && <small>{n.body}</small>}
            </div>
          </div>
        ))}

        {tab === "workspaces" && list.data && list.data.length === 0 && (
          <section className="card get-started">
            <h2>Let's get you into a workspace</h2>
            <p className="muted">
              A workspace is your group's home on Mantra: staff, sessions, moderation and the bot,
              all in one place. Which one sounds like you?
            </p>
            <div className="get-started-grid">
              <button className="get-started-option" onClick={() => setCreate(true)}>
                <span className="ws-new-icon">
                  <Plus size={20} />
                </span>
                <strong>I run a group</strong>
                <small>
                  Create a workspace for your Roblox group or Discord server. Takes a minute.
                </small>
                <span className="link">
                  Create a workspace <ArrowUpRight size={14} />
                </span>
              </button>
              <button className="get-started-option" onClick={() => setJoin(true)}>
                <span className="ws-new-icon ws-new-icon-light">
                  <KeyRound size={18} />
                </span>
                <strong>I'm on a team</strong>
                <small>Got an invite link or code from your group? Join their workspace.</small>
                <span className="link">
                  Join with an invite <ArrowUpRight size={14} />
                </span>
              </button>
            </div>
          </section>
        )}

        {tab === "workspaces" && list.error && (
          <div className="dash-error">
            <ErrorNote error={list.error} />
            <button className="btn btn-outline btn-sm" onClick={() => list.refetch()}>
              <RefreshCw size={14} /> Retry
            </button>
          </div>
        )}

        {tab === "workspaces" && (
          <div className="ws-grid">
            {(!ready || (list.isPending && !list.data)) &&
              [0, 1, 2].map((i) => <div key={i} className="ws-card ws-skeleton" />)}
            {list.data?.map((w, i) => (
              <Link
                key={w.id}
                to="/w/$workspaceId"
                params={{ workspaceId: w.id }}
                className="ws-card"
                style={{ animationDelay: `${i * 0.05}s` }}
              >
                <div className="ws-card-top">
                  {(w.icon_url ?? w.roblox_group_icon) ? (
                    <img className="ws-icon" src={w.icon_url ?? w.roblox_group_icon ?? ""} alt="" />
                  ) : (
                    <span className="ws-icon ws-icon-fallback">{w.name.slice(0, 1)}</span>
                  )}
                  <span className="ws-chips">
                    {w.plan !== "free" && (
                      <span className="chip chip-plan cap">{w.plan.replace(/-/g, " ")}</span>
                    )}
                    <span className="chip">
                      {w.my_role === "owner"
                        ? "You own it"
                        : w.my_role === "admin"
                          ? "Admin"
                          : w.my_role === "manager"
                            ? "Manager"
                            : "Staff"}
                    </span>
                  </span>
                </div>
                <h3>{w.name}</h3>
                <p>{w.description || w.roblox_group_name || "Discord community"}</p>
                <div className="ws-card-foot">
                  <span className={`ws-conn ${w.roblox_group_id ? "is-on" : ""}`}>
                    <RobloxIcon size={13} /> {w.roblox_group_id ? "Group linked" : "No group"}
                  </span>
                  <span className={`ws-conn ${w.bot_connected_at ? "is-on" : ""}`}>
                    <DiscordIcon size={13} /> {w.bot_connected_at ? "Bot live" : "Bot not set up"}
                  </span>
                  <ArrowUpRight size={16} className="ws-arrow" />
                </div>
              </Link>
            ))}
            {user && (
              <>
                <button className="ws-card ws-new" onClick={() => setCreate(true)}>
                  <span className="ws-new-icon">
                    <Plus size={20} />
                  </span>
                  <h3>Create a workspace</h3>
                  <p>For your Roblox group or Discord server. Takes a minute.</p>
                </button>
                <button className="ws-card ws-new" onClick={() => setJoin(true)}>
                  <span className="ws-new-icon ws-new-icon-light">
                    <KeyRound size={18} />
                  </span>
                  <h3>Join a workspace</h3>
                  <p>Paste the invite link or code your group sent you.</p>
                </button>
              </>
            )}
          </div>
        )}
      </main>
      <CreateWorkspaceModal open={create} onClose={() => setCreate(false)} />
      <JoinWorkspaceModal open={join} onClose={() => setJoin(false)} />
    </div>
  );
}
