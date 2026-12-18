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
  History,
  ShieldAlert,
  ClipboardCheck,
  Upload,
  Scale,
  UserSearch,
  Terminal,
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
import { moderationSummary } from "@/lib/mantra/moderation.functions";
import type { Perm } from "@/lib/mantra/perms";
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

type NavItem = {
  to: string;
  label: string;
  hint: string;
  icon: typeof Home;
  /** Only shown to people with this permission. */
  perm?: Perm;
  /** Which count from the moderation summary to show as a badge. */
  badge?: "pendingReview" | "needsEvidence" | "pendingAppeals";
};
/** Grouped by what people come to do, each with a short hint so it's clear what's inside. */
const nav: { section: string; items: NavItem[] }[] = [
  {
    section: "",
    items: [{ to: "", label: "Overview", hint: "What's happening this week", icon: Home }],
  },
  {
    section: "Your team",
    items: [
      { to: "staff", label: "Staff", hint: "Everyone and their rank", icon: UsersRound },
      { to: "activity", label: "Activity", hint: "Points and quota", icon: Activity },
      { to: "sessions", label: "Sessions", hint: "Trainings and shifts", icon: CalendarDays },
      { to: "notices", label: "Leave requests", hint: "Time off to approve", icon: Plane },
      { to: "actions", label: "Promotions & warnings", hint: "Everyone's record", icon: Gavel },
      { to: "audit", label: "Audit log", hint: "Everything that changed", icon: History },
    ],
  },
  {
    section: "Talk",
    items: [
      {
        to: "announcements",
        label: "Announcements",
        hint: "Updates for all staff",
        icon: Megaphone,
      },
      { to: "wall", label: "Wall", hint: "Casual posts", icon: MessagesSquare },
      { to: "documents", label: "Documents", hint: "Handbooks and guides", icon: FileText },
    ],
  },
  {
    section: "Moderation",
    items: [
      {
        to: "review",
        label: "Review queue",
        hint: "Approve or decline punishments",
        icon: ClipboardCheck,
        perm: "review",
        badge: "pendingReview",
      },
      {
        to: "my-actions",
        label: "My actions",
        hint: "Add evidence to your punishments",
        icon: Upload,
        badge: "needsEvidence",
      },
      {
        to: "appeals",
        label: "Appeals",
        hint: "Players asking for a second look",
        icon: Scale,
        perm: "review",
        badge: "pendingAppeals",
      },
      {
        to: "players",
        label: "Player history",
        hint: "Look anyone up",
        icon: UserSearch,
        perm: "moderation",
      },
      {
        to: "adonis",
        label: "In-game commands",
        hint: "Adonis log and setup",
        icon: Terminal,
        perm: "moderation",
      },
      {
        to: "moderation",
        label: "Discord cases",
        hint: "Warns, kicks and bans",
        icon: ShieldAlert,
      },
    ],
  },
  {
    section: "Setup",
    items: [
      { to: "bot", label: "Discord bot", hint: "Server, roles and verify", icon: Bot },
      { to: "settings", label: "Settings", hint: "Group, quota and team", icon: Settings },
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

  return (
    <>
      <SiteNav />
      <div className={`app ${mobile ? "nav-open" : ""}`}>
        <aside className="side">
          <WorkspaceSwitcher current={workspaceId} />
          <WorkspaceSearchButton workspaceId={workspaceId} />
          <nav className="side-nav">
            {nav.map((group) => (
              <div key={group.section}>
                {group.section && <span className="side-label">{group.section}</span>}
                {group.items
                  .filter((item) => !item.perm || ws.data?.my_perms?.[item.perm])
                  .map((item) => (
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
                      <item.icon size={17} />
                      <span className="side-item-text">
                        <span>{item.label}</span>
                        <small>{item.hint}</small>
                      </span>
                      {item.badge && (summary.data?.[item.badge] ?? 0) > 0 && (
                        <span className="side-badge">{summary.data?.[item.badge]}</span>
                      )}
                    </Link>
                  ))}
              </div>
            ))}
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
