import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  CalendarDays,
  CalendarPlus,
  ClipboardCheck,
  Clock,
  Crown,
  Megaphone,
  Plus,
  Settings2,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";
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
import { useMantraAuth } from "@/components/mantra/auth-context";
import { useDeleteRecord, useRecords, useSaveRecord, useWorkspace } from "@/lib/mantra/hooks";
import { listMembers, updateSessionSlot } from "@/lib/mantra/api.functions";
import type {
  Session,
  SessionSlot,
  SessionType,
  WorkspaceMember,
  WorkspaceSummary,
} from "@/lib/mantra/types";
import { useDisplayName } from "@/components/mantra/user-menu";
import { confirmed } from "@/components/mantra/blocks";
import { AttendanceModal } from "@/components/mantra/attendance";

export const Route = createFileRoute("/w/$workspaceId/sessions")({
  head: () => ({ meta: [{ title: "Mantra Sessions" }, { name: "robots", content: "noindex" }] }),
  component: SessionsPage,
});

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

type Tab = "upcoming" | "mine" | "past" | "calendar";

/** The colour of a session's type, falling back to grey for types that were removed. */
function typeOf(ws: WorkspaceSummary | undefined, kind: string): SessionType {
  return (
    ws?.session_types.find((t) => t.name.toLowerCase() === kind.toLowerCase()) ?? {
      name: kind,
      color: "grey",
      slots: [],
    }
  );
}

function useMembers(workspaceId: string) {
  const load = useServerFn(listMembers);
  return useQuery({
    queryKey: ["members", workspaceId],
    queryFn: () => load({ data: { id: workspaceId } }),
    staleTime: 60000,
  });
}

