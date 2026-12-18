import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Ban,
  FileWarning,
  Gavel,
  Plus,
  StickyNote,
  Trash2,
  TriangleAlert,
  UserX,
} from "lucide-react";
import { toast } from "sonner";
import {
  Empty,
  ErrorNote,
  Field,
  Modal,
  PageHeader,
  Spinner,
  timeAgo,
} from "@/components/mantra/ui";
import { useDisplayName } from "@/components/mantra/user-menu";
import { can, useDeleteRecord, useRecords, useSaveRecord, useWorkspace } from "@/lib/mantra/hooks";
import type { ActionKind, StaffAction, StaffMember } from "@/lib/mantra/types";
import { confirmed } from "@/components/mantra/blocks";

export const Route = createFileRoute("/w/$workspaceId/actions")({
  head: () => ({ meta: [{ title: "Staff record · Mantra" }, { name: "robots", content: "noindex" }] }),
  component: ActionsPage,
});

const kindMeta: Record<ActionKind, { label: string; icon: typeof Gavel }> = {
  promotion: { label: "Promotion", icon: ArrowUp },
  demotion: { label: "Demotion", icon: ArrowDown },
  warning: { label: "Warning", icon: TriangleAlert },
  strike: { label: "Strike", icon: FileWarning },
  suspension: { label: "Suspension", icon: Ban },
  termination: { label: "Termination", icon: UserX },
  note: { label: "Note", icon: StickyNote },
};

function ActionsPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const actions = useRecords<StaffAction>("staff_actions", workspaceId);
  const staff = useRecords<StaffMember>("staff_members", workspaceId);
  const save = useSaveRecord("staff_actions", workspaceId);
  const remove = useDeleteRecord("staff_actions", workspaceId);
  const { name } = useDisplayName();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ActionKind>("promotion");
  const [filter, setFilter] = useState<"all" | ActionKind>("all");
  const [target, setTarget] = useState("");
  const manager = can(ws?.my_role, "manager");
  const member = staff.data?.find((s) => s.roblox_username.toLowerCase() === target.toLowerCase());
  const list = (actions.data ?? []).filter((a) => filter === "all" || a.kind === filter);
  const ranked = kind === "promotion" || kind === "demotion";

  return (
    <div className="page">
      <PageHeader
        eyebrow="Promotions & warnings"
        title="Staff record"
        text="Log every promotion, demotion, warning and strike, with who did it and why. If the person linked their Roblox account, they see it in their inbox."
        actions={
          manager && (
            <button className="btn btn-light" onClick={() => setOpen(true)}>
              <Plus size={16} /> Log action
            </button>
          )
        }
      />
      <div className="segmented wrap" role="tablist">
        {(["all", ...Object.keys(kindMeta)] as ("all" | ActionKind)[]).map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={filter === k}
            className={filter === k ? "is-active" : ""}
            onClick={() => setFilter(k)}
          >
            {k === "all" ? "All" : kindMeta[k].label}
          </button>
        ))}
      </div>

      {actions.error ? (
        <ErrorNote error={actions.error} />
      ) : actions.isPending ? (
        <Spinner />
      ) : !list.length ? (
        <Empty
          icon={<Gavel size={22} />}
          title={actions.data?.length ? "Nothing in this filter" : "Nothing logged"}
          text={
            actions.data?.length
              ? "Try another type, or show everything."
              : manager
                ? "Log your first promotion, warning or note. The person can see it in their inbox when they link Roblox."
                : "When a manager logs a promotion, warning or note, it shows up here."
          }
          action={
            actions.data?.length ? (
              <button
                className="btn btn-outline btn-sm"
                onClick={() => setFilter("all")}
              >
                Show all
              </button>
            ) : manager ? (
              <button className="btn btn-light btn-sm" onClick={() => setOpen(true)}>
                <Plus size={14} /> Log a staff action
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="timeline">
          {list.map((a) => {
            const M = kindMeta[a.kind];
            return (
              <div key={a.id} className="timeline-item">
                <span className={`action-dot action-${a.kind}`}>
                  <M.icon size={14} />
                </span>
                <div className="card timeline-card">
                  <div className="timeline-head">
                    <strong>{a.target_name}</strong>
                    <span className={`chip chip-${a.kind}`}>{M.label}</span>
                    {a.from_rank || a.to_rank ? (
                      <span className="muted">
                        {a.from_rank ?? "?"} → {a.to_rank ?? "?"}
                      </span>
                    ) : null}
                    <span className="grow" />
                    <small className="muted">
                      {a.created_by_name ? `by ${a.created_by_name} · ` : ""}
                      {timeAgo(a.created_at)}
                    </small>
                    {manager && (
                      <button
                        className="icon-btn"
                        aria-label="Delete"
                        onClick={() =>
                          void confirmed("Delete this record?", {
                            confirmLabel: "Delete",
                            danger: true,
                          }).then((ok) => ok && remove.mutate(a.id))
                        }
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                  <p>{a.reason}</p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Log a staff action">
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            save.mutate(
              {
                values: {
                  target_name: target,
                  target_roblox_id: member ? Number(member.roblox_user_id) : null,
                  kind,
                  reason: f.get("reason"),
                  from_rank: ranked
                    ? String(f.get("from_rank") || member?.rank_name || "") || null
                    : null,
                  to_rank: ranked ? String(f.get("to_rank") || "") || null : null,
                  created_by_name: name,
                },
              },
              {
                onSuccess: () => {
                  setOpen(false);
                  setTarget("");
                  toast.success("Logged.");
                },
              },
            );
          }}
        >
          <Field label="Type">
            <div className="kind-picker">
              {(Object.keys(kindMeta) as ActionKind[]).map((k) => {
                const M = kindMeta[k];
                return (
                  <button
                    type="button"
                    key={k}
                    className={`kind ${kind === k ? "is-active" : ""}`}
                    onClick={() => setKind(k)}
                  >
                    <M.icon size={14} /> {M.label}
                  </button>
                );
              })}
            </div>
          </Field>
          <Field
            label="Staff member"
            hint={
              member ? `${member.rank_name} · rank ${member.rank_number}` : "Type a Roblox username"
            }
          >
            <input
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              list="staff-names"
              required
              minLength={2}
              maxLength={40}
            />
            <datalist id="staff-names">
              {staff.data?.map((s) => (
                <option key={s.id} value={s.roblox_username} />
              ))}
            </datalist>
          </Field>
          {ranked && (
            <div className="form-row">
              <Field label="From rank">
                <input
                  name="from_rank"
                  defaultValue={member?.rank_name ?? ""}
                  maxLength={40}
                  key={member?.id ?? "none"}
                />
              </Field>
              <Field label="To rank">
                <input name="to_rank" maxLength={40} required />
              </Field>
            </div>
          )}
          <Field label="Reason">
            <textarea name="reason" rows={3} required minLength={3} maxLength={1000} />
          </Field>
          {ranked && (
            <p className="field-hint">
              This logs the change in Mantra. Change the rank in your Roblox group too, then sync
              staff.
            </p>
          )}
          <div className="form-actions">
            <button className="btn btn-light" disabled={save.isPending}>
              Log {kindMeta[kind].label.toLowerCase()}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
