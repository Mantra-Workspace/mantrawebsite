import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  Bot,
  Cable,
  CalendarPlus,
  ClipboardCheck,
  History,
  KeyRound,
  LayoutGrid,
  Megaphone,
  Settings,
  TrendingUp,
  UserPlus,
  BadgeCheck,
  CalendarClock,
  Check,
  Circle,
  Gauge,
  MessageCircle,
  Plane,
  Trophy,
  UsersRound,
} from "lucide-react";
import { DateTile, timeAgo } from "@/components/mantra/ui";
import { MusicCornerCard } from "@/components/mantra/music-corner";
import { portalsFor } from "@/components/mantra/portals";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { useDisplayName } from "@/components/mantra/user-menu";
import {
  ModHero,
  Notice,
  Panel,
  QuotaBar,
  QuickLink,
  StatRow,
  ViewAll,
  quotaState,
} from "@/components/mantra/mod-kit";
import { getMe } from "@/lib/mantra/admin.functions";
import { PERMS, type Perm } from "@/lib/mantra/perms";
import { GettingStartedCard } from "@/components/mantra/onboarding";
import { activitySummary } from "@/lib/mantra/api.functions";
import { moderationSummary } from "@/lib/mantra/moderation.functions";
import { formatPoints } from "@/lib/mantra/points";
import { useRecords, useWorkspace } from "@/lib/mantra/hooks";
import type {
  Notice as LeaveNotice,
  Session,
  StaffAction,
  StaffMember,
  WallPost,
} from "@/lib/mantra/types";

