import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { ArrowUpRight, KeyRound, Plus, RefreshCw } from "lucide-react";
import { DiscordIcon, RobloxIcon } from "@/components/mantra/brand";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { SiteNav } from "@/components/mantra/site-chrome";
import { CreateWorkspaceModal, JoinWorkspaceModal } from "@/components/mantra/create-workspace";
import { useDisplayName } from "@/components/mantra/user-menu";
import { ErrorNote } from "@/components/mantra/ui";
import { LinkAccounts } from "@/components/mantra/link-accounts";
import { listMyWorkspaces } from "@/lib/mantra/api.functions";
import { getSiteAnnouncements } from "@/lib/mantra/site.functions";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Mantra Workspace" },
      { name: "description", content: "Your Mantra workspaces." },
      { property: "og:title", content: "Mantra workspaces" },
      { property: "og:description", content: "Your Mantra workspaces." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const { user, ready } = useMantraAuth();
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

        {(notices.data ?? []).map((n) => (
          <div key={n.id} className={`banner banner-${n.tone}`}>
            <span className={`banner-dot tone-${n.tone}`} />

            <div className="list-grow">
              <strong>{n.title}</strong>

              {n.body && <small>{n.body}</small>}
            </div>
          </div>
        ))}

        {list.error && (
          <div className="dash-error">
            <ErrorNote error={list.error} />
            <button className="btn btn-outline btn-sm" onClick={() => list.refetch()}>
              <RefreshCw size={14} /> Retry
            </button>
          </div>
        )}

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
                {w.roblox_group_icon ? (
                  <img className="ws-icon" src={w.roblox_group_icon} alt="" />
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
      </main>
      <CreateWorkspaceModal open={create} onClose={() => setCreate(false)} />
      <JoinWorkspaceModal open={join} onClose={() => setJoin(false)} />
    </div>
  );
}
