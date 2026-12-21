import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  CalendarDays,
  FileText,
  Gavel,
  Megaphone,
  Search,
  ShieldAlert,
  UsersRound,
} from "lucide-react";
import { Modal } from "./ui";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { GlassLayer } from "@/components/liquid-glass";
import { useRecords } from "@/lib/mantra/hooks";
import { listAnnouncements } from "@/lib/mantra/workspace.functions";
import type {
  MantraDocument,
  ModCase,
  Session,
  StaffAction,
  StaffMember,
} from "@/lib/mantra/types";

type Hit = {
  key: string;
  group: string;
  title: string;
  sub: string;
  icon: typeof Search;
  to: string;
  search?: Record<string, string>;
};

/** One search box for everything in the workspace. Opened from the sidebar. */
export function WorkspaceSearchButton({ workspaceId }: { workspaceId: string }) {
  const [open, setOpen] = useState(false);
  // The button shows a "/" key hint, so make that shortcut (and Ctrl/Cmd+K) work.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey) return;
      const t = e.target as HTMLElement | null;
      const typing =
        !!t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT" ||
          t.isContentEditable);
      const slash = e.key === "/" && !e.metaKey && !e.ctrlKey && !typing;
      const cmdK = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k";
      if (slash || cmdK) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <button
        type="button"
        data-glass-host=""
        className="side-search glass-trigger"
        onClick={() => setOpen(true)}
      >
        <GlassLayer material="clear" tint={0.7} blur={6} swell={false} pull={false} />
        <Search size={15} />
        <span>Search workspace</span>
        <kbd>/</kbd>
      </button>
      <WorkspaceSearchModal workspaceId={workspaceId} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function WorkspaceSearchModal({
  workspaceId,
  open,
  onClose,
}: {
  workspaceId: string;
  open: boolean;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const staff = useRecords<StaffMember>("staff_members", workspaceId);
  const sessions = useRecords<Session>("sessions", workspaceId);
  const documents = useRecords<MantraDocument>("documents", workspaceId);
  const actions = useRecords<StaffAction>("staff_actions", workspaceId);
  const cases = useRecords<ModCase>("mod_cases", workspaceId);
  const loadAnnouncements = useServerFn(listAnnouncements);
  const announcements = useQuery({
    queryKey: ["announcements", workspaceId],
    queryFn: () => loadAnnouncements({ data: { id: workspaceId } }),
    enabled: open,
  });

  const hits = useMemo<Hit[]>(() => {
    const base = `/w/${workspaceId}`;
    const out: Hit[] = [];
    for (const s of staff.data ?? [])
      out.push({
        key: `staff-${s.id}`,
        group: "Staff",
        title: s.display_name ?? s.roblox_username,
        sub: `@${s.roblox_username}, ${s.rank_name}, ${s.status}`,
        icon: UsersRound,
        to: `${base}/staff`,
      });
    for (const s of sessions.data ?? [])
      out.push({
        key: `session-${s.id}`,
        group: "Sessions",
        title: s.title,
        sub: `${s.kind}, ${new Date(s.starts_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`,
        icon: CalendarDays,
        to: `${base}/sessions`,
      });
    for (const d of documents.data ?? [])
      out.push({
        key: `doc-${d.id}`,
        group: "Documents",
        title: d.title,
        sub: d.category,
        icon: FileText,
        to: `${base}/documents`,
      });
    for (const a of announcements.data ?? [])
      out.push({
        key: `ann-${a.id}`,
        group: "Announcements",
        title: a.title,
        sub: a.body.slice(0, 80),
        icon: Megaphone,
        to: `${base}/announcements`,
      });
    for (const a of actions.data ?? [])
      out.push({
        key: `action-${a.id}`,
        group: "Staff record",
        title: `${a.target_name}, ${a.kind}`,
        sub: a.reason,
        icon: Gavel,
        to: `${base}/actions`,
      });
    for (const c of cases.data ?? [])
      out.push({
        key: `case-${c.id}`,
        group: "Moderation",
        title: `${c.target_name}, ${c.kind}`,
        sub: `#${c.number}, ${c.reason}`,
        icon: ShieldAlert,
        to: `${base}/moderation`,
      });
    return out;
  }, [
    workspaceId,
    staff.data,
    sessions.data,
    documents.data,
    announcements.data,
    actions.data,
    cases.data,
  ]);

  const needle = q.trim().toLowerCase();
  const shown = needle
    ? hits
        .filter((h) => `${h.title} ${h.sub} ${h.group}`.toLowerCase().includes(needle))
        .slice(0, 24)
    : [];
  const loading =
    staff.isPending || sessions.isPending || documents.isPending || announcements.isPending;

  return (
    <Modal open={open} onClose={onClose} title="Search workspace" wide>
      <div className="ws-search">
        <GlassInput
          size="lg"
          className="ws-search-input w-full"
          start={<Search size={16} />}
          value={q}
          onValueChange={(next) => setQ(String(next))}
          placeholder="Search staff, sessions, documents, announcements…"
          aria-label="Search workspace"
          autoFocus
        />
        {!needle ? (
          <p className="muted ws-search-hint">
            Type a name, rank, session, document or record to jump straight to it.
          </p>
        ) : loading ? (
          <p className="muted ws-search-hint">Searching…</p>
        ) : shown.length ? (
          <div className="ws-search-results">
            {shown.map((h) => (
              <Link
                key={h.key}
                to={h.to as "/dashboard"}
                className="ws-search-hit"
                onClick={() => {
                  setQ("");
                  onClose();
                }}
              >
                <span className="ws-search-icon">
                  <h.icon size={15} />
                </span>
                <span className="list-grow">
                  <strong>{h.title}</strong>
                  <small>
                    {h.group}, {h.sub}
                  </small>
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="muted ws-search-hint">No matches for “{q.trim()}”.</p>
        )}
      </div>
    </Modal>
  );
}
