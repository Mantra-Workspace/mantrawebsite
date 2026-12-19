import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  ArrowRight,
  CalendarDays,
  Check,
  Circle,
  Gavel,
  Plane,
  UsersRound,
} from "lucide-react";
import { DateTile, PageHeader, timeAgo } from "@/components/mantra/ui";
import { MusicCornerCard } from "@/components/mantra/music-corner";
import { portalsFor } from "@/components/mantra/portals";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { useDisplayName } from "@/components/mantra/user-menu";
import { PERMS, type Perm } from "@/lib/mantra/perms";
import { activitySummary } from "@/lib/mantra/api.functions";
import { moderationSummary } from "@/lib/mantra/moderation.functions";
import { formatPoints } from "@/lib/mantra/points";
import { useRecords, useWorkspace } from "@/lib/mantra/hooks";
import type { Notice, Session, StaffAction, StaffMember, WallPost } from "@/lib/mantra/types";

export const Route = createFileRoute("/w/$workspaceId/")({
  head: () => ({
    meta: [
      { title: "Overview | Mantra" },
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
  announce: "announcements",
  documents: "documents",
  wall: "wall",
  activity: "activity",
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
  const ws = useWorkspace(workspaceId).data;
  const { user } = useMantraAuth();
  const { name } = useDisplayName();
  const load = useServerFn(activitySummary);
  const activity = useQuery({
    queryKey: ["activity", workspaceId, 7],
    queryFn: () => load({ data: { id: workspaceId, days: 7 } }),
  });
  const staff = useRecords<StaffMember>("staff_members", workspaceId);
  const sessions = useRecords<Session>("sessions", workspaceId);
  const notices = useRecords<Notice>("notices", workspaceId);
  const actions = useRecords<StaffAction>("staff_actions", workspaceId);
  const wall = useRecords<WallPost>("wall_posts", workspaceId);

  const upcoming = (sessions.data ?? [])
    .filter(
      (s) => new Date(s.starts_at).getTime() > Date.now() - 3600000 && s.status !== "cancelled",
    )
    .slice(0, 4);
  const activeStaff = (staff.data ?? []).filter((s) => s.status !== "inactive");
  const pending = (notices.data ?? []).filter((n) => n.status === "pending");
  const quota = ws?.quota_points ?? 0;

  const checklist = [
    { done: !!ws?.roblox_group_id, label: "Link your Roblox group", to: "integrations" },
    { done: activeStaff.length > 0, label: "Load your staff from the group", to: "staff" },
    {
      done: Object.keys(ws?.rank_access ?? {}).length > 0 || (ws?.join_min_rank ?? 0) > 0,
      label: "Decide what each rank can do",
      to: "settings",
      search: { tab: "access" },
    },
    { done: !!ws?.bot_connected_at, label: "Add the Discord bot", to: "integrations" },
    {
      done: !!ws?.game_key_hash || ws?.quota_mode === "discord",
      label: "Track time in your Roblox game",
      to: "settings",
      search: { tab: "connections" },
    },
    { done: !!ws?.adonis_enabled, label: "Log Adonis commands (optional)", to: "adonis" },
  ];
  const isAdmin = !!ws?.my_perms.admin;
  const can = PERMS.filter((p) => ws?.my_perms[p.key] && p.key !== "admin");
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
  const progress = checklist.filter((c) => c.done).length;

  const stats = [
    {
      label: "Staff",
      value: staff.data ? activeStaff.length.toString() : "–",
      icon: UsersRound,
      to: "staff",
    },
    {
      label: "Points, 7 days",
      value: activity.data ? formatPoints(activity.data.totalPoints) : "–",
      icon: Activity,
      to: "activity",
    },
    {
      label: "Upcoming sessions",
      value: sessions.data ? upcoming.length.toString() : "–",
      icon: CalendarDays,
      to: "sessions",
    },
    {
      label: "Pending notices",
      value: notices.data ? pending.length.toString() : "–",
      icon: Plane,
      to: "notices",
    },
  ];

  return (
    <div className="page">
      <PageHeader
        eyebrow={ws?.name ?? "Overview"}
        title={`Hi, ${name.split(" ")[0]}`}
        text={
          ws
            ? `You're ${ROLE_TEXT[ws.my_role]} here. ${ws.description ?? "This page shows what's happening this week and where to go next."}`
            : "Loading…"
        }
      />

      {ws && (
        <div className="two-col">
          <section className="card you-card">
            <div className="card-head">
              <div>
                <h2>Your week</h2>
                <p>How you're doing, and what's next for you.</p>
              </div>
            </div>
            <div className="you-stats">
              <Link to="/w/$workspaceId/activity" params={{ workspaceId }} className="you-stat">
                <span>Your points</span>
                <strong>{mine ? formatPoints(mine.points) : "0"}</strong>
                <small>
                  {quota
                    ? (mine?.points ?? 0) >= quota
                      ? "Quota met. Nice!"
                      : `${formatPoints(Math.max(0, quota - (mine?.points ?? 0)))} to go this week`
                    : "No weekly quota set"}
                </small>
              </Link>
              <Link to="/w/$workspaceId/sessions" params={{ workspaceId }} className="you-stat">
                <span>Your next session</span>
                <strong className="you-next">{myNext ? myNext.title : "None yet"}</strong>
                <small>
                  {myNext
                    ? `${new Date(myNext.starts_at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })} · ${mySlot ?? "Host"}`
                    : "Sign up for an open slot on Sessions"}
                </small>
              </Link>
            </div>
          </section>
          <section className="card">
            <div className="card-head">
              <div>
                <h2>What you can do here</h2>
                <p>
                  {isAdmin
                    ? "Everything. You can also change what each rank can do in Settings."
                    : "Based on your Roblox rank. Ask an admin if something's missing."}
                </p>
              </div>
            </div>
            <div className="can-list">
              {can.map((p) => (
                <Link
                  key={p.key}
                  to={`/w/$workspaceId/${PERM_PAGE[p.key] ?? ""}` as "/w/$workspaceId"}
                  params={{ workspaceId }}
                  className="can-item"
                  title={p.text}
                >
                  <Check size={13} /> {p.label}
                </Link>
              ))}
              {!can.length && <p className="muted">You can look around, but not change things.</p>}
            </div>
          </section>
        </div>
      )}

      {ws && <AttentionCard workspaceId={workspaceId} />}

      {ws && <PortalMap workspaceId={workspaceId} />}

      {ws && <MusicCornerCard ws={ws} />}

      <div className="stat-grid">
        {stats.map((s, i) => (
          <Link
            key={s.label}
            to={`/w/$workspaceId/${s.to}` as "/w/$workspaceId"}
            params={{ workspaceId }}
            className="stat"
            style={{ animationDelay: `${i * 0.05}s` }}
          >
            <span className="stat-label">
              <s.icon size={15} /> {s.label}
            </span>
            <strong>{s.value}</strong>
          </Link>
        ))}
      </div>

      {isAdmin && progress < checklist.length && (
        <section className="card setup-card">
          <div className="card-head">
            <div>
              <h2>Finish setting up</h2>
              <p>
                {progress} of {checklist.length} done. Only admins see this. Each step opens the
                right page.
              </p>
            </div>
            <div className="progress">
              <i style={{ width: `${(progress / checklist.length) * 100}%` }} />
            </div>
          </div>
          <div className="checklist">
            {checklist.map((c) => (
              <Link
                key={c.label}
                to={`/w/$workspaceId/${c.to}` as "/w/$workspaceId"}
                params={{ workspaceId }}
                {...("search" in c ? { search: c.search as never } : {})}
                className={`check-item ${c.done ? "is-done" : ""}`}
              >
                {c.done ? <Check size={15} /> : <Circle size={15} />}
                <span>{c.label}</span>
                {!c.done && <ArrowRight size={14} />}
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="two-col">
        <section className="card">
          <div className="card-head">
            <h2>Coming up</h2>
            <Link to="/w/$workspaceId/sessions" params={{ workspaceId }} className="link">
              All sessions <ArrowRight size={13} />
            </Link>
          </div>
          {upcoming.length ? (
            <div className="list">
              {upcoming.map((s) => (
                <div key={s.id} className="list-row upcoming-row">
                  <DateTile iso={s.starts_at} />
                  <div className="list-grow">
                    <strong>{s.title}</strong>
                    <small>
                      {new Date(s.starts_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}{" "}
                      · {s.host_name ?? "No host yet"}
                    </small>
                  </div>
                  <span className="chip">{s.kind}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">
              Nothing scheduled.{" "}
              <Link to="/w/$workspaceId/sessions" params={{ workspaceId }} className="link">
                Plan a session
              </Link>
            </p>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Latest on the wall</h2>
            <Link to="/w/$workspaceId/wall" params={{ workspaceId }} className="link">
              Open wall <ArrowRight size={13} />
            </Link>
          </div>
          {wall.data?.length ? (
            <div className="list">
              {wall.data.slice(0, 3).map((p) => (
                <div key={p.id} className="list-row list-top">
                  <div className="list-grow">
                    <strong>{p.author_name}</strong>
                    <p className="clamp">{p.content}</p>
                  </div>
                  <small className="muted">{timeAgo(p.created_at)}</small>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">No posts yet.</p>
          )}
        </section>
      </div>

      {activity.data && activity.data.people.length > 0 && (
        <section className="card">
          <div className="card-head">
            <div>
              <h2>This week</h2>
              <p>
                {quota
                  ? `${activity.data.people.filter((p) => p.points >= quota).length} of ${activity.data.people.length} active people met the ${formatPoints(quota)} point quota`
                  : "Most active people over the last 7 days"}
              </p>
            </div>
            <Link to="/w/$workspaceId/activity" params={{ workspaceId }} className="link">
              Leaderboard <ArrowRight size={13} />
            </Link>
          </div>
          <div className="list">
            {activity.data.people.slice(0, 5).map((p, i) => {
              const pct = quota ? Math.min(100, (p.points / quota) * 100) : 100;
              return (
                <div key={p.key} className="list-row">
                  <span className="lb-rank">{i + 1}</span>
                  <div className="list-grow">
                    <strong>{p.roblox_username}</strong>
                    <span className={`quota-bar ${pct >= 100 ? "is-met" : ""}`}>
                      <i style={{ width: `${pct}%` }} />
                    </span>
                  </div>
                  <span className={`chip ${quota && p.points >= quota ? "chip-active" : ""}`}>
                    {formatPoints(p.points)} pts
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <h2>Recent staff actions</h2>
          <Link to="/w/$workspaceId/actions" params={{ workspaceId }} className="link">
            View log <ArrowRight size={13} />
          </Link>
        </div>
        {actions.data?.length ? (
          <div className="list">
            {actions.data.slice(0, 5).map((a) => (
              <div key={a.id} className="list-row action-row">
                <span className={`action-dot action-${a.kind}`}>
                  <Gavel size={13} />
                </span>
                <div className="list-grow">
                  <strong>{a.target_name}</strong>{" "}
                  <span className="muted">
                    · {a.kind}
                    {a.to_rank ? ` to ${a.to_rank}` : ""}
                  </span>
                  <small>{a.reason}</small>
                </div>
                <small className="muted">{timeAgo(a.created_at)}</small>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">No promotions or infractions logged yet.</p>
        )}
      </section>
    </div>
  );
}

/** Moderation work waiting on this person: evidence to add, punishments and appeals to review. */
function AttentionCard({ workspaceId }: { workspaceId: string }) {
  const load = useServerFn(moderationSummary);
  const q = useQuery({
    queryKey: ["mod-summary", workspaceId],
    queryFn: () => load({ data: { id: workspaceId } }),
  });
  const d = q.data;
  if (!d) return null;
  const items = [
    {
      n: d.needsEvidence,
      label: "of your punishments need evidence",
      to: "my-actions",
    },
    { n: d.pendingReview, label: "punishments waiting for review", to: "review" },
    { n: d.pendingAppeals, label: "appeals waiting for a decision", to: "appeals" },
  ].filter((i) => i.n > 0);
  if (!items.length) return null;
  return (
    <section className="card attention-card">
      <div className="card-head">
        <div>
          <h2>Needs your attention</h2>
          <p>Moderation work that's waiting on you.</p>
        </div>
      </div>
      <div className="attention-list">
        {items.map((i) => (
          <Link
            key={i.to}
            to={`/w/$workspaceId/${i.to}` as "/w/$workspaceId"}
            params={{ workspaceId }}
            className="attention-item"
          >
            <strong>{i.n}</strong>
            <span>{i.label}</span>
            <ArrowRight size={14} />
          </Link>
        ))}
      </div>
    </section>
  );
}

/** The workspace's portals at a glance, so people know where everything lives. */
function PortalMap({ workspaceId }: { workspaceId: string }) {
  const ws = useWorkspace(workspaceId).data;
  const load = useServerFn(moderationSummary);
  const summary = useQuery({
    queryKey: ["mod-summary", workspaceId],
    queryFn: () => load({ data: { id: workspaceId } }),
  });
  const portals = portalsFor(ws?.my_perms);
  if (!portals.length) return null;
  return (
    <section className="portal-map">
      <div className="portal-map-head">
        <h2>Where everything is</h2>
        <p className="muted">
          Your workspace is split into portals. You see the ones your rank can use.
        </p>
      </div>
      <div className="portal-map-grid">
        {portals.map((p) => {
          const waiting = p.pages.reduce(
            (n, pg) => n + (pg.badge ? (summary.data?.[pg.badge] ?? 0) : 0),
            0,
          );
          return (
            <Link
              key={p.id}
              to="/w/$workspaceId/portal/$portal"
              params={{ workspaceId, portal: p.id }}
              className={`portal-card portal-${p.id}`}
            >
              <span className="portal-card-icon">
                <p.icon size={20} />
              </span>
              <strong>
                {p.label}
                {waiting > 0 && <span className="side-badge">{waiting}</span>}
              </strong>
              <small>{p.text}</small>
              <span className="portal-card-pages">{p.pages.map((pg) => pg.label).join(", ")}</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
