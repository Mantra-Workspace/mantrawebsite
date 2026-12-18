import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  BadgeCheck,
  Inbox as InboxIcon,
  KeyRound,
  LayoutGrid,
  Plus,
  RefreshCw,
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
import { getSiteAnnouncements } from "@/lib/mantra/site.functions";
import { socialMeta } from "@/lib/seo";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Workspaces | Mantra" },
      { name: "description", content: "Your Mantra workspaces." },
      { name: "robots", content: "noindex" },
      ...socialMeta("Workspaces | Mantra", "Your Mantra workspaces."),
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
            <button className="btn btn-outline" onClick={() => setJoin(true)} disabled={!user}>
              <KeyRound size={15} /> Join with code
            </button>
            <button className="btn btn-light" onClick={() => setCreate(true)} disabled={!user}>
              <Plus size={16} /> New workspace
            </button>
          </div>
        </div>

        <LinkAccounts user={user} />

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
          <div className="note note-info">
            <strong>No workspaces yet</strong>
            <span>
              Create one for your Roblox group, or join with an invite code from your workspace admin.
            </span>
          </div>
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
                    {w.plan !== "free" && <span className="chip chip-plan">{w.plan}</span>}
                    <span className="chip">{w.my_role}</span>
                  </span>
                </div>
                <h3>{w.name}</h3>
                <p>{w.description || w.roblox_group_name || "Roblox community"}</p>
                <div className="ws-card-foot">
                  <span className={`ws-conn ${w.roblox_group_id ? "is-on" : ""}`}>
                    <RobloxIcon size={13} /> Group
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
                  <h3>New workspace</h3>
                  <p>Set one up for another Roblox group.</p>
                </button>
                <button className="ws-card ws-new" onClick={() => setJoin(true)}>
                  <span className="ws-new-icon ws-new-icon-light">
                    <KeyRound size={18} />
                  </span>
                  <h3>Join with a code</h3>
                  <p>Got an invite from an admin? Enter it here.</p>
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
