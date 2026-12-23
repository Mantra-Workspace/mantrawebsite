import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { Avatar, ErrorNote, Modal, Spinner } from "./ui";
import type { AttendanceStatus } from "@/lib/mantra/people";
import { saveAttendance, sessionAttendance } from "@/lib/mantra/training.functions";
import type { Session } from "@/lib/mantra/types";

const CHOICES: { value: AttendanceStatus; label: string }[] = [
  { value: "present", label: "Here" },
  { value: "late", label: "Late" },
  { value: "absent", label: "Didn't come" },
  { value: "excused", label: "Excused" },
];

/** The host marks who really showed up. People who signed up are at the top. */
export function AttendanceModal({ session, onClose }: { session: Session; onClose: () => void }) {
  const load = useServerFn(sessionAttendance);
  const save = useServerFn(saveAttendance);
  const client = useQueryClient();
  const key = ["attendance", session.id];
  const q = useQuery({
    queryKey: key,
    queryFn: () => load({ data: { id: session.workspace_id, sessionId: session.id } }),
  });
  const [marks, setMarks] = useState<Record<string, AttendanceStatus | null>>({});
  const [find, setFind] = useState("");
  const run = useMutation({
    mutationFn: () =>
      save({
        data: {
          id: session.workspace_id,
          sessionId: session.id,
          marks: Object.entries(marks).map(([person, status]) => ({ person, status })),
        },
      }),
    onSuccess: () => {
      toast.success("Attendance saved.");
      void client.invalidateQueries({ queryKey: key });
      void client.invalidateQueries({ queryKey: ["attendance-report", session.workspace_id] });
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });
  const people = q.data ?? [];
  const statusOf = (p: (typeof people)[number]) => (p.key in marks ? marks[p.key]! : p.status);
  const signed = people.filter((p) => p.slot);
  const shown = people.filter((p) => p.name.toLowerCase().includes(find.trim().toLowerCase()));
  const came = people.filter((p) => ["present", "late"].includes(statusOf(p) ?? "")).length;
  return (
    <Modal
      open
      onClose={onClose}
      wide
      title="Who showed up?"
      description={`${session.title}. ${came} ${came === 1 ? "person" : "people"} here so far.`}
    >
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : q.isPending ? (
        <Spinner />
      ) : (
        <>
          <div className="att-tools">
            <label className="copy-search">
              <Search size={15} />
              <input
                value={find}
                placeholder="Find a name"
                aria-label="Find a name"
                onChange={(e) => setFind(e.target.value)}
              />
            </label>
            {signed.some((p) => !statusOf(p)) && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() =>
                  setMarks((m) => ({
                    ...m,
                    ...Object.fromEntries(
                      signed.filter((p) => !statusOf(p)).map((p) => [p.key, "present" as const]),
                    ),
                  }))
                }
              >
                Everyone who signed up was here
              </button>
            )}
          </div>
          <ul className="att-list">
            {shown.map((p) => {
              const status = statusOf(p);
              return (
                <li key={p.key}>
                  <Avatar name={p.name} src={p.avatar} size={32} />
                  <span className="att-who">
                    <strong>{p.name}</strong>
                    <small>
                      {p.slot
                        ? p.slot === "Host"
                          ? "Host"
                          : `Signed up as ${p.slot}`
                        : (p.rank ?? "Not signed up")}
                      {p.source === "self" && !(p.key in marks) && ", checked in from the game"}
                      {p.source === "game" && !(p.key in marks) && ", marked in the game"}
                    </small>
                  </span>
                  <span className="segmented att-pick" role="group" aria-label={p.name}>
                    {CHOICES.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        aria-pressed={status === c.value}
                        className={status === c.value ? "is-active" : ""}
                        onClick={() =>
                          setMarks((m) => ({
                            ...m,
                            [p.key]: status === c.value ? null : c.value,
                          }))
                        }
                      >
                        {c.label}
                      </button>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-light"
              disabled={!Object.keys(marks).length || run.isPending}
              onClick={() => run.mutate()}
            >
              Save attendance
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
