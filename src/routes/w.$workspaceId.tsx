import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Bot,
  CalendarDays,
  Check,
  ChevronsUpDown,
  FileText,
  Gavel,
  ShieldAlert,
  Home,
  Megaphone,
  Menu,
  MessagesSquare,
  Plane,
  Plus,
  Settings,
  UsersRound,
} from "lucide-react";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { SiteNav } from "@/components/mantra/site-chrome";
import { ErrorNote, Spinner } from "@/components/mantra/ui";
import { listMyWorkspaces } from "@/lib/mantra/api.functions";
import { getMe } from "@/lib/mantra/admin.functions";
import { can, useWorkspace } from "@/lib/mantra/hooks";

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

type NavItem = { to: string; label: string; icon: typeof Home };
const nav: { section: string; items: NavItem[] }[] = [
  {
    section: "Workspace",
    items: [
      { to: "", label: "Overview", icon: Home },
      { to: "announcements", label: "Announcements", icon: Megaphone },
      { to: "staff", label: "Staff", icon: UsersRound },
      { to: "activity", label: "Activity", icon: Activity },
      { to: "sessions", label: "Sessions", icon: CalendarDays },
      { to: "notices", label: "Notices", icon: Plane },
      { to: "actions", label: "Promotions & infractions", icon: Gavel },
      { to: "moderation", label: "Moderation", icon: ShieldAlert },
      { to: "wall", label: "Wall", icon: MessagesSquare },
      { to: "documents", label: "Documents", icon: FileText },
    ],
  },
  {
    section: "Configure",
    items: [
      { to: "bot", label: "Bot", icon: Bot },
      { to: "settings", label: "Settings", icon: Settings },
    ],
  },
];

function WorkspaceLayout() {
  const { workspaceId } = Route.useParams();
  const { user, ready } = useMantraAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const ws = useWorkspace(workspaceId);
  const loadMe = useServerFn(getMe);
  const me = useQuery({ queryKey: ["me", user?.id], queryFn: () => loadMe(), enabled: !!user });
  const siteMod = me.data?.siteRole === "admin" || me.data?.siteRole === "moderator";
  const [mobile, setMobile] = useState(false);

  useEffect(() => {
    if (ready && !user) navigate({ to: "/auth", search: { next: `/w/${workspaceId}` } });
  }, [ready, user, navigate, workspaceId]);
  useEffect(() => setMobile(false), [pathname]);

  const base = `/w/${workspaceId}`;
  const sub = pathname.slice(base.length).replace(/^\//, "").split("/")[0] ?? "";

  return (
    <>
      <SiteNav />
      <div className={`app ${mobile ? "nav-open" : ""}`}>
        <aside className="side">
          <WorkspaceSwitcher current={workspaceId} />
          <nav className="side-nav">
            {nav.map((group) => (
              <div key={group.section}>
                <span className="side-label">{group.section}</span>
                {group.items.map((item) => (
                  <Link
                    key={item.to}
                    to={
                      (item.to
                        ? `/w/$workspaceId/${item.to}`
                        : "/w/$workspaceId") as "/w/$workspaceId"
                    }
                    params={{ workspaceId }}
                    className={`side-item ${sub === item.to ? "is-active" : ""}`}
                  >
                    <item.icon size={16} />
                    <span>{item.label}</span>
                  </Link>
                ))}
              </div>
            ))}
          </nav>
          {ws.data && (
            <div className="side-plan">
              <span className="chip chip-plan">{ws.data.plan ?? "free"}</span>
              <p>Pro and Ultra are coming soon.</p>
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
          <small>
            {ws ? `${ws.my_role}${can(ws.my_role, "admin") ? " · can configure" : ""}` : "…"}
          </small>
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
              <span className="switcher-fallback sm">{w.name.slice(0, 1)}</span>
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
