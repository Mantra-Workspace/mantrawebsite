import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Pencil, Play, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Checkbox, confirmed } from "./blocks";
import { DatePicker, dateKey, TimeSelect } from "./controls";
import { ErrorNote, Field, Modal, Spinner } from "./ui";
import {
  comingUp,
  deleteComing,
  saveComing,
  type ComingItem,
  type ComingKind,
} from "@/lib/mantra/coming.functions";

export const joinLink = (placeId: number, server?: string) =>
  `https://www.roblox.com/games/start?placeId=${placeId}${server ? `&gameInstanceId=${encodeURIComponent(server)}` : ""}`;

const KIND: Record<ComingKind, string> = {
  session: "Session",
  task: "Task",
  poll: "Poll",
  leave: "Leave",
  news: "News",
};

export function useComing(workspaceId: string) {
  const load = useServerFn(comingUp);
  return useQuery({
    queryKey: ["coming-up", workspaceId],
    queryFn: () => load({ data: { id: workspaceId } }),
    refetchInterval: 60000,
  });
}

function dayName(iso: string | null) {
  if (!iso) return "Soon";
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(d) - start(new Date())) / 86400000);
  if (days < 0) return "Late";
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days < 7) return d.toLocaleDateString([], { weekday: "long" });
  return d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
}

/** Everything ahead, day by day. */
export function ComingList({
  workspaceId,
  items,
  onEdit,
}: {
  workspaceId: string;
  items: ComingItem[];
  onEdit?: (item: ComingItem) => void;
}) {
  const days: { day: string; items: ComingItem[] }[] = [];
  for (const i of items) {
    const day = dayName(i.at);
    const last = days.at(-1);
    if (last?.day === day) last.items.push(i);
    else days.push({ day, items: [i] });
  }
  return (
    <div className="ahead">
      {days.map((d) => (
        <section key={d.day} className="ahead-day">
          <h3>{d.day}</h3>
          <ul>
            {d.items.map((i) => {
              const inner = (
                <>
                  <span className="ahead-time">
                    {i.at && !i.allDay
                      ? new Date(i.at).toLocaleTimeString([], {
                          hour: "numeric",
                          minute: "2-digit",
                        })
                      : KIND[i.kind]}
                  </span>
                  <span className="ahead-what">
                    <strong>
                      {i.title}
                      {i.mine && i.kind === "session" && <em>You're in</em>}
                    </strong>
                    {i.text && <small>{i.text}</small>}
                  </span>
                </>
              );
              return (
                <li key={i.kind + i.id}>
                  {i.to ? (
                    <Link
                      to={`/w/$workspaceId/${i.to}` as "/w/$workspaceId"}
                      params={{ workspaceId }}
                      className="ahead-row"
                    >
                      {inner}
                    </Link>
                  ) : (
                    <div className="ahead-row">{inner}</div>
                  )}
                  {i.joinPlace && (
                    <a
                      className="btn btn-light btn-sm"
                      href={joinLink(i.joinPlace)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Play size={13} /> Join
                    </a>
                  )}
                  {onEdit && i.kind === "news" && (
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Change ${i.title}`}
                      onClick={() => onEdit(i)}
                    >
                      <Pencil size={14} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Add or change something for everyone to look forward to. */
export function ComingForm({
  workspaceId,
  item,
  onClose,
}: {
  workspaceId: string;
  item: ComingItem | null;
  onClose: () => void;
}) {
  const saveFn = useServerFn(saveComing);
  const removeFn = useServerFn(deleteComing);
  const client = useQueryClient();
  const old = item?.at ? new Date(item.at) : null;
  const [title, setTitle] = useState(item?.title ?? "");
  const [body, setBody] = useState(item?.text ?? "");
  const [dated, setDated] = useState(item ? !!item.at : true);
  const [day, setDay] = useState(dateKey(old ?? new Date(Date.now() + 86400000)));
  const [timed, setTimed] = useState(item ? !item.allDay : false);
  const [time, setTime] = useState(
    old && !item?.allDay
      ? `${String(old.getHours()).padStart(2, "0")}:${String(old.getMinutes()).padStart(2, "0")}`
      : "18:00",
  );
  const done = {
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["coming-up", workspaceId] });
      onClose();
    },
    onError: (e: Error) => void toast.error(e.message),
  };
  const save = useMutation({
    mutationFn: () =>
      saveFn({
        data: {
          id: workspaceId,
          ...(item ? { itemId: item.id } : {}),
          title,
          body,
          at: dated ? new Date(`${day}T${timed ? time : "12:00"}:00`).toISOString() : null,
          allDay: !timed,
        },
      }),
    ...done,
  });
  const remove = useMutation({
    mutationFn: () => removeFn({ data: { id: workspaceId, itemId: item!.id } }),
    ...done,
  });
  return (
    <Modal open onClose={onClose} title={item ? "Change it" : "What's coming up?"}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Title">
          <input
            autoFocus
            required
            maxLength={80}
            value={title}
            placeholder="New training center opens"
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label="A bit more (optional)">
          <textarea
            rows={2}
            maxLength={300}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </Field>
        <Checkbox label="It has a date" checked={dated} onChange={setDated} />
        {dated && (
          <>
            <Field label="Day" block>
              <DatePicker value={day} onChange={setDay} min={dateKey(new Date())} />
            </Field>
            <Checkbox label="And a time" checked={timed} onChange={setTimed} />
            {timed && (
              <Field label="Time" block>
                <TimeSelect value={time} onChange={setTime} />
              </Field>
            )}
          </>
        )}
        <div className="form-actions">
          {item && (
            <button
              type="button"
              className="btn btn-ghost bad"
              onClick={() =>
                void confirmed("Delete this?", { confirmLabel: "Delete", danger: true }).then(
                  (ok) => ok && remove.mutate(),
                )
              }
            >
              <Trash2 size={14} /> Delete
            </button>
          )}
          <button className="btn btn-light" disabled={!title.trim() || save.isPending}>
            {item ? "Save" : "Add it"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** The short version, for the overview. */
export function ComingCard({ workspaceId }: { workspaceId: string }) {
  const q = useComing(workspaceId);
  const [adding, setAdding] = useState(false);
  return (
    <section className="now-card">
      <header>
        <h2>Coming up</h2>
        {q.data?.canAdd && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}>
            Add
          </button>
        )}
        <Link to="/w/$workspaceId/coming-up" params={{ workspaceId }} className="link">
          See all
        </Link>
      </header>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : q.isPending ? (
        <Spinner />
      ) : q.data.items.length ? (
        <ComingList workspaceId={workspaceId} items={q.data.items.slice(0, 6)} />
      ) : (
        <p className="now-none">Nothing planned yet.</p>
      )}
      {adding && (
        <ComingForm workspaceId={workspaceId} item={null} onClose={() => setAdding(false)} />
      )}
    </section>
  );
}
