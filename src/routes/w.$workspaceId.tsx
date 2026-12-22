import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  ChevronsUpDown,
  Home,
  LayoutGrid,
  Menu,
  Pin,
  Plus,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { SiteNav } from "@/components/mantra/site-chrome";
import { MantraLoader } from "@/components/mantra/motion";
import { ErrorNote } from "@/components/mantra/ui";
import { listMyWorkspaces } from "@/lib/mantra/api.functions";
import { getMe } from "@/lib/mantra/admin.functions";
import { moderationSummary } from "@/lib/mantra/moderation.functions";
import {
  portalOfPage,
  portalsFor,
  preferredPortal,
  type PortalId,
  type PortalPage,
} from "@/components/mantra/portals";
import { usePlanFor, useWorkspace } from "@/lib/mantra/hooks";
import { planLabel } from "@/lib/mantra/site.functions";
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

  const plan = usePlanFor(ws.data);
  const tier = plan?.base_tier ?? ws.data?.plan ?? "free";
  const planName = planLabel(plan, ws.data?.plan);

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
  // Pinned pages: one list per workspace, kept in this browser.
  const [pins, togglePin] = usePins(workspaceId);
  const pinned = pins
    .map((key) => portals.flatMap((p) => p.pages).find((pg) => pinKey(pg) === key))
    .filter((pg) => !!pg);
  const pageLink = (item: PortalPage, portal?: PortalId) => {
    const key = pinKey(item);
    const active = sub === item.to && (item.search?.["tab"] ?? null) === (search["tab"] ?? null);
    const on = pins.includes(key);
    return (
      <div className="side-line" key={key}>
        <Link
          to={`/w/$workspaceId/${item.to}` as "/w/$workspaceId"}
          params={{ workspaceId }}
          {...(item.search ? { search: item.search as never } : {})}
          onClick={() => portal && setPortal(portal)}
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
        <button
          type="button"
          className={`side-pin ${on ? "is-on" : ""}`}
          aria-pressed={on}
          aria-label={on ? `Unpin ${item.label}` : `Pin ${item.label}`}
          title={on ? "Unpin" : "Pin to the top"}
          onClick={() => togglePin(key)}
        >
          <Pin size={13} />
        </button>
      </div>
    );
  };
  // The phone tab bar shows your pinned pages. With none, it follows the open portal: its first pages, plus the overview for staff.
  const tabItems: {
    to: string;
    label: string;
    icon: typeof Home;
    search?: Record<string, string>;
    badge?: number;
  }[] = pinned.length
    ? [
        { to: "", label: "Home", icon: Home },
        ...pinned.slice(0, 3).map((pg) => ({
          to: pg.to,
          label: pg.tab ?? pg.label,
          icon: pg.icon,
          ...(pg.search ? { search: pg.search } : {}),
          badge: pg.badge ? (summary.data?.[pg.badge] ?? 0) : 0,
        })),
      ]
    : !current || current.id === homePortal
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
        <aside className="side">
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
            {pinned.length > 0 && (
              <div className="side-group">
                <span className="side-label">Pinned</span>
                {pinned.map((pg) => pageLink(pg))}
              </div>
            )}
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
                {current.pages.map((item) => pageLink(item, current.id))}
              </div>
            )}
          </nav>
          {ws.data && (
            <div className="side-foot">
              <Link
                {...(workspaceAdmin
                  ? {
                      to: "/w/$workspaceId/settings" as const,
                      params: { workspaceId },
                      search: { tab: "plan" as const },
                    }
                  : { to: "/pricing" as const })}
                className="side-plan-card"
              >
                <Sparkles size={17} />
                <span>
                  <strong>{planName} plan</strong>
                  <small>
                    {tier === "free"
                      ? "See what Pro adds"
                      : tier === "pro"
                        ? "Pro features are on"
                        : "Everything is unlocked"}
                  </small>
                </span>
                <ChevronRight size={15} />
              </Link>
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
              <MantraLoader label="Loading workspace" />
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

const pinKey = (p: { to: string; search?: Record<string, string> }) =>
  `${p.to}:${p.search?.["tab"] ?? ""}`;
const MAX_PINS = 5;

function usePins(workspaceId: string) {
  const [pins, setPins] = useState<string[]>([]);
  const store = `mantra:pins:${workspaceId}`;
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(store) ?? "[]");
      setPins(Array.isArray(saved) ? saved.filter((v) => typeof v === "string") : []);
    } catch {
      setPins([]);
    }
  }, [store]);
  const toggle = (key: string) => {
    if (!pins.includes(key) && pins.length >= MAX_PINS) {
      toast.error(`You can pin ${MAX_PINS} pages. Unpin one first.`);
      return;
    }
    const next = pins.includes(key) ? pins.filter((k) => k !== key) : [...pins, key];
    setPins(next);
    try {
      localStorage.setItem(store, JSON.stringify(next));
    } catch {
      /* private browsing: the pin lasts until the page closes */
    }
  };
  return [pins, toggle] as const;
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
        className="switcher-btn"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Switch workspace"
      >
        {(ws?.icon_url ?? ws?.roblox_group_icon) ? (
          <img src={ws?.icon_url ?? ws?.roblox_group_icon ?? ""} alt="" />
        ) : (
          <span className="switcher-fallback">{ws?.name.slice(0, 1) ?? "M"}</span>
        )}
        <span className="switcher-text">
          <strong>{ws?.name ?? "Workspace"}</strong>
          <small>{ws ? roleLabel(ws.my_role) : "Loading…"}</small>
        </span>
        <ChevronsUpDown size={14} />
      </button>
      {open && (
        <div className="menu menu-wide ws-menu" role="menu">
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
        </div>
      )}
    </div>
  );
}

function roleLabel(role: string) {
  return role.charAt(0).toUpperCase() + role.slice(1);
}
