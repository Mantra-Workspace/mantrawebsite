import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  CalendarDays,
  Check,
  ChevronsUpDown,
  Home,
  Menu,
  Plus,
  UsersRound,
} from "lucide-react";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { SiteNav } from "@/components/mantra/site-chrome";
import { ErrorNote, Spinner } from "@/components/mantra/ui";
import { Select } from "@/components/mantra/controls";
import { listMyWorkspaces } from "@/lib/mantra/api.functions";
import { getMe } from "@/lib/mantra/admin.functions";
import { moderationSummary } from "@/lib/mantra/moderation.functions";
import { portalOfPage, portalsFor, type PortalId } from "@/components/mantra/portals";
import { can, useWorkspace } from "@/lib/mantra/hooks";
import { WorkspaceSearchButton } from "@/components/mantra/workspace-search";

export const Route = createFileRoute("/w/$workspaceId")({
  head: () => ({
    meta: [
      { title: "Workspace | Mantra" },
      { name: "description", content: "Manage your Roblox community with Mantra." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: WorkspaceLayout,
});

function WorkspaceLayout() {
  const { workspaceId } = Route.useParams();
  const { user, ready } = useMantraAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const ws = useWorkspace(workspaceId);
  const loadMe = useServerFn(getMe);
  const me = useQuery({ queryKey: ["me", user?.id], queryFn: () => loadMe(), enabled: !!user });
  const siteMod = me.data?.siteRole === "admin" || me.data?.siteRole === "moderator";
  const loadSummary = useServerFn(moderationSummary);
  const summary = useQuery({
    queryKey: ["mod-summary", workspaceId],
    queryFn: () => loadSummary({ data: { id: workspaceId } }),
    enabled: !!user && !!ws.data,
    refetchInterval: 60000,
  });
  const [mobile, setMobile] = useState(false);

  useEffect(() => {
    if (ready && !user) navigate({ to: "/auth", search: { next: `/w/${workspaceId}` } });
  }, [ready, user, navigate, workspaceId]);
  useEffect(() => setMobile(false), [pathname]);

  const base = `/w/${workspaceId}`;
  const sub = pathname.slice(base.length).replace(/^\//, "").split("/")[0] ?? "";
  const search = useRouterState({ select: (s) => s.location.search as Record<string, unknown> });
  const portalParam =
    sub === "portal" ? (pathname.split("/")[4] as PortalId | undefined) : undefined;
  const portals = portalsFor(ws.data?.my_perms);
  // The open portal: the one in the URL, or the one holding this page (keeping the last one
  // picked when a page sits in two portals), or Staff on the overview.
  const [picked, setPortal] = useState<PortalId | null>(null);
  const currentId = portalParam ?? (sub ? portalOfPage(portals, sub, picked) : (picked ?? "staff"));
  const current = portals.find((p) => p.id === currentId) ?? portals[0] ?? null;
  useEffect(() => {
    if (portalParam) setPortal(portalParam);
  }, [portalParam]);

  return (
    <>
      <SiteNav />
      <div className={`app ${mobile ? "nav-open" : ""}`}>
        <aside className="side">
          <WorkspaceSwitcher current={workspaceId} />
          <WorkspaceSearchButton workspaceId={workspaceId} />
          <nav className="side-nav">
            <Link
              to="/w/$workspaceId"
              params={{ workspaceId }}
              className={`side-item ${sub === "" ? "is-active" : ""}`}
            >
              <Home size={17} />
              <span className="side-item-text">
                <span>Overview</span>
                <small>What's happening this week</small>
              </span>
            </Link>
            {portals.length > 1 && current && (
              <div className="portal-select">
                <span className="side-label">Portal</span>
                <Select
                  label="Choose a portal"
                  value={current.id}
                  searchable={false}
                  onChange={(id) => {
                    setPortal(id);
                    void navigate({
                      to: "/w/$workspaceId/portal/$portal",
                      params: { workspaceId, portal: id },
                    });
                  }}
                  options={portals.map((p) => {
                    const waiting = p.pages.reduce(
                      (n, pg) => n + (pg.badge ? (summary.data?.[pg.badge] ?? 0) : 0),
                      0,
                    );
                    return {
                      value: p.id,
                      label: waiting ? `${p.label} (${waiting})` : p.label,
                      hint: waiting ? `${waiting} waiting for you` : p.text,
                      icon: <p.icon size={16} />,
                    };
                  })}
                />
              </div>
            )}
            {current && (
              <div>
                <Link
                  to="/w/$workspaceId/portal/$portal"
                  params={{ workspaceId, portal: current.id }}
                  className={`side-label side-label-link ${sub === "portal" ? "is-active" : ""}`}
                >
                  {current.label}
                </Link>
                {current.pages.map((item) => {
                  const active =
                    sub === item.to && (item.search?.["tab"] ?? null) === (search["tab"] ?? null);
                  return (
                    <Link
                      key={`${item.to}${item.search?.["tab"] ?? ""}`}
                      to={`/w/$workspaceId/${item.to}` as "/w/$workspaceId"}
                      params={{ workspaceId }}
                      {...(item.search ? { search: item.search as never } : {})}
                      onClick={() => setPortal(current.id)}
                      className={`side-item ${active ? "is-active" : ""}`}
                    >
                      <item.icon size={17} />
                      <span className="side-item-text">
                        <span>{item.label}</span>
                        <small>{item.hint}</small>
                      </span>
                      {item.badge && (summary.data?.[item.badge] ?? 0) > 0 && (
                        <span className="side-badge">{summary.data?.[item.badge]}</span>
                      )}
                    </Link>
                  );
                })}
              </div>
            )}
          </nav>
          {ws.data && (
            <div className="side-plan">
              <span className="chip chip-plan">{ws.data.plan ?? "free"}</span>
              <p>
                {ws.data.plan === "free" ? (
                  <Link to="/pricing">See what Pro adds</Link>
                ) : (
                  `You're on ${ws.data.plan}.`
                )}
              </p>
            </div>
          )}
        </aside>
        <div className="side-scrim" onClick={() => setMobile(false)} />
        <div className="app-main">
          <main className="app-content" key={sub}>
            {ws.isPending || !ready ? (
              <Spinner label="Loading workspace" />
            ) : ws.error ? (
              <ErrorNote error={ws.error} />
            ) : ws.data.suspended_at && !siteMod ? (
              <div className="empty suspended">
                <h3>This workspace is suspended</h3>
                <p>
                  {ws.data.suspended_reason ??
                    "Mantra moderators suspended it for breaking the rules."}{" "}
                  If you think this is a mistake, open a ticket in Support Central.
                </p>
                <Link to="/support" className="btn btn-light btn-sm">
                  Go to Support Central
                </Link>
              </div>
            ) : (
              <>
                {ws.data.suspended_at && (
                  <div className="note note-warn">
                    <strong>Suspended workspace</strong>
                    <span>You can see it because you're a Mantra moderator.</span>
                  </div>
                )}
                <Outlet />
              </>
            )}
          </main>
        </div>
        <nav className="tabbar glass" aria-label="Quick navigation">
          {tabs.map((t) => (
            <Link
              key={t.to}
              to={(t.to ? `/w/$workspaceId/${t.to}` : "/w/$workspaceId") as "/w/$workspaceId"}
              params={{ workspaceId }}
              className={`tab ${sub === t.to ? "is-active" : ""}`}
            >
              <t.icon size={20} strokeWidth={1.75} />
              {t.label}
            </Link>
          ))}
          <button className="tab" onClick={() => setMobile(true)}>
            <Menu size={20} strokeWidth={1.75} />
            More
          </button>
        </nav>
      </div>
    </>
  );
}

const tabs = [
  { to: "", label: "Home", icon: Home },
  { to: "staff", label: "Staff", icon: UsersRound },
  { to: "sessions", label: "Sessions", icon: CalendarDays },
  { to: "activity", label: "Activity", icon: Activity },
];

function WorkspaceSwitcher({ current }: { current: string }) {
  const { user } = useMantraAuth();
  const load = useServerFn(listMyWorkspaces);
  const list = useQuery({
    queryKey: ["workspaces", user?.id],
    queryFn: () => load(),
    enabled: !!user,
  });
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) =>
      ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const ws = list.data?.find((w) => w.id === current);
  return (
    <div className="switcher" ref={ref}>
      <button className="switcher-btn" onClick={() => setOpen(!open)} aria-expanded={open}>
        {(ws?.icon_url ?? ws?.roblox_group_icon) ? (
          <img src={ws?.icon_url ?? ws?.roblox_group_icon ?? ""} alt="" />
        ) : (
          <span className="switcher-fallback">{ws?.name.slice(0, 1) ?? "M"}</span>
        )}
        <span className="switcher-text">
          <strong>{ws?.name ?? "Workspace"}</strong>
          <small>{ws ? `${ws.my_role}${ws.my_perms?.admin ? " · can configure" : ""}` : "…"}</small>
        </span>
        <ChevronsUpDown size={14} />
      </button>
      {open && (
        <div className="menu menu-wide">
          {list.data?.map((w) => (
            <Link
              key={w.id}
              to="/w/$workspaceId"
              params={{ workspaceId: w.id }}
              className="menu-item"
              onClick={() => setOpen(false)}
            >
              {(w.icon_url ?? w.roblox_group_icon) ? (
                <img
                  className="switcher-thumb"
                  src={w.icon_url ?? w.roblox_group_icon ?? ""}
                  alt=""
                />
              ) : (
                <span className="switcher-fallback sm">{w.name.slice(0, 1)}</span>
              )}
              <span className="menu-grow">{w.name}</span>
              {w.id === current && <Check size={14} />}
            </Link>
          ))}
          <Link to="/dashboard" className="menu-item" onClick={() => setOpen(false)}>
            <Plus size={15} /> New or join workspace
          </Link>
        </div>
      )}
    </div>
  );
}