function SessionsPage() {
  const { workspaceId } = Route.useParams();
  const { user } = useMantraAuth();
  const ws = useWorkspace(workspaceId).data;
  const sessions = useRecords<Session>("sessions", workspaceId);
  const save = useSaveRecord("sessions", workspaceId);
  const planner = !!ws?.my_perms.sessions;
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("upcoming");
  const [day, setDay] = useState(dateKey(new Date()));
  const [type, setType] = useState("all");

  const all = useMemo(
    () =>
      (sessions.data ?? []).filter(
        (s) => type === "all" || s.kind.toLowerCase() === type.toLowerCase(),
      ),
    [sessions.data, type],
  );
  const now = Date.now();
  const byDay = useMemo(() => {
    const map = new Map<string, Session[]>();
    for (const s of all) {
      const k = dateKey(new Date(s.starts_at));
      map.set(k, [...(map.get(k) ?? []), s]);
    }
    return map;
  }, [all]);
  const ended = (s: Session) => new Date(s.starts_at).getTime() + s.duration_minutes * 60000 < now;
  const mine = (s: Session) =>
    s.host_user_id === user?.id || (s.slots ?? []).some((x) => x.user_id === user?.id);
  const list =
    tab === "calendar"
      ? (byDay.get(day) ?? [])
      : all
          .filter((s) =>
            tab === "past" ? ended(s) : tab === "mine" ? !ended(s) && mine(s) : !ended(s),
          )
          .sort((a, b) =>
            tab === "past"
              ? b.starts_at.localeCompare(a.starts_at)
              : a.starts_at.localeCompare(b.starts_at),
          );
  const openSlots = all
    .filter((s) => !ended(s) && s.status !== "cancelled")
    .reduce((n, s) => n + (s.slots ?? []).filter((x) => !x.user_id).length, 0);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Sessions"
        title="Shifts, trainings & events"
        text="Plan sessions, fill the co-host and helper slots, and post them to Discord. Times show in everyone's own timezone."
        actions={
          planner && (
            <div className="row-actions">
              {ws?.my_perms.admin && (
                <Link
                  to="/w/$workspaceId/settings"
                  params={{ workspaceId }}
                  search={{ tab: "sessions" }}
                  className="btn btn-outline"
                >
                  <Settings2 size={15} /> Session types
                </Link>
              )}
              <button className="btn btn-light" onClick={() => setOpen(true)}>
                <Plus size={16} /> New session
              </button>
            </div>
          )
        }
      />
      {ws?.my_perms.attend && openSlots > 0 && tab !== "past" && (
        <div className="note note-info">
          <strong>
            {openSlots} open slot{openSlots === 1 ? "" : "s"}
          </strong>
          <span>Press Sign up on a slot to take it. You can have one slot per session.</span>
        </div>
      )}
      <div className="sessions-bar">
        <div className="segmented" role="tablist">
          {(
            [
              ["upcoming", "Upcoming"],
              ["mine", "My sessions"],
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
        <div className="setting-select">
          <Select
            size="sm"
            label="Type"
            value={type}
            onChange={setType}
            options={[
              { value: "all", label: "All types" },
              ...(ws?.session_types ?? []).map((t) => ({
                value: t.name,
                label: t.name,
                icon: <span className={`stype-dot dot-${t.color}`} />,
              })),
            ]}
          />
        </div>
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
              list.map((s) => <SessionCard key={s.id} s={s} ws={ws} />)
            ) : (
              <p className="muted">Nothing on this day.</p>
            )}
          </div>
        </div>
      ) : !list.length ? (
        <Empty
          icon={<CalendarDays size={22} />}
          title={
            tab === "mine"
              ? "You're not on any sessions"
              : tab === "upcoming"
                ? "Nothing scheduled"
                : "No past sessions"
          }
          text={
            tab === "mine"
              ? "Sessions you host or have a slot on show up here."
              : tab === "upcoming"
                ? planner
                  ? "Schedule your first training, shift or event. It shows up here and can be posted to Discord."
                  : "When a manager schedules a training, shift or event, it shows up here."
                : "Finished sessions show up here once their time has passed."
          }
          action={
            tab === "upcoming" && planner ? (
              <button className="btn btn-light btn-sm" onClick={() => setOpen(true)}>
                <Plus size={14} /> Schedule a session
              </button>
            ) : tab === "upcoming" || tab === "mine" ? (
              <button className="btn btn-outline btn-sm" onClick={() => setTab("calendar")}>
                Open calendar
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="session-grid">
          {list.map((s) => (
            <SessionCard key={s.id} s={s} ws={ws} />
          ))}
        </div>
      )}

      {ws && (
        <NewSessionModal
          ws={ws}
          open={open}
          onClose={() => setOpen(false)}
          save={(rows, done) => {
            void (async () => {
              let saved = 0;
              try {
                for (const values of rows) {
                  await save.mutateAsync({ values });
                  saved++;
                }
                done();
              } catch {
                // The hook already showed what went wrong. Say how far it got.
                if (saved) {
                  toast.info(`${saved} of ${rows.length} were scheduled before it stopped.`);
                  setOpen(false);
                }
              }
            })();
          }}
          busy={save.isPending}
          defaultDay={tab === "calendar" ? day : dateKey(new Date())}
        />
      )}
    </div>
  );
}

