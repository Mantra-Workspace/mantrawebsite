import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { SaveBar } from "./blocks";
import { useUpdateWorkspace } from "@/lib/mantra/hooks";
import type { SessionColor, SessionType, WorkspaceSummary } from "@/lib/mantra/types";
import { GlassButton, GlassCard } from "@/components/liquid-glass";

export const SESSION_COLORS: SessionColor[] = ["blue", "green", "violet", "amber", "red", "grey"];

/** Session types for this workspace (Training, Shift...) and the slots each one has. */
export function SessionTypesEditor({ ws }: { ws: WorkspaceSummary }) {
  const update = useUpdateWorkspace(ws.id);
  const [types, setTypes] = useState<SessionType[]>(ws.session_types);
  const [reminder, setReminder] = useState(ws.session_reminder_minutes);
  useEffect(() => {
    setTypes(ws.session_types);
    setReminder(ws.session_reminder_minutes);
  }, [ws.session_types, ws.session_reminder_minutes]);
  const dirty =
    JSON.stringify(types) !== JSON.stringify(ws.session_types) ||
    reminder !== ws.session_reminder_minutes;
  const patch = (i: number, p: Partial<SessionType>) =>
    setTypes((t) => t.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const move = (i: number, by: number) =>
    setTypes((t) => {
      const next = [...t];
      const [item] = next.splice(i, 1);
      if (item) next.splice(Math.max(0, Math.min(next.length, i + by)), 0, item);
      return next;
    });

  function save() {
    const clean = types
      .map((t) => ({
        ...t,
        name: t.name.trim(),
        slots: t.slots
          .map((s) => ({ name: s.name.trim(), count: Math.max(1, Math.min(20, s.count || 1)) }))
          .filter((s) => s.name),
      }))
      .filter((t) => t.name);
    const names = clean.map((t) => t.name.toLowerCase());
    if (!clean.length) {
      toast.error("Keep at least one session type.");
      return;
    }
    if (new Set(names).size !== names.length) {
      toast.error("Two types have the same name.");
      return;
    }
    update.mutate({ session_types: clean, session_reminder_minutes: reminder } as never);
  }

  return (
    <GlassCard className="card section-card rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>Session types</h2>
          <p>
            The kinds of sessions you run, and the slots people can sign up for on each one, like a
            co-host and a few helpers. The host is always there on top.
          </p>
        </div>
        <GlassButton material="clear"
          type="button"
          className="btn btn-outline btn-sm"
          disabled={types.length >= 20}
          onClick={() =>
            setTypes((t) => [
              ...t,
              { name: "", color: "grey", slots: [{ name: "Helper", count: 1 }] },
            ])
          }
        >
          <Plus size={14} /> Add a type
        </GlassButton>
      </div>
      <div className="stype-list">
        {types.map((t, i) => (
          <div key={i} className={`stype stype-${t.color}`}>
            <div className="stype-top">
              <span className={`stype-dot dot-${t.color}`} aria-hidden="true" />
              <input
                className="stype-name"
                value={t.name}
                placeholder="Type name, like Shift"
                maxLength={40}
                aria-label="Session type name"
                onChange={(e) => patch(i, { name: e.target.value })}
              />
              <div className="stype-colors" role="radiogroup" aria-label="Colour">
                {SESSION_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={t.color === c}
                    aria-label={c}
                    className={`stype-color dot-${c} ${t.color === c ? "is-picked" : ""}`}
                    onClick={() => patch(i, { color: c })}
                  />
                ))}
              </div>
              <div className="row-actions">
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Move up"
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Move down"
                  disabled={i === types.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn bad"
                  aria-label={`Delete ${t.name || "type"}`}
                  disabled={types.length <= 1}
                  onClick={() => setTypes((x) => x.filter((_, j) => j !== i))}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
            <div className="stype-slots">
              <span className="stype-host">Host</span>
              {t.slots.map((s, k) => (
                <span key={k} className="stype-slot">
                  <input
                    value={s.name}
                    maxLength={30}
                    aria-label="Slot name"
                    placeholder="Co-host"
                    onChange={(e) =>
                      patch(i, {
                        slots: t.slots.map((x, j) =>
                          j === k ? { ...x, name: e.target.value } : x,
                        ),
                      })
                    }
                  />
                  <span className="stype-times">×</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={s.count}
                    aria-label={`How many ${s.name || "slots"}`}
                    onChange={(e) =>
                      patch(i, {
                        slots: t.slots.map((x, j) =>
                          j === k ? { ...x, count: Number(e.target.value) || 1 } : x,
                        ),
                      })
                    }
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Remove slot"
                    onClick={() => patch(i, { slots: t.slots.filter((_, j) => j !== k) })}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
              {t.slots.length < 8 && (
                <button
                  type="button"
                  className="chip stype-add"
                  onClick={() =>
                    patch(i, {
                      slots: [
                        ...t.slots,
                        {
                          name: t.slots.some((s) => s.name === "Co-host") ? "Helper" : "Co-host",
                          count: 1,
                        },
                      ],
                    })
                  }
                >
                  <Plus size={12} /> Slot
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="setting">
        <div>
          <strong>Reminder before a session</strong>
          <p>
            The bot pings the host and everyone in a slot this many minutes before it starts. 0
            turns it off. Part of Pro.
          </p>
        </div>
        <input
          type="number"
          min={0}
          max={1440}
          value={reminder}
          aria-label="Reminder minutes"
          onChange={(e) => setReminder(Math.max(0, Math.min(1440, Number(e.target.value) || 0)))}
        />
      </div>
      <SaveBar
        dirty={dirty}
        saving={update.isPending}
        label="Session types changed"
        onSave={save}
        onDiscard={() => {
          setTypes(ws.session_types);
          setReminder(ws.session_reminder_minutes);
        }}
      />
    </GlassCard>
  );
}
