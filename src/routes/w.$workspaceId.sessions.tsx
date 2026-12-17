import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { CalendarDays, Clock, Megaphone, Plus, Trash2, User } from "lucide-react";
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
import { can, useDeleteRecord, useRecords, useSaveRecord, useWorkspace } from "@/lib/mantra/hooks";
import type { Session, SessionKind } from "@/lib/mantra/types";
import { useDisplayName } from "@/components/mantra/user-menu";

export const Route = createFileRoute("/w/$workspaceId/sessions")({ component: SessionsPage });

const kinds: SessionKind[] = ["training", "shift", "interview", "meeting", "event"];

function SessionsPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const sessions = useRecords<Session>("sessions", workspaceId);
  const save = useSaveRecord("sessions", workspaceId);
  const remove = useDeleteRecord("sessions", workspaceId);
  const queue = useSaveRecord("bot_jobs", workspaceId, "Announcement sent to the bot.");
  const { name } = useDisplayName();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"upcoming" | "past">("upcoming");
  const manager = can(ws?.my_role, "manager");

  const now = Date.now();
  const list = (sessions.data ?? []).filter((s) => {
    const end = new Date(s.starts_at).getTime() + s.duration_minutes * 60000;
    return tab === "upcoming" ? end >= now : end < now;
  });
  if (tab === "past") list.reverse();

  return (
    <div className="page">
      <PageHeader
        eyebrow="Sessions"
        title="Trainings, shifts & events"
        text="Plan sessions and let the bot announce them in Discord."
        actions={
          manager && (
            <button className="btn btn-light" onClick={() => setOpen(true)}>
              <Plus size={16} /> New session
            </button>
          )
        }
      />
      <div className="segmented" role="tablist">
        {(["upcoming", "past"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            className={tab === t ? "is-active" : ""}
            onClick={() => setTab(t)}
          >
            {t === "upcoming" ? "Upcoming" : "Past"}
          </button>
        ))}
      </div>

      {sessions.error ? (
        <ErrorNote error={sessions.error} />
      ) : sessions.isPending ? (
        <Spinner />
      ) : !list.length ? (
        <Empty
          icon={<CalendarDays size={22} />}
          title={tab === "upcoming" ? "Nothing scheduled" : "No past sessions"}
          text="Trainings, shifts and interviews you schedule show up here."
        />
      ) : (
        <div className="session-grid">
          {list.map((s) => (
            <article
              key={s.id}
              className={`card session-card ${s.status === "cancelled" ? "is-cancelled" : ""}`}
            >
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
                  {new Date(s.starts_at).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}{" "}
                  · {s.duration_minutes} min
                </span>
                <span>
                  <User size={13} /> {s.host_name ?? "No host"}
                </span>
              </div>
              {s.description && <p className="muted clamp">{s.description}</p>}
              {manager && (
                <div className="session-actions">
                  <select
                    value={s.status}
                    aria-label="Session status"
                    onChange={(e) =>
                      save.mutate({ recordId: s.id, values: { status: e.target.value } })
                    }
                  >
                    {["scheduled", "live", "completed", "cancelled"].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                  <button
                    className="btn btn-outline btn-sm"
                    title={ws?.bot_connected_at ? "Announce in Discord" : "Connect the bot first"}
                    disabled={!ws?.bot_connected_at || !ws.session_channel_id}
                    onClick={() =>
                      queue.mutate({
                        values: { kind: "announce_session", payload: { session_id: s.id } },
                      })
                    }
                  >
                    <Megaphone size={14} /> Announce
                  </button>
                  <button
                    className="icon-btn"
                    aria-label="Delete session"
                    onClick={() => confirm("Delete this session?") && remove.mutate(s.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="New session">
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const starts = new Date(`${f.get("date")}T${f.get("time")}`);
            if (Number.isNaN(starts.getTime())) {
              toast.error("Pick a date and time.");
              return;
            }
            save.mutate(
              {
                values: {
                  title: f.get("title"),
                  kind: f.get("kind"),
                  starts_at: starts.toISOString(),
                  duration_minutes: Number(f.get("duration")),
                  host_name: String(f.get("host") || "") || null,
                  description: String(f.get("description") || "") || null,
                  status: "scheduled",
                },
              },
              {
                onSuccess: () => {
                  setOpen(false);
                  toast.success("Session scheduled.");
                },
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
            <Field label="Type">
              <select name="kind" defaultValue="training">
                {kinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </Field>
            <Field label="Duration (min)">
              <input name="duration" type="number" min={5} max={720} defaultValue={60} required />
            </Field>
          </div>
          <div className="form-row">
            <Field label="Date">
              <input
                name="date"
                type="date"
                required
                defaultValue={new Date().toISOString().slice(0, 10)}
              />
            </Field>
            <Field label="Time (your timezone)">
              <input name="time" type="time" required defaultValue="18:00" />
            </Field>
          </div>
          <Field label="Host">
            <input name="host" maxLength={40} defaultValue={name} />
          </Field>
          <Field label="Description">
            <textarea name="description" rows={3} maxLength={1000} />
          </Field>
          <div className="form-actions">
            <button className="btn btn-light" disabled={save.isPending}>
              Schedule
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