function icsStamp(d: Date) {
  return d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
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
  a.download = `${
    s.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "session"
  }.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast.success("Calendar file downloaded.");
}

function SessionCard({ s, ws }: { s: Session; ws: WorkspaceSummary | undefined }) {
  const { user } = useMantraAuth();
  const save = useSaveRecord("sessions", s.workspace_id);
  const remove = useDeleteRecord("sessions", s.workspace_id);
  const queue = useSaveRecord("bot_jobs", s.workspace_id, "The bot is posting it.");
  const slotFn = useServerFn(updateSessionSlot);
  const members = useMembers(s.workspace_id);
  const client = useQueryClient();
  const planner = !!ws?.my_perms.sessions;
  const canAttend = !!ws?.my_perms.attend;
  // From half an hour before it starts, for the host and everyone who plans sessions.
  const canTake =
    (planner || s.host_user_id === user?.id) &&
    s.status !== "cancelled" &&
    Date.parse(s.starts_at) - 1800000 < Date.now();
  const [taking, setTaking] = useState(false);
  const slot = useMutation({
    mutationFn: (v: {
      index: number;
      action: "claim" | "leave" | "assign";
      userId?: string | null;
    }) =>
      slotFn({
        data: {
          workspaceId: s.workspace_id,
          sessionId: s.id,
          index: v.index,
          action: v.action,
          ...(v.userId !== undefined ? { userId: v.userId } : {}),
        },
      }),
    onSuccess: () =>
      void client.invalidateQueries({ queryKey: ["records", "sessions", s.workspace_id] }),
    onError: (e) => toast.error(e.message),
  });
  const t = typeOf(ws, s.kind);
  const slots: SessionSlot[] = s.slots ?? [];
  const over = s.status === "cancelled" || s.status === "completed";
  const iHaveOne = slots.some((x) => x.user_id === user?.id);
  const filled = slots.filter((x) => x.user_id).length;
  const memberOptions = (members.data ?? []).map((m: WorkspaceMember) => ({
    value: m.user_id,
    label: m.roblox_username ?? m.display_name ?? "Member",
  }));

  return (
    <article
      className={`card session-card stype-${t.color} ${s.status === "cancelled" ? "is-cancelled" : ""}`}
    >
      <div className="session-top">
        <DateTile iso={s.starts_at} />
        <div className="list-grow">
          <span className={`chip chip-type dot-bg-${t.color}`}>{t.name}</span>
          {s.status === "live" && <span className="chip chip-active">Live now</span>}
          <h3>{s.title}</h3>
        </div>
      </div>
      <div className="session-meta">
        <span>
          <Clock size={13} />{" "}
          {new Date(s.starts_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })},{" "}
          {s.duration_minutes} min
        </span>
        <span>
          <Crown size={13} /> {s.host_name ?? "No host yet"}
        </span>
        {slots.length > 0 && (
          <span>
            <Users size={13} /> {filled}/{slots.length} slots filled
          </span>
        )}
      </div>
      {s.description && <p className="muted clamp">{s.description}</p>}

      {slots.length > 0 && (
        <ul className="slot-list">
          {slots.map((x, i) => {
            const me = x.user_id === user?.id;
            return (
              <li key={i} className={`slot ${x.user_id ? "is-filled" : ""} ${me ? "is-me" : ""}`}>
                <span className="slot-name">{x.name}</span>
                {planner && !over ? (
                  <div className="slot-assign">
                    <Select
                      size="sm"
                      label={`${x.name} slot`}
                      value={x.user_id ?? "__open"}
                      placeholder="Open"
                      onChange={(v) =>
                        slot.mutate({
                          index: i,
                          action: "assign",
                          userId: v === "__open" ? null : v,
                        })
                      }
                      options={[{ value: "__open", label: "Open" }, ...memberOptions]}
                    />
                  </div>
                ) : (
                  <span className="slot-who">{x.member_name ?? "Open"}</span>
                )}
                {!over && canAttend && !planner && (
                  <>
                    {me ? (
                      <button
                        className="btn btn-ghost btn-sm"
                        disabled={slot.isPending}
                        onClick={() => slot.mutate({ index: i, action: "leave" })}
                      >
                        <UserMinus size={13} /> Leave
                      </button>
                    ) : !x.user_id && !iHaveOne ? (
                      <button
                        className="btn btn-outline btn-sm"
                        disabled={slot.isPending}
                        onClick={() => slot.mutate({ index: i, action: "claim" })}
                      >
                        <UserPlus size={13} /> Sign up
                      </button>
                    ) : null}
                  </>
                )}
                {!over && planner && !x.user_id && !iHaveOne && (
                  <button
                    className="btn btn-ghost btn-sm"
                    title="Take this slot yourself"
                    disabled={slot.isPending}
                    onClick={() => slot.mutate({ index: i, action: "claim" })}
                  >
                    Me
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="session-actions">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          title="Download an .ics file for your calendar"
          onClick={() => downloadIcs(s)}
        >
          <CalendarPlus size={14} /> Add to calendar
        </button>
        {canTake && (
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setTaking(true)}>
            <ClipboardCheck size={14} /> Attendance
          </button>
        )}
        {planner && (
          <>
            <Select
              size="sm"
              label="Session status"
              value={s.status}
              searchable={false}
              options={[...statuses]}
              onChange={(v) => save.mutate({ recordId: s.id, values: { status: v } })}
            />
            <button
              className="btn btn-outline btn-sm"
              title={
                !ws?.bot_connected_at
                  ? "Connect the bot first"
                  : !ws.session_channel_id
                    ? "Pick a session channel on the Bot page first"
                    : "Post in Discord"
              }
              disabled={!ws?.bot_connected_at || !ws.session_channel_id}
              onClick={() =>
                queue.mutate({
                  values: { kind: "announce_session", payload: { session_id: s.id } },
                })
              }
            >
              <Megaphone size={14} /> {s.announced ? "Post again" : "Post"}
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
      {taking && <AttendanceModal session={s} onClose={() => setTaking(false)} />}
    </article>
  );
}

function NewSessionModal({
  ws,
  open,
  onClose,
  save,
  busy,
  defaultDay,
}: {
  ws: WorkspaceSummary;
  open: boolean;
  onClose: () => void;
  save: (sessions: Record<string, unknown>[], done: () => void) => void;
  busy: boolean;
  defaultDay: string;
}) {
  const { user } = useMantraAuth();
  const { name } = useDisplayName();
  const members = useMembers(ws.id);
  const types = ws.session_types;
  const [kind, setKind] = useState(types[0]?.name ?? "Training");
  const [date, setDate] = useState(defaultDay);
  const [time, setTime] = useState("18:00");
  const [duration, setDuration] = useState("60");
  const [weeks, setWeeks] = useState("1");
  const [host, setHost] = useState<string>(user?.id ?? "__none");
  const t = types.find((x) => x.name === kind) ?? types[0];
  const memberOptions = (members.data ?? []).map((m) => ({
    value: m.user_id,
    label: m.roblox_username ?? m.display_name ?? "Member",
  }));
  const slotCount = (t?.slots ?? []).reduce((n, s) => n + s.count, 0);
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
          const hostMember = members.data?.find((m) => m.user_id === host);
          const hostName =
            host === "__none"
              ? null
              : (hostMember?.roblox_username ??
                hostMember?.display_name ??
                (host === user?.id ? name : null));
          const count = Number(weeks);
          save(
            Array.from({ length: count }, (_, week) => {
              // Move the calendar day, not 7 x 24 hours, so clock changes don't shift the time.
              const at = new Date(starts);
              at.setDate(at.getDate() + week * 7);
              return {
                title: f.get("title"),
                kind,
                starts_at: at.toISOString(),
                duration_minutes: Number(duration),
                host_name: hostName,
                host_user_id: host === "__none" ? null : host,
                description: String(f.get("description") || "") || null,
                status: "scheduled",
                slots: (t?.slots ?? []).flatMap((s) =>
                  Array.from({ length: s.count }, () => ({
                    name: s.name,
                    user_id: null,
                    member_name: null,
                  })),
                ),
              };
            }),
            () => {
              onClose();
              toast.success(
                count > 1
                  ? `Scheduled ${count} sessions, one each week.`
                  : slotCount
                    ? `Scheduled. ${slotCount} slot${slotCount === 1 ? " is" : "s are"} open for sign-ups.`
                    : "Session scheduled.",
              );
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
            placeholder={`Evening ${kind.toLowerCase()}`}
          />
        </Field>
        <div className="form-row">
          <Field label="Type" block>
            <Select
              label="Type"
              value={kind}
              onChange={setKind}
              options={types.map((x) => ({
                value: x.name,
                label: x.name,
                hint: x.slots.length
                  ? x.slots.map((s) => `${s.count} ${s.name.toLowerCase()}`).join(", ")
                  : "No slots",
                icon: <span className={`stype-dot dot-${x.color}`} />,
              }))}
            />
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
        <div className="form-row">
          <Field label="Repeat" block>
            <Select
              label="Repeat"
              value={weeks}
              onChange={setWeeks}
              searchable={false}
              options={[
                { value: "1", label: "Just once" },
                { value: "2", label: "Weekly, 2 weeks" },
                { value: "4", label: "Weekly, 4 weeks" },
                { value: "8", label: "Weekly, 8 weeks" },
              ]}
            />
          </Field>
          <Field label="Host" block>
            <Select
              label="Host"
              value={host}
              onChange={setHost}
              options={[{ value: "__none", label: "No host yet" }, ...memberOptions]}
            />
          </Field>
        </div>
        {t && t.slots.length > 0 && (
          <p className="field-hint">
            Comes with {t.slots.map((s) => `${s.count} ${s.name.toLowerCase()}`).join(" and ")} slot
            {slotCount === 1 ? "" : "s"}. Fill them after, or let staff sign up.
          </p>
        )}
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
