import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronsUpDown, Home, LayoutGrid, Menu, Plus, ShieldCheck } from "lucide-react";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { SiteNav } from "@/components/mantra/site-chrome";
import { ErrorNote, Spinner } from "@/components/mantra/ui";
import { listMyWorkspaces } from "@/lib/mantra/api.functions";
import { getMe } from "@/lib/mantra/admin.functions";
import { moderationSummary } from "@/lib/mantra/moderation.functions";
import { portalOfPage, portalsFor, preferredPortal, type PortalId } from "@/components/mantra/portals";
import { can, useWorkspace } from "@/lib/mantra/hooks";
import { GlassBadge, GlassButton, GlassCard, GlassLayer } from "@/components/liquid-glass";
import { WorkspaceSearchButton } from "@/components/mantra/workspace-search";

export const Route = createFileRoute("/w/$workspaceId")({
  head: () => ({
    meta: [
      { title: "Mantra Workspace" },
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
  const siteRole = me.data?.siteRole ?? null;
  const siteMod = siteRole === "admin" || siteRole === "moderator";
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
  const workspaceAdmin = !!ws.data?.my_perms.admin;
  const homePortal = preferredPortal({ workspaceAdmin, siteRole });
  const portals = portalsFor(ws.data?.my_perms, homePortal);
  // The open portal: the one in the URL, or the one holding this page (keeping the last one
  // picked when a page sits in two portals), or Staff on the overview.
  const [picked, setPortal] = useState<PortalId | null>(null);
  const currentId =
    portalParam ??
    (sub
      ? portalOfPage(portals, sub, picked)
      : (portals.find((p) => p.id === homePortal)?.id ?? picked ?? "staff"));
  const current = portals.find((p) => p.id === currentId) ?? portals[0] ?? null;
  useEffect(() => {
    if (portalParam) setPortal(portalParam);
  }, [portalParam]);
  const pageNow =
    current?.pages.find(
      (pg) => pg.to === sub && (pg.search?.["tab"] ?? null) === (search["tab"] ?? null),
    ) ?? current?.pages.find((pg) => pg.to === sub);
  // Straight to the portal's first page, no landing page in between.
  const openPortal = (id: PortalId) => {
    setPortal(id);
    const first = portals.find((p) => p.id === id)?.pages[0];
    if (!first) return;
    void navigate({
      to: `/w/$workspaceId/${first.to}` as "/w/$workspaceId",
      params: { workspaceId },
      ...(first.search ? { search: first.search as never } : {}),
    });
  };
  // The phone tab bar follows the open portal: its first pages, plus the overview for staff.
  const tabItems: {
    to: string;
    label: string;
    icon: typeof Home;
    search?: Record<string, string>;
    badge?: number;
  }[] =
    !current || current.id === homePortal
      ? [
          { to: "", label: "Home", icon: Home },
          ...(current?.pages ?? []).slice(0, 3).map((pg) => ({
            to: pg.to,
            label: pg.tab ?? pg.label,
            icon: pg.icon,
            ...(pg.search ? { search: pg.search } : {}),
          })),
        ]
      : current.pages.slice(0, 4).map((pg) => ({
          to: pg.to,
          label: pg.tab ?? pg.label,
          icon: pg.icon,
          ...(pg.search ? { search: pg.search } : {}),
          badge: pg.badge ? (summary.data?.[pg.badge] ?? 0) : 0,
        }));

  return (
    <>
      <SiteNav />
      <div className={`app ${mobile ? "nav-open" : ""}`}>
        <aside data-glass-host="" className="side glass-side">
          <GlassLayer material="clear" tint={0.8} blur={12} swell={false} pull={false} />
          <div className="side-head">
            <Link to="/" className="side-home" title="Back to the Mantra home page">
              <ArrowLeft size={14} />
              <span>Mantra home</span>
            </Link>
            <WorkspaceSwitcher current={workspaceId} />
            <WorkspaceSearchButton workspaceId={workspaceId} />
          </div>
          <nav className="side-nav" aria-label="Workspace pages">
            <div className="side-group">
              <span className="side-label">Workspace</span>
              <Link
                to="/w/$workspaceId"
                params={{ workspaceId }}
                className={`side-item ${sub === "" ? "is-active" : ""}`}
                aria-current={sub === "" ? "page" : undefined}
              >
                <Home size={16} />
                <span className="side-item-text">
                  <span>Overview</span>
                  <small>What's happening this week</small>
                </span>
              </Link>
            </div>
            {portals.length > 1 && current && (
              <div className="side-group portal-list" role="group" aria-label="Portals">
                <span className="side-label">Portals</span>
                {portals.map((p) => {
                  const waiting = p.pages.reduce(
                    (n, pg) => n + (pg.badge ? (summary.data?.[pg.badge] ?? 0) : 0),
                    0,
                  );
                  const on = p.id === current.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`portal-pick ${on ? "is-active" : ""}`}
                      aria-pressed={on}
                      title={p.text}
                      onClick={() => openPortal(p.id)}
                    >
                      <p.icon size={15} />
                      <span>{p.short}</span>
                      {waiting > 0 && <span className="side-badge">{waiting}</span>}
                    </button>
                  );
                })}
              </div>
            )}
            {current && (
              <div className="side-group side-portal-pages" key={current.id}>
                <span className="side-label">{current.short} pages</span>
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
                      aria-current={active ? "page" : undefined}
                    >
                      <item.icon size={16} />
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
            <div className="side-foot">
              {siteRole && (
                <Link
                  to="/admin"
                  className="side-site-link"
                  title={
                    siteRole === "admin"
                      ? "Open the Mantra admin portal"
                      : siteRole === "moderator"
                        ? "Open the Mantra moderation portal"
                        : "Open the Mantra staff portal"
                  }
                >
                  <ShieldCheck size={15} />
                  <span>
                    {siteRole === "admin"
                      ? "Mantra admin portal"
                      : siteRole === "moderator"
                        ? "Mantra moderation"
                        : "Mantra staff portal"}
                  </span>
                </Link>
              )}
              <div className="side-plan">
                <GlassBadge className="chip chip-plan side-plan-badge">
                  {ws.data.plan ?? "free"}
                </GlassBadge>
                <p>
                  {ws.data.plan === "free" ? (
                    <Link to="/pricing">See what Pro adds</Link>
                  ) : (
                    `You're on ${ws.data.plan}.`
                  )}
                </p>
              </div>
            </div>
          )}
        </aside>
        <div className="side-scrim" onClick={() => setMobile(false)} />
        <div className="app-main">
          {current && (
            <div className="mp-where" aria-label="Where you are">
              <button
                type="button"
                className="mp-where-now"
                onClick={() => setMobile(true)}
                title="Open the menu"
              >
                <current.icon size={15} />
                <span>
                  <small>{sub === "" ? (ws.data?.name ?? "Workspace") : current.label}</small>
                  <strong>{sub === "" ? "Overview" : (pageNow?.label ?? "This page")}</strong>
                </span>
                <Menu size={15} />
              </button>
              {portals.length > 1 && (
                <div className="mp-where-portals" role="group" aria-label="Switch portal">
                  {portals.map((p) => {
                    const on = p.id === current.id;
                    const waiting = p.pages.reduce(
                      (n, pg) => n + (pg.badge ? (summary.data?.[pg.badge] ?? 0) : 0),
                      0,
                    );
                    return (
                      <button
                        key={p.id}
                        type="button"
                        className={`mp-where-portal ${on ? "is-active" : ""}`}
                        aria-pressed={on}
                        onClick={() => openPortal(p.id)}
                      >
                        <p.icon size={14} /> {p.short}
                        {waiting > 0 && <span className="side-badge">{waiting}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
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
                <GlassButton asChild material="tinted" className="btn btn-light btn-sm"><Link to="/support" className="btn btn-light btn-sm">
                  Go to Support Central
                </Link></GlassButton>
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
        <nav
          data-glass-host=""
          className="tabbar glass glass-tabbar"
          aria-label="Quick navigation"
        >
          <GlassLayer material="clear" tint={0.8} blur={14} swell={false} pull={false} />
          {tabItems.map((t) => (
            <Link
              key={`${t.to}${t.search?.["tab"] ?? ""}`}
              to={(t.to ? `/w/$workspaceId/${t.to}` : "/w/$workspaceId") as "/w/$workspaceId"}
              params={{ workspaceId }}
              {...(t.search ? { search: t.search as never } : {})}
              className={`tab ${sub === t.to && (t.search?.["tab"] ?? null) === (search["tab"] ?? null) ? "is-active" : ""}`}
            >
              <span className="tab-icon">
                <t.icon size={20} strokeWidth={1.75} />
                {t.badge ? <span className="tab-badge">{t.badge}</span> : null}
              </span>
              <span className="tab-label">{t.label}</span>
            </Link>
          ))}
          <button className="tab" onClick={() => setMobile(true)}>
            <Menu size={20} strokeWidth={1.75} />
            <span className="tab-label">Menu</span>
          </button>
        </nav>
      </div>
    </>
  );
}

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
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, []);
  const ws = list.data?.find((w) => w.id === current);
  return (
    <div className="switcher" ref={ref}>
      <button
        data-glass-host=""
        className="switcher-btn glass-trigger"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Switch workspace"
      >
        <GlassLayer material="clear" tint={0.72} blur={6} swell={false} pull={false} />
        {(ws?.icon_url ?? ws?.roblox_group_icon) ? (
          <img src={ws?.icon_url ?? ws?.roblox_group_icon ?? ""} alt="" />
        ) : (
          <span className="switcher-fallback">{ws?.name.slice(0, 1) ?? "M"}</span>
        )}
        <span className="switcher-text">
          <strong>{ws?.name ?? "Workspace"}</strong>
          <small>
            {ws
              ? `${roleLabel(ws.my_role)}${ws.my_perms?.admin ? ", can change settings" : ""}`
              : "Loading…"}
          </small>
        </span>
        <ChevronsUpDown size={14} />
      </button>
      {open && (
        <GlassCard
          material="clear"
          tint={0.82}
          blur={12}
          className="menu menu-wide ws-menu rounded-[18px]"
          role="menu"
        >
          <div className="ws-menu-head">
            <strong>Your workspaces</strong>
            <small>Each workspace is one Roblox group. Pick one to open it.</small>
          </div>
          <div className="ws-menu-list">
            {list.isPending && <p className="ws-menu-empty">Loading…</p>}
            {list.data?.map((w) => {
              const here = w.id === current;
              return (
                <Link
                  key={w.id}
                  to="/w/$workspaceId"
                  params={{ workspaceId: w.id }}
                  className={`ws-menu-item ${here ? "is-current" : ""}`}
                  onClick={() => setOpen(false)}
                  role="menuitem"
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
                  <span className="ws-menu-text">
                    <strong>{w.name}</strong>
                    <small>
                      <span className="ws-menu-role">{roleLabel(w.my_role)}</span>
                      {", "}
                      {(w.plan ?? "free").replace(/^./, (c) => c.toUpperCase())} plan
                    </small>
                  </span>
                  {here ? (
                    <span className="ws-menu-here">
                      <Check size={13} /> Open
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </div>
          <div className="ws-menu-foot">
            <Link to="/dashboard" className="menu-item" onClick={() => setOpen(false)}>
              <LayoutGrid size={15} /> See all workspaces
            </Link>
            <Link to="/dashboard" className="menu-item" onClick={() => setOpen(false)}>
              <Plus size={15} /> Create or join a workspace
            </Link>
            <Link to="/" className="menu-item" onClick={() => setOpen(false)}>
              <Home size={15} /> Mantra home page
            </Link>
          </div>
        </GlassCard>
      )}
    </div>
  );
}

function roleLabel(role: string) {
  return role.charAt(0).toUpperCase() + role.slice(1);
}