export const Route = createFileRoute("/w/$workspaceId/")({
  head: () => ({
    meta: [
      { title: "Mantra Overview" },
      { name: "description", content: "Your workspace at a glance." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Overview,
});

/** Where each permission is used, so "what you can do" links straight to it. */
const PERM_PAGE: Partial<Record<Perm, string>> = {
  sessions: "sessions",
  attend: "sessions",
  leave_request: "notices",
  leave_review: "notices",
  records: "actions",
  moderation: "moderation",
  review: "review",
  announce: "announcements",
  documents: "documents",
  wall: "wall",
  activity: "activity",
  trainings: "trainings",
  tasks: "tasks",
  message: "chat",
  channels: "chat",
  admin: "settings",
};
const ROLE_TEXT = {
  owner: "the owner",
  admin: "an admin",
  manager: "a manager",
  staff: "staff",
} as const;

function Overview() {
  const { workspaceId } = Route.useParams();
  const navigate = useNavigate();
  const ws = useWorkspace(workspaceId).data;
  const { user } = useMantraAuth();
  const { name } = useDisplayName();
  const load = useServerFn(activitySummary);
  const loadSummary = useServerFn(moderationSummary);
  const loadMe = useServerFn(getMe);
  const me = useQuery({
    queryKey: ["me", user?.id],
    queryFn: () => loadMe(),
    enabled: !!user,
    staleTime: 300000,
  });
  const siteRole = me.data?.siteRole ?? null;
  const activity = useQuery({
    queryKey: ["activity", workspaceId, 7],
    queryFn: () => load({ data: { id: workspaceId, days: 7 } }),
  });
  const summary = useQuery({
    queryKey: ["mod-summary", workspaceId],
    queryFn: () => loadSummary({ data: { id: workspaceId } }),
  });
  const staff = useRecords<StaffMember>("staff_members", workspaceId);
  const sessions = useRecords<Session>("sessions", workspaceId);
  const notices = useRecords<LeaveNotice>("notices", workspaceId);
  const actions = useRecords<StaffAction>("staff_actions", workspaceId);
  const wall = useRecords<WallPost>("wall_posts", workspaceId);

  if (!ws) return null;

  const upcoming = (sessions.data ?? [])
    .filter(
      (s) => new Date(s.starts_at).getTime() > Date.now() - 3600000 && s.status !== "cancelled",
    )
    .slice(0, 4);
  const activeStaff = (staff.data ?? []).filter((s) => s.status !== "inactive");
  const pending = (notices.data ?? []).filter((n) => n.status === "pending");
  const quota = ws.quota_points ?? 0;
  const isAdmin = ws.my_perms.admin;
  const isWorkspaceAdmin = ws.my_perms.admin || ws.my_role === "owner" || ws.my_role === "admin";
  // Workspace owners/admins and Mantra admins/moderators get the admin view, not the staff one.
  const adminView = isWorkspaceAdmin || siteRole === "admin" || siteRole === "moderator";
  const can = PERMS.filter((p) => ws.my_perms[p.key] && p.key !== "admin");
  const myName = String(user?.user_metadata?.["roblox_username"] ?? "").toLowerCase();
  const mine = activity.data?.people.find((p) => p.roblox_username.toLowerCase() === myName);
  const myNext = (sessions.data ?? [])
    .filter(
      (s) =>
        new Date(s.starts_at).getTime() > Date.now() &&
        s.status !== "cancelled" &&
        (s.host_user_id === user?.id || (s.slots ?? []).some((x) => x.user_id === user?.id)),
    )
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
  const mySlot = myNext?.slots?.find((x) => x.user_id === user?.id)?.name;
  const myPoints = mine?.points ?? 0;
  const people = activity.data?.people ?? [];
  const metCount = quota > 0 ? people.filter((p) => p.points >= quota).length : 0;
  const teamPct = people.length ? Math.round((metCount / people.length) * 100) : 0;
  const myQuota = quotaState(myPoints, quota);
  const pendingTotal =
    pending.length + (summary.data?.pendingReview ?? 0) + (summary.data?.pendingAppeals ?? 0);

  const checklist = [
    { done: !!ws.roblox_group_id, label: "Link your Roblox group", to: "integrations" },
    { done: activeStaff.length > 0, label: "Load your staff from the group", to: "staff" },
    {
      done: Object.keys(ws.rank_access ?? {}).length > 0 || (ws.join_min_rank ?? 0) > 0,
      label: "Decide what each rank can do",
      to: "settings",
      search: { tab: "access" },
    },
    { done: !!ws.bot_connected_at, label: "Add the Discord bot", to: "integrations" },
    {
      done: !!ws.game_key_hash || ws.quota_mode === "discord",
      label: "Track time in your Roblox game",
      to: "settings",
      search: { tab: "connections" },
    },
    { done: !!ws.adonis_enabled, label: "Log Adonis commands (optional)", to: "adonis" },
  ];
  const progress = checklist.filter((c) => c.done).length;

  const s = summary.data;
  const waiting = s
    ? [
        { n: s.needsEvidence, label: "of your punishments need evidence", to: "my-actions" },
        {
          n: s.myTasks,
          label: `${s.myTasks === 1 ? "task" : "tasks"} for you to do`,
          to: "tasks",
        },
        {
          n: s.tasksToCheck,
          label: `${s.tasksToCheck === 1 ? "task" : "tasks"} to check`,
          to: "tasks",
        },
        {
          n: s.pendingReview,
          label: `${s.pendingReview === 1 ? "punishment" : "punishments"} waiting for review`,
          to: "review",
        },
        {
          n: s.pendingAppeals,
          label: `${s.pendingAppeals === 1 ? "appeal" : "appeals"} waiting for a decision`,
          to: "appeals",
        },
      ].filter((i) => i.n > 0)
    : [];
  const go = (to: string) =>
    void navigate({ to: `/w/$workspaceId/${to}` as "/w/$workspaceId", params: { workspaceId } });
  const heroRole = isWorkspaceAdmin
    ? ROLE_TEXT[ws.my_role]
    : siteRole === "moderator"
      ? "a Mantra moderator"
      : "a Mantra admin";
  const adminWaiting = s
    ? [
        {
          n: pending.length,
          label: `leave ${pending.length === 1 ? "request" : "requests"} waiting`,
          to: "notices",
        },
        {
          n: s.myTasks,
          label: `${s.myTasks === 1 ? "task" : "tasks"} for you to do`,
          to: "tasks",
        },
        {
          n: s.tasksToCheck,
          label: `${s.tasksToCheck === 1 ? "task" : "tasks"} to check`,
          to: "tasks",
        },
        {
          n: s.pendingReview,
          label: `${s.pendingReview === 1 ? "punishment" : "punishments"} waiting for review`,
          to: "review",
        },
        {
          n: s.pendingAppeals,
          label: `${s.pendingAppeals === 1 ? "appeal" : "appeals"} waiting for a decision`,
          to: "appeals",
        },
      ].filter((i) => i.n > 0)
    : [];

  return (
    <div className="page mp-page ov-page">
      <GettingStartedCard workspaceId={workspaceId} />
      <ModHero
        icon={Gauge}
        eyebrow={ws.name}
        title={adminView ? "Admin overview" : `Hi, ${name.split(" ")[0]}`}
        text={
          adminView
            ? `You're ${heroRole} here. ${
                ws.description ??
                "Here's how your workspace is doing and what needs your attention."
              }`
            : `You're ${ROLE_TEXT[ws.my_role]} here. ${ws.description ?? "Here's your week, what's waiting on you and where everything lives."}`
        }
        aside={
          adminView ? (
            <aside className="mp-todo quota-card">
              <div className="quota-card-head">
                <div>
                  <small>Team quota this week</small>
                  <strong>
                    {quota
                      ? people.length
                        ? `${metCount} of ${people.length} met the goal`
                        : "No activity yet"
                      : "No weekly goal set"}
                  </strong>
                </div>
                {quota > 0 && people.length > 0 && (
                  <span className={`quota-status ${teamPct >= 100 ? "is-met" : ""}`}>
                    {teamPct}%
                  </span>
                )}
              </div>
              {quota > 0 ? (
                <>
                  <QuotaBar
                    value={metCount}
                    quota={people.length || 1}
                    tone="green"
                    label={`${metCount} of ${people.length} people met the weekly goal`}
                  />
                  <p className="quota-card-note">
                    {formatPoints(quota)} points per person each week.{" "}
                    <Link to="/w/$workspaceId/settings" params={{ workspaceId }} className="link">
                      Quota settings
                    </Link>
                  </p>
                </>
              ) : (
                <p className="quota-card-note">
                  <Link to="/w/$workspaceId/settings" params={{ workspaceId }} className="link">
                    Set a weekly goal
                  </Link>{" "}
                  so staff know how active to be.
                </p>
              )}
              <div className="mp-todo-grid">
                <Link
                  to="/w/$workspaceId/activity"
                  params={{ workspaceId }}
                  className="mp-todo-tile tone-green"
                >
                  <strong>{activity.data ? formatPoints(activity.data.totalPoints) : "..."}</strong>
                  <small>Team points</small>
                </Link>
                <Link
                  to="/w/$workspaceId/settings"
                  params={{ workspaceId }}
                  className="mp-todo-tile tone-blue"
                >
                  <strong>{quota ? `${formatPoints(quota)} pts` : "Not set"}</strong>
                  <small>Weekly goal</small>
                </Link>
              </div>
            </aside>
          ) : (
            <aside className="mp-todo quota-card">
              <div className="quota-card-head">
                <div>
                  <small>Weekly quota</small>
                  <strong>
                    {quota
                      ? `${activity.data ? formatPoints(myPoints) : "..."} / ${formatPoints(quota)} points`
                      : "No weekly goal set"}
                  </strong>
                </div>
                {quota > 0 && (
                  <span className={`quota-status ${myQuota.met ? "is-met" : ""}`}>
                    {myQuota.met ? "Met" : `${myQuota.pct}%`}
                  </span>
                )}
              </div>
              {quota > 0 ? <QuotaBar value={myPoints} quota={quota} /> : null}
              <p className="quota-card-note">
                {!quota
                  ? "No weekly goal is set for this workspace."
                  : myQuota.met
                    ? "You've met this week's goal. Nice work!"
                    : `${formatPoints(Math.max(0, quota - myPoints))} points left to reach this week's goal.`}
              </p>
              <div className="mp-todo-grid">
                <Link
                  to="/w/$workspaceId/activity"
                  params={{ workspaceId }}
                  className="mp-todo-tile tone-green"
                >
                  <strong>{activity.data ? formatPoints(myPoints) : "..."}</strong>
                  <small>Your points</small>
                </Link>
                <Link
                  to="/w/$workspaceId/sessions"
                  params={{ workspaceId }}
                  className="mp-todo-tile tone-blue"
                >
                  <strong className="ov-next">{myNext ? myNext.title : "None yet"}</strong>
                  <small>
                    {myNext
                      ? `${new Date(myNext.starts_at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}, ${mySlot ?? "Host"}`
                      : "Your next session"}
                  </small>
                </Link>
              </div>
            </aside>
          )
        }
      />

      {adminView && siteRole && !isWorkspaceAdmin && (
        <Notice
          tone="blue"
          icon={BadgeCheck}
          title={siteRole === "moderator" ? "Mantra moderation view" : "Mantra admin view"}
          text="You can see this workspace as part of the Mantra team."
          action={
            <Link to="/admin" className="mp-btn is-ghost">
              Open portal <ArrowRight size={14} />
            </Link>
          }
        />
      )}
      {adminView ? (
        adminWaiting.length > 0 ? (
          <Notice
            tone="amber"
            title="Needs admin attention"
            text={adminWaiting.map((w) => `${w.n} ${w.label}`).join(", ")}
            action={
              <button
                type="button"
                className="mp-btn is-ghost"
                onClick={() => go(adminWaiting[0]!.to)}
              >
                Open <ArrowRight size={14} />
              </button>
            }
          />
        ) : isWorkspaceAdmin && progress < checklist.length ? (
          <Notice
            tone="blue"
            icon={Circle}
            title={`Setup is ${progress} of ${checklist.length} done`}
            text="Finish the checklist below so everything works for your staff."
          />
        ) : (
          <Notice
            tone="green"
            icon={BadgeCheck}
            title="All clear"
            text="Nothing needs an admin right now."
          />
        )
      ) : waiting.length > 0 ? (
        <Notice
          tone="amber"
          title="Waiting on you"
          text={waiting.map((w) => `${w.n} ${w.label}`).join(", ")}
          action={
            <button type="button" className="mp-btn is-ghost" onClick={() => go(waiting[0]!.to)}>
              Start <ArrowRight size={14} />
            </button>
          }
        />
      ) : (
        <Notice
          tone="green"
          icon={BadgeCheck}
          title="You're all caught up"
          text="Nothing is waiting on you right now."
        />
      )}

      <QuickActions workspaceId={workspaceId} perms={ws.my_perms} waiting={s} admin={adminView} />

      {adminView ? (
        <StatRow
          onPick={(k) => go(k === "quota" ? "activity" : k === "requests" ? "notices" : k)}
          items={[
            {
              key: "staff",
              icon: UsersRound,
              tone: "green",
              value: staff.data ? activeStaff.length : null,
              label: "Staff",
              sub: "Active on the team",
            },
            {
              key: "quota",
              icon: Trophy,
              tone: "green",
              value: activity.data ? metCount : null,
              label: "Met the quota",
              sub: quota
                ? `of ${people.length} active people, goal ${formatPoints(quota)} pts`
                : "No weekly goal set",
            },
            {
              key: "sessions",
              icon: CalendarClock,
              tone: "blue",
              value: sessions.data ? upcoming.length : null,
              label: "Coming up",
              sub: "Sessions planned",
            },
            {
              key: "requests",
              icon: Plane,
              tone: "amber",
              value: summary.data && notices.data ? pendingTotal : null,
              label: "Waiting on admins",
              sub: "Leave, reviews and appeals",
            },
          ]}
        />
      ) : (
        <StatRow
          onPick={go}
          items={[
            {
              key: "staff",
              icon: UsersRound,
              tone: "green",
              value: staff.data ? activeStaff.length : null,
              label: "Staff",
              sub: "Active on the team",
            },
            {
              key: "activity",
              icon: Trophy,
              tone: "green",
              value: activity.data ? formatPoints(activity.data.totalPoints) : null,
              label: "Points",
              sub: "Everyone, last 7 days",
            },
            {
              key: "sessions",
              icon: CalendarClock,
              tone: "blue",
              value: sessions.data ? upcoming.length : null,
              label: "Coming up",
              sub: "Sessions planned",
            },
            {
              key: "notices",
              icon: Plane,
              tone: "amber",
              value: notices.data ? pending.length : null,
              label: "Leave requests",
              sub: "Waiting for a decision",
            },
          ]}
        />
      )}

      <PortalGrid workspaceId={workspaceId} waitingBy={s} admin={adminView} />

      <div className="mp-split">
        <div className="mp-stack">
          <Panel
            title="Coming up"
            sub="The next sessions on the calendar."
            tools={<ViewAll workspaceId={workspaceId} to="sessions" label="All sessions" />}
          >
            {upcoming.length ? (
              <ul className="mp-rows">
                {upcoming.map((x) => (
                  <li key={x.id} className="mp-row">
                    <DateTile iso={x.starts_at} />
                    <div className="mp-row-main">
                      <div className="mp-row-title">
                        <strong>{x.title}</strong>
                        <span className="mp-pill tone-grey">{x.kind}</span>
                      </div>
                      <small className="mp-meta">
                        <span>
                          {new Date(x.starts_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        <span>{x.host_name ?? "No host yet"}</span>
                      </small>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mp-empty">
                <span className="mp-icon">
                  <CalendarClock size={18} />
                </span>
                <strong>Nothing scheduled</strong>
                <p>
                  <Link to="/w/$workspaceId/sessions" params={{ workspaceId }} className="link">
                    Plan a session
                  </Link>{" "}
                  so staff can sign up.
                </p>
              </div>
            )}
          </Panel>

          {activity.data && activity.data.people.length > 0 && (
            <Panel
              title="This week's leaderboard"
              sub={
                quota
                  ? `${activity.data.people.filter((p) => p.points >= quota).length} of ${activity.data.people.length} active people met the ${formatPoints(quota)} point goal.`
                  : "The most active people over the last 7 days."
              }
              tools={<ViewAll workspaceId={workspaceId} to="activity" label="Full list" />}
            >
              <ul className="mp-rows">
                {activity.data.people.slice(0, 5).map((p, i) => {
                  const st = quotaState(p.points, quota);
                  return (
                    <li key={p.key} className="mp-row ov-lb">
                      <span className="ov-rank">{i + 1}</span>
                      <div className="mp-row-main ov-lb-main">
                        <div className="ov-lb-top">
                          <strong>{p.roblox_username}</strong>
                          <span className="ov-lb-points">
                            <b>{formatPoints(p.points)}</b>
                            <small>{quota > 0 ? ` / ${formatPoints(quota)} pts` : " pts"}</small>
                          </span>
                        </div>
                        {quota > 0 && (
                          <QuotaBar
                            value={p.points}
                            quota={quota}
                            label={`${p.roblox_username}: ${p.points} of ${quota} points`}
                          />
                        )}
                      </div>
                      {quota > 0 && (
                        <span className={`quota-status ${st.met ? "is-met" : ""}`}>{st.label}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Panel>
          )}

          <Panel
            title="Recent staff actions"
            sub="Promotions, demotions, warnings and notes."
            tools={<ViewAll workspaceId={workspaceId} to="actions" label="View log" />}
          >
            {actions.data?.length ? (
              <ul className="mp-rows">
                {actions.data.slice(0, 5).map((a) => (
                  <li key={a.id} className="mp-row">
                    <div className="mp-row-main">
                      <div className="mp-row-title">
                        <strong>{a.target_name}</strong>
                        <span className="mp-pill tone-grey">
                          {a.kind}
                          {a.to_rank ? ` to ${a.to_rank}` : ""}
                        </span>
                      </div>
                      {a.reason && <p className="mp-row-text">{a.reason}</p>}
                    </div>
                    <small className="mp-row-time">{timeAgo(a.created_at)}</small>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mp-pad mp-foot-hint">No promotions or warnings logged yet.</p>
            )}
          </Panel>

          {/* Fills the space under the left column instead of a full-width row at the end. */}
          <MusicCornerCard ws={ws} />
        </div>

        <div className="mp-stack">
          {isAdmin && progress < checklist.length && (
            <Panel
              title="Finish setting up"
              sub={`${progress} of ${checklist.length} done. Only admins see this.`}
            >
              <div className="ov-checklist">
                {checklist.map((c) => (
                  <Link
                    key={c.label}
                    to={`/w/$workspaceId/${c.to}` as "/w/$workspaceId"}
                    params={{ workspaceId }}
                    {...("search" in c ? { search: c.search as never } : {})}
                    className={`ov-check ${c.done ? "is-done" : ""}`}
                  >
                    {c.done ? <Check size={16} /> : <Circle size={16} />}
                    <span>{c.label}</span>
                    {!c.done && <ArrowRight size={14} />}
                  </Link>
                ))}
              </div>
            </Panel>
          )}

          {adminView ? (
            <Panel title="Admin shortcuts" sub="The tools you use to run this workspace.">
              <div className="ov-admin-links">
                {[
                  {
                    to: "settings",
                    icon: Settings,
                    title: "Workspace basics",
                    text: "Name, Roblox group and weekly quota",
                  },
                  {
                    to: "settings",
                    search: { tab: "access" },
                    icon: UserPlus,
                    title: "Invites & access",
                    text: "Who can join and what they can do",
                  },
                  {
                    to: "roles",
                    icon: KeyRound,
                    title: "Roles",
                    text: "Make roles and sync them to Discord",
                  },
                  {
                    to: "integrations",
                    icon: Cable,
                    title: "Roblox & servers",
                    text: "Your group, servers and reports",
                  },
                  {
                    to: "bot",
                    icon: Bot,
                    title: "Discord bot",
                    text: "Channels, commands and quota report",
                  },
                  {
                    to: "audit",
                    icon: History,
                    title: "Audit log",
                    text: "Every change, who made it and when",
                  },
                  {
                    to: "settings",
                    search: { tab: "plan" },
                    icon: LayoutGrid,
                    title: "Plan",
                    text: "What's included and what you use",
                  },
                ].map((l) => (
                  <Link
                    key={l.title}
                    to={`/w/$workspaceId/${l.to}` as "/w/$workspaceId"}
                    params={{ workspaceId }}
                    {...("search" in l ? { search: l.search as never } : {})}
                    className="ov-admin-link"
                  >
                    <span className="ov-admin-icon">
                      <l.icon size={16} />
                    </span>
                    <span className="ov-admin-text">
                      <strong>{l.title}</strong>
                      <small>{l.text}</small>
                    </span>
                    <ArrowRight size={14} />
                  </Link>
                ))}
              </div>
            </Panel>
          ) : (
            <Panel
              title="What you can do"
              sub="Based on your Roblox rank. Ask an admin if something's missing."
            >
              <div className="ov-can">
                {can.map((p) => (
                  <Link
                    key={p.key}
                    to={`/w/$workspaceId/${PERM_PAGE[p.key] ?? ""}` as "/w/$workspaceId"}
                    params={{ workspaceId }}
                    className="ov-can-item"
                    title={p.text}
                  >
                    <Check size={13} /> {p.label}
                  </Link>
                ))}
                {!can.length && (
                  <p className="mp-foot-hint">You can look around, but not change things.</p>
                )}
              </div>
            </Panel>
          )}

          <Panel
            title="On the wall"
            sub="The latest casual posts from the team."
            tools={<ViewAll workspaceId={workspaceId} to="wall" label="Open wall" />}
          >
            {wall.data?.length ? (
              <ul className="mp-rows">
                {wall.data.slice(0, 3).map((p) => (
                  <li key={p.id} className="mp-row">
                    <span className="mp-icon">
                      <MessageCircle size={17} />
                    </span>
                    <div className="mp-row-main">
                      <strong>{p.author_name}</strong>
                      <p className="mp-row-text clamp">{p.content}</p>
                    </div>
                    <small className="mp-row-time">{timeAgo(p.created_at)}</small>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mp-pad mp-foot-hint">No posts yet.</p>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

/** The everyday jobs this person's rank can do, one click each. */
function QuickActions({
  workspaceId,
  perms,
  waiting,
  admin,
}: {
  workspaceId: string;
  perms: Record<string, boolean>;
  waiting: { pendingReview: number } | undefined;
  admin?: boolean;
}) {
  const adminItems = [
    perms["review"] && {
      to: "review",
      icon: ClipboardCheck,
      title: "Review queue",
      text: "Keep or undo punishments with evidence.",
      badge: waiting?.pendingReview,
    },
    {
      to: "settings",
      icon: Settings,
      title: "Workspace basics",
      text: "Name, Roblox group and weekly quota.",
    },
    {
      to: "settings",
      search: { tab: "access" },
      icon: UserPlus,
      title: "Invite staff",
      text: "Share an invite and choose what each rank can do.",
    },
    {
      to: "roles",
      icon: KeyRound,
      title: "Roles",
      text: "Make roles like Trainer and sync them to Discord.",
    },
    {
      to: "bot",
      icon: Bot,
      title: "Discord bot",
      text: "Channels, commands and the quota report.",
    },
    perms["announce"] && {
      to: "announcements",
      icon: Megaphone,
      title: "Post an announcement",
      text: "Tell every staff member something important.",
    },
  ].filter(Boolean) as {
    to: string;
    icon: typeof Plane;
    title: string;
    text: string;
    badge?: number;
    search?: Record<string, string>;
  }[];
  const staffItems = [
    perms["review"] && {
      to: "review",
      icon: ClipboardCheck,
      title: "Review punishments",
      text: "Keep or undo what moderators did in game.",
      badge: waiting?.pendingReview,
    },
    perms["sessions"] && {
      to: "sessions",
      icon: CalendarPlus,
      title: "Plan a session",
      text: "Pick a time and open slots for co-hosts and helpers.",
    },
    perms["records"] && {
      to: "actions",
      icon: TrendingUp,
      title: "Promote or warn someone",
      text: "Add a promotion, demotion, warning or note.",
    },
    perms["announce"] && {
      to: "announcements",
      icon: Megaphone,
      title: "Post an announcement",
      text: "Tell every staff member something important.",
    },
    perms["admin"] && {
      to: "settings",
      search: { tab: "access" },
      icon: UserPlus,
      title: "Invite staff",
      text: "Share an invite and choose what each rank can do.",
    },
    perms["leave_request"] && {
      to: "notices",
      icon: Plane,
      title: "Ask for time off",
      text: "So nobody counts you as inactive while you're away.",
    },
  ].filter(Boolean) as {
    to: string;
    icon: typeof Plane;
    title: string;
    text: string;
    badge?: number;
    search?: Record<string, string>;
  }[];
  const items = admin ? adminItems : staffItems;
  if (!items.length) return null;
  return (
    <Panel
      title={admin ? "Admin actions" : "Quick actions"}
      sub={
        admin
          ? "The admin tools you use most, one click away."
          : "The things you do most, one click away."
      }
    >
      <div className="mp-quick-list ov-quick">
        {items.slice(0, 6).map((i) => (
          <QuickLink
            key={i.title}
            workspaceId={workspaceId}
            to={i.to}
            icon={i.icon}
            title={i.title}
            text={i.text}
            badge={i.badge}
            search={i.search}
          />
        ))}
      </div>
    </Panel>
  );
}

/** The workspace's portals, so people know where everything lives. */
function PortalGrid({
  workspaceId,
  waitingBy,
  admin,
}: {
  workspaceId: string;
  waitingBy: Record<string, unknown> | undefined;
  admin?: boolean;
}) {
  const ws = useWorkspace(workspaceId).data;
  const portals = portalsFor(ws?.my_perms, admin ? "admin" : null);
  if (!portals.length) return null;
  return (
    <Panel
      title="Where everything is"
      sub={
        admin
          ? "Your Admin portal comes first. Staff, Moderation and Management are there when you need them."
          : "Your workspace is split into portals. You only see the ones your rank can use."
      }
    >
      <div className="ov-portals">
        {portals.map((p) => {
          const waiting = p.pages.reduce(
            (n, pg) => n + (pg.badge ? Number(waitingBy?.[pg.badge] ?? 0) : 0),
            0,
          );
          return (
            <Link
              key={p.id}
              to="/w/$workspaceId/portal/$portal"
              params={{ workspaceId, portal: p.id }}
              className="ov-portal"
            >
              <span className="ov-portal-top">
                <span className="mp-icon">
                  <p.icon size={20} />
                </span>
                {waiting > 0 && <span className="mp-count">{waiting}</span>}
              </span>
              <strong>{p.label}</strong>
              <small>{p.text}</small>
              <span className="ov-portal-pages">
                {p.pages.length} {p.pages.length === 1 ? "page" : "pages"} <ArrowRight size={13} />
              </span>
            </Link>
          );
        })}
      </div>
    </Panel>
  );
}
