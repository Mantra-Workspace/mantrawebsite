import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import {
  CalendarDays,
  FileText,
  Gavel,
  History,
  Megaphone,
  Plane,
  Search,
  ShieldAlert,
  UsersRound,
} from "lucide-react";
import { Empty, ErrorNote, PageHeader, Spinner, timeAgo } from "@/components/mantra/ui";
import { Select } from "@/components/mantra/controls";
import { useRecords, useWorkspace } from "@/lib/mantra/hooks";
import { listAnnouncements } from "@/lib/mantra/workspace.functions";
import { GlassButton } from "@/components/liquid-glass";
import type {
  MantraDocument,
  ModCase,
  Notice,
  Session,
  StaffAction,
  StaffMember,
} from "@/lib/mantra/types";

export const Route = createFileRoute("/w/$workspaceId/audit")({
  head: () => ({
    meta: [
      { title: "Mantra Audit log" },
      { name: "description", content: "Everything that changed in this workspace." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuditPage,
});

type Category = "all" | "staff" | "sessions" | "leave" | "records" | "moderation" | "content";

type Event = {
  id: string;
  at: string;
  category: Exclude<Category, "all">;
  label: string;
  title: string;
  detail: string;
  to: string;
  icon: typeof History;
};

const CATEGORY_OPTIONS: { value: Category; label: string }[] = [
  { value: "all", label: "All activity" },
  { value: "staff", label: "Staff roster" },
  { value: "sessions", label: "Sessions" },
  { value: "leave", label: "Leave requests" },
  { value: "records", label: "Staff record" },
  { value: "moderation", label: "Moderation" },
  { value: "content", label: "Wall & docs" },
];

function AuditPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const actions = useRecords<StaffAction>("staff_actions", workspaceId);
  const mods = useRecords<ModCase>("mod_cases", workspaceId);
  const sessions = useRecords<Session>("sessions", workspaceId);
  const notices = useRecords<Notice>("notices", workspaceId);
  const documents = useRecords<MantraDocument>("documents", workspaceId);
  const staff = useRecords<StaffMember>("staff_members", workspaceId);
  const loadAnn = useServerFn(listAnnouncements);
  const announcements = useQuery({
    queryKey: ["announcements", workspaceId],
    queryFn: () => loadAnn({ data: { id: workspaceId } }),
  });
  const [category, setCategory] = useState<Category>("all");
  const [q, setQ] = useState("");

  const events = useMemo<Event[]>(() => {
    const base = `/w/${workspaceId}`;
    const out: Event[] = [];
    for (const a of actions.data ?? [])
      out.push({
        id: `a-${a.id}`,
        at: a.created_at,
        category: "records",
        label: a.kind[0]?.toUpperCase() + a.kind.slice(1),
        title: `${a.target_name}${a.to_rank ? ` → ${a.to_rank}` : ""}`,
        detail: [a.reason, a.created_by_name && `by ${a.created_by_name}`]
          .filter(Boolean)
          .join(", "),
        to: `${base}/actions`,
        icon: Gavel,
      });
    for (const c of mods.data ?? [])
      out.push({
        id: `m-${c.id}`,
        at: c.created_at,
        category: "moderation",
        label: `Case #${c.number}, ${c.kind}`,
        title: c.target_name,
        detail: [c.reason, c.moderator_name && `by ${c.moderator_name}`].filter(Boolean).join(", "),
        to: `${base}/moderation`,
        icon: ShieldAlert,
      });
    for (const s of sessions.data ?? [])
      out.push({
        id: `s-${s.id}`,
        at: s.starts_at,
        category: "sessions",
        label: `Session, ${s.kind}`,
        title: s.title,
        detail: `${new Date(s.starts_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}${s.host_name ? `, host ${s.host_name}` : ""}, ${s.status}`,
        to: `${base}/sessions`,
        icon: CalendarDays,
      });
    for (const n of notices.data ?? [])
      out.push({
        id: `n-${n.id}`,
        at: n.created_at,
        category: "leave",
        label: `Leave, ${n.status}`,
        title: n.member_name,
        detail: `${n.starts_on} to ${n.ends_on}, ${n.reason}`,
        to: `${base}/notices`,
        icon: Plane,
      });
    for (const d of documents.data ?? [])
      out.push({
        id: `d-${d.id}`,
        at: d.updated_at,
        category: "content",
        label: "Document updated",
        title: d.title,
        detail: d.category,
        to: `${base}/documents`,
        icon: FileText,
      });
    for (const a of announcements.data ?? [])
      out.push({
        id: `an-${a.id}`,
        at: a.created_at,
        category: "content",
        label: "Announcement",
        title: a.title,
        detail: [a.author_name && `by ${a.author_name}`, a.body.slice(0, 90)]
          .filter(Boolean)
          .join(", "),
        to: `${base}/announcements`,
        icon: Megaphone,
      });
    for (const m of staff.data ?? [])
      out.push({
        id: `st-${m.id}`,
        at: m.synced_at,
        category: "staff",
        label: `Staff, ${m.status}`,
        title: m.display_name ?? m.roblox_username,
        detail: `${m.rank_name} (rank ${m.rank_number}), last synced`,
        to: `${base}/staff`,
        icon: UsersRound,
      });
    return out.sort((x, y) => (x.at < y.at ? 1 : -1));
  }, [
    workspaceId,
    actions.data,
    mods.data,
    sessions.data,
    notices.data,
    documents.data,
    announcements.data,
    staff.data,
  ]);

  const needle = q.trim().toLowerCase();
  const shown = events.filter(
    (e) =>
      (category === "all" || e.category === category) &&
      (!needle || `${e.label} ${e.title} ${e.detail}`.toLowerCase().includes(needle)),
  );
  const loading =
    actions.isPending ||
    mods.isPending ||
    sessions.isPending ||
    notices.isPending ||
    documents.isPending;
  const error = actions.error ?? mods.error ?? sessions.error ?? notices.error ?? documents.error;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Audit log"
        title="Activity & audit"
        text="Every change in one timeline: staff records, sessions, leave decisions, moderation cases, announcements and documents."
        actions={
          <GlassButton asChild material="clear" className="btn btn-outline"><Link to="/w/$workspaceId/actions" params={{ workspaceId }} className="btn btn-outline">
            Open staff record
          </Link></GlassButton>
        }
      />
      <div className="toolbar">
        <label className="search">
          <Search size={15} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search the audit log…"
            aria-label="Search the audit log"
          />
        </label>
        <div className="toolbar-select">
          <Select
            size="sm"
            label="Filter by category"
            value={category}
            onChange={(v) => setCategory(v as Category)}
            options={CATEGORY_OPTIONS}
          />
        </div>
      </div>

      {error ? (
        <ErrorNote error={error} />
      ) : loading ? (
        <Spinner />
      ) : !shown.length ? (
        <Empty
          icon={<History size={22} />}
          title={events.length ? "Nothing matches those filters" : "No activity yet"}
          text={
            events.length
              ? "Try another category or clear the search."
              : "When your team syncs staff, logs a staff record, plans a session or posts an update, it shows up here."
          }
          action={
            events.length ? (
              <GlassButton material="clear"
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setCategory("all");
                  setQ("");
                }}
              >
                Clear filters
              </GlassButton>
            ) : (
              <GlassButton asChild material="tinted" className="btn btn-light btn-sm"><Link
                to="/w/$workspaceId/staff"
                params={{ workspaceId }}
                className="btn btn-light btn-sm"
              >
                Go to staff
              </Link></GlassButton>
            )
          }
        />
      ) : (
        <div className="timeline">
          {shown.slice(0, 150).map((e) => (
            <div key={e.id} className="timeline-item">
              <span className="action-dot action-note">
                <e.icon size={14} />
              </span>
              <Link
                to={e.to as "/dashboard"}
                className="card timeline-card audit-card"
                aria-label={`${e.label}: ${e.title}`}
              >
                <div className="timeline-head">
                  <span className="chip">{e.label}</span>
                  <strong>{e.title}</strong>
                  <span className="grow" />
                  <small className="muted">{timeAgo(e.at)}</small>
                </div>
                {e.detail && <p className="muted clamp">{e.detail}</p>}
              </Link>
            </div>
          ))}
          {shown.length > 150 && (
            <p className="muted">Showing the newest 150 entries. Use search to narrow it down.</p>
          )}
        </div>
      )}
      {ws && (
        <p className="field-hint">
          Looking for points or time in game? That lives on the{" "}
          <Link to="/w/$workspaceId/activity" params={{ workspaceId }} className="link">
            Activity page
          </Link>
          .
        </p>
      )}
    </div>
  );
}
