import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { CalendarDays, CalendarPlus, Clock, Megaphone, Plus, Trash2, User } from "lucide-react";
import { toast } from "sonner";
import {
  DateTile,
  Empty,
  ErrorNote,
  Field,
  Modal,
  PageHeader,
  Spinner,
} from "@/components/mantra/ui";
import { Calendar, DatePicker, Select, TimeSelect, dateKey } from "@/components/mantra/controls";
import { can, useDeleteRecord, useRecords, useSaveRecord, useWorkspace } from "@/lib/mantra/hooks";
import type { Session, SessionKind, WorkspaceSummary } from "@/lib/mantra/types";
import { useDisplayName } from "@/components/mantra/user-menu";
import { confirmed } from "@/components/mantra/blocks";

export const Route = createFileRoute("/w/$workspaceId/sessions")({
  head: () => ({ meta: [{ title: "Sessions · Mantra" }, { name: "robots", content: "noindex" }] }),
  component: SessionsPage,
});

const kinds: { value: SessionKind; label: string }[] = [
  { value: "training", label: "Training" },
  { value: "shift", label: "Shift" },
  { value: "interview", label: "Interview" },
  { value: "meeting", label: "Meeting" },
  { value: "event", label: "Event" },
];
const statuses = [
  { value: "scheduled", label: "Scheduled" },
  { value: "live", label: "Live now" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
] as const;
const durations = [15, 30, 45, 60, 90, 120, 180, 240].map((m) => ({
  value: String(m),
  label: m < 60 ? `${m} minutes` : `${m / 60} hour${m === 60 ? "" : "s"}`,
}));

type Tab = "upcoming" | "past" | "calendar";

function SessionsPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const sessions = useRecords<Session>("sessions", workspaceId);
  const save = useSaveRecord("sessions", workspaceId);
  const manager = can(ws?.my_role, "manager");
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("upcoming");
  const [day, setDay] = useState(dateKey(new Date()));

  const all = sessions.data ?? [];
  const now = Date.now();
  const byDay = useMemo(() => {
    const map = new Map<string, Session[]>();
    for (const s of all) {
      const k = dateKey(new Date(s.starts_at));
      map.set(k, [...(map.get(k) ?? []), s]);
    }
    return map;
  }, [all]);
  const list =
    tab === "calendar"
      ? (byDay.get(day) ?? [])
      : all
          .filter((s) => {
            const end = new Date(s.starts_at).getTime() + s.duration_minutes * 60000;
            return tab === "upcoming" ? end >= now : end < now;
          })
          .sort((a, b) =>
            tab === "past"
              ? b.starts_at.localeCompare(a.starts_at)
              : a.starts_at.localeCompare(b.starts_at),
          );

  return (
    <div className="page">
      <PageHeader
        eyebrow="Sessions"
        title="Trainings, shifts & events"
        text="Plan trainings, shifts and events. Post one to Discord and the bot announces it with the time in everyone's own timezone."
        actions={
          manager && (
            <button className="btn btn-light" onClick={() => setOpen(true)}>
              <Plus size={16} /> New session
            </button>
          )
        }
      />
      <div className="segmented" role="tablist">
        {(
          [
            ["upcoming", "Upcoming"],
            ["past", "Past"],
            ["calendar", "Calendar"],
          ] as const
        ).map(([t, label]) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            className={tab === t ? "is-active" : ""}
            onClick={() => setTab(t)}
          >
            {label}
          </button>
        ))}
      </div>

      {sessions.error ? (
        <ErrorNote error={sessions.error} />
      ) : sessions.isPending ? (
        <Spinner />
      ) : tab === "calendar" ? (
        <div className="cal-layout">
          <div className="card">
            <Calendar value={day} onChange={setDay} marks={new Set(byDay.keys())} />
          </div>
          <div className="cal-day-list">
            <h3>
              {new Date(`${day}T00:00`).toLocaleDateString([], {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            </h3>
            {list.length ? (
              list.map((s) => <SessionCard key={s.id} s={s} ws={ws} manager={manager} />)
            ) : (
              <p className="muted">Nothing on this day.</p>
            )}
          </div>
        </div>
      ) : !list.length ? (
        <Empty
          icon={<CalendarDays size={22} />}
          title={tab === "upcoming" ? "Nothing scheduled" : "No past sessions"}
          text={
            tab === "upcoming"
              ? manager
                ? "Schedule your first training, shift or event. It shows up here and can be posted to Discord."
                : "When a manager schedules a training, shift or event, it shows up here."
              : "Finished sessions show up here once their time has passed."
          }
          action={
            tab === "upcoming" && manager ? (
              <button className="btn btn-light btn-sm" onClick={() => setOpen(true)}>
                <Plus size={14} /> Schedule a session
              </button>
            ) : tab === "upcoming" ? (
              <button className="btn btn-outline btn-sm" onClick={() => setTab("calendar")}>
                Open calendar
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="session-grid">
          {list.map((s) => (
            <SessionCard key={s.id} s={s} ws={ws} manager={manager} />
          ))}
        </div>
      )}

      <NewSessionModal
        open={open}
        onClose={() => setOpen(false)}
        save={(values, done) => save.mutate({ values }, { onSuccess: done })}
        busy={save.isPending}
        defaultDay={tab === "calendar" ? day : dateKey(new Date())}
      />
    </div>
  );
}

function icsStamp(d: Date) {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function icsText(v: string) {
  return v
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

/** Downloads a calendar invite (.ics) for this session. Works in Apple, Google and Outlook calendars. */
function downloadIcs(s: Session) {
  const start = new Date(s.starts_at);
  const end = new Date(start.getTime() + s.duration_minutes * 60000);
  const summary = `${s.kind[0]!.toUpperCase()}${s.kind.slice(1)}: ${s.title}`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Mantra//Sessions//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${s.id}@mantra`,
    `DTSTAMP:${icsStamp(new Date())}`,
    `DTSTART:${icsStamp(start)}`,
    `DTEND:${icsStamp(end)}`,
    `SUMMARY:${icsText(summary)}`,
    ...(s.description ? [`DESCRIPTION:${icsText(s.description)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${s.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "session"}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast.success("Calendar file downloaded.");
}

function SessionCard({
  s,
  ws,
  manager,
}: {
  s: Session;
  ws: WorkspaceSummary | undefined;
  manager: boolean;
}) {
  const save = useSaveRecord("sessions", s.workspace_id);
  const remove = useDeleteRecord("sessions", s.workspace_id);
  const queue = useSaveRecord("bot_jobs", s.workspace_id, "The bot is posting it.");
  return (
    <article className={`card session-card ${s.status === "cancelled" ? "is-cancelled" : ""}`}>
      <div className="session-top">
        <DateTile iso={s.starts_at} />
        <div className="list-grow">
          <span className={`chip chip-${s.kind}`}>{s.kind}</span>
          <h3>{s.title}</h3>
        </div>
      </div>
      <div className="session-meta">
        <span>
          <Clock size={13} />{" "}
          {new Date(s.starts_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} ·{" "}
          {s.duration_minutes} min
        </span>
        <span>
          <User size={13} /> {s.host_name ?? "No host"}
        </span>
      </div>
      {s.description && <p className="muted clamp">{s.description}</p>}
      <div className="session-actions">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          title="Download an .ics file for your calendar"
          onClick={() => downloadIcs(s)}
        >
          <CalendarPlus size={14} /> Add to calendar
        </button>
        {manager && (
          <>
            <Select
              size="sm"
              label="Session status"
              value={s.status}
              options={[...statuses]}
              onChange={(v) => save.mutate({ recordId: s.id, values: { status: v } })}
            />
            <button
              className="btn btn-outline btn-sm"
              title={ws?.bot_connected_at ? "Post in Discord" : "Connect the bot first"}
              disabled={!ws?.bot_connected_at || !ws.session_channel_id}
              onClick={() =>
                queue.mutate({ values: { kind: "announce_session", payload: { session_id: s.id } } })
              }
            >
              <Megaphone size={14} /> Post
            </button>
            <button
              className="icon-btn bad"
              aria-label="Delete session"
              onClick={() =>
                void confirmed("Delete this session?", {
                  confirmLabel: "Delete",
                  danger: true,
                }).then((ok) => ok && remove.mutate(s.id))
              }
            >
              <Trash2 size={15} />
            </button>
          </>
        )}
      </div>
    </article>
  );
}

function NewSessionModal({
  open,
  onClose,
  save,
  busy,
  defaultDay,
}: {
  open: boolean;
  onClose: () => void;
  save: (values: Record<string, unknown>, done: () => void) => void;
  busy: boolean;
  defaultDay: string;
}) {
  const { name } = useDisplayName();
  const [kind, setKind] = useState<SessionKind>("training");
  const [date, setDate] = useState(defaultDay);
  const [time, setTime] = useState("18:00");
  const [duration, setDuration] = useState("60");
  return (
    <Modal open={open} onClose={onClose} title="New session">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const starts = new Date(`${date}T${time}`);
          if (Number.isNaN(starts.getTime())) {
            toast.error("Pick a date and time.");
            return;
          }
          save(
            {
              title: f.get("title"),
              kind,
              starts_at: starts.toISOString(),
              duration_minutes: Number(duration),
              host_name: String(f.get("host") || "") || null,
              description: String(f.get("description") || "") || null,
              status: "scheduled",
            },
            () => {
              onClose();
              toast.success("Session scheduled.");
            },
          );
        }}
      >
        <Field label="Title">
          <input
            name="title"
            required
            minLength={2}
            maxLength={80}
            placeholder="Evening training"
          />
        </Field>
        <div className="form-row">
          <Field label="Type" block>
            <Select label="Type" value={kind} onChange={setKind} options={kinds} />
          </Field>
          <Field label="Length" block>
            <Select label="Length" value={duration} onChange={setDuration} options={durations} />
          </Field>
        </div>
        <div className="form-row">
          <Field label="Date" block>
            <DatePicker value={date} onChange={setDate} min={dateKey(new Date())} />
          </Field>
          <Field label="Time (your timezone)" block>
            <TimeSelect value={time} onChange={setTime} />
          </Field>
        </div>
        <Field label="Host">
          <input name="host" maxLength={40} defaultValue={name} />
        </Field>
        <Field label="Description">
          <textarea name="description" rows={3} maxLength={1000} />
        </Field>
        <div className="form-actions">
          <button className="btn btn-light" disabled={busy}>
            Schedule
          </button>
        </div>
      </form>
    </Modal>
  );
}
