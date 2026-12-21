import { createFileRoute } from "@tanstack/react-router";
import { DatePicker } from "@/components/mantra/controls";
import { useState } from "react";
import { Check, Plane, Plus, Trash2, X } from "lucide-react";
import { toast } from "@/lib/toast";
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
import type { Notice } from "@/lib/mantra/types";
import { confirmed } from "@/components/mantra/blocks";
import { GlassButton, GlassCard, GlassTabs } from "@/components/liquid-glass";

export const Route = createFileRoute("/w/$workspaceId/notices")({
  head: () => ({ meta: [{ title: "Mantra Leave" }, { name: "robots", content: "noindex" }] }),
  component: NoticesPage,
});

const fmt = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString([], { month: "short", day: "numeric" });

function NoticesPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const notices = useRecords<Notice>("notices", workspaceId);
  const save = useSaveRecord("notices", workspaceId);
  const remove = useDeleteRecord("notices", workspaceId);
  const { name } = useDisplayName();
  const [open, setOpen] = useState(false);
  const todayKey = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(todayKey);
  const [until, setUntil] = useState(todayKey);
  const [filter, setFilter] = useState<"all" | Notice["status"]>("all");
  const manager = !!ws?.my_perms.leave_review;
  const today = new Date().toISOString().slice(0, 10);
  const away = (notices.data ?? []).filter(
    (n) => n.status === "approved" && n.starts_on <= today && n.ends_on >= today,
  );
  const list = (notices.data ?? []).filter((n) => filter === "all" || n.status === filter);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Leave requests"
        title="Time off"
        text="Staff ask for time off here or with /loa in Discord. A manager approves or denies it, and the person finds the answer in their inbox."
        actions={
          <GlassButton material="tinted" type="submit" className="btn btn-light" onClick={() => setOpen(true)}>
            <Plus size={16} /> Request notice
          </GlassButton>
        }
      />

      {away.length > 0 && (
        <div className="note note-info">
          <strong>Away today</strong>
          <span>{away.map((n) => n.member_name).join(", ")}</span>
        </div>
      )}

      <GlassTabs
        aria-label="Leave requests"
        className="glass-tabs"
        value={filter}
        onValueChange={(next) => setFilter(next)}
        options={(["all", "pending", "approved", "denied"] as const).map((t) => ({
          value: t,
          label:
            (t[0]?.toUpperCase() ?? "") +
            t.slice(1) +
            (t === "pending" && notices.data
              ? ` (${notices.data.filter((n) => n.status === "pending").length})`
              : ""),
        }))}
      />

      {notices.error ? (
        <ErrorNote error={notices.error} />
      ) : notices.isPending ? (
        <Spinner />
      ) : !list.length ? (
        <Empty
          icon={<Plane size={22} />}
          title={notices.data?.length ? "No notices in this filter" : "No notices yet"}
          text={
            notices.data?.length
              ? "Try another status, or show all."
              : "Request time off here, or with /loa in Discord. A manager approves or denies it."
          }
          action={
            notices.data?.length ? (
              <GlassButton material="clear" type="submit" className="btn btn-outline btn-sm" onClick={() => setFilter("all")}>
                Show all
              </GlassButton>
            ) : (
              <GlassButton material="tinted" type="submit" className="btn btn-light btn-sm" onClick={() => setOpen(true)}>
                <Plus size={14} /> Request notice
              </GlassButton>
            )
          }
        />
      ) : (
        <GlassCard className="card list rounded-[20px]">
          {list.map((n) => (
            <div key={n.id} className="list-row notice-row">
              <div className="list-grow">
                <strong>{n.member_name}</strong>{" "}
                <span className="muted">
                  , {fmt(n.starts_on)} to {fmt(n.ends_on)}
                </span>
                <small>{n.reason}</small>
              </div>
              <small className="muted hide-sm">{timeAgo(n.created_at)}</small>
              <span className={`chip chip-${n.status}`}>{n.status}</span>
              {manager && n.status === "pending" && (
                <>
                  <button
                    className="icon-btn ok"
                    aria-label="Approve"
                    onClick={() => save.mutate({ recordId: n.id, values: { status: "approved" } })}
                  >
                    <Check size={16} />
                  </button>
                  <button
                    className="icon-btn bad"
                    aria-label="Deny"
                    onClick={() =>
                      void confirmed(`Deny ${n.member_name}'s leave request?`, {
                        body: "They will see the denial in their inbox.",
                        confirmLabel: "Deny",
                        danger: true,
                      }).then(
                        (ok) => ok && save.mutate({ recordId: n.id, values: { status: "denied" } }),
                      )
                    }
                  >
                    <X size={16} />
                  </button>
                </>
              )}
              {manager && (
                <button
                  className="icon-btn"
                  aria-label="Delete"
                  onClick={() =>
                    void confirmed("Delete this leave request?", {
                      confirmLabel: "Delete",
                      danger: true,
                    }).then((ok) => ok && remove.mutate(n.id))
                  }
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          ))}
        </GlassCard>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Request a notice"
        description="Let your team know you'll be away."
      >
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            if (String(f.get("ends_on")) < String(f.get("starts_on"))) {
              toast.error("The end date must be after the start date.");
              return;
            }
            save.mutate(
              {
                values: {
                  member_name: f.get("member_name"),
                  reason: f.get("reason"),
                  starts_on: f.get("starts_on"),
                  ends_on: f.get("ends_on"),
                  status: "pending",
                },
              },
              {
                onSuccess: () => {
                  setOpen(false);
                  toast.success("Notice submitted for review.");
                },
              },
            );
          }}
        >
          <Field label="Your name (Roblox username)">
            <input name="member_name" defaultValue={name} required minLength={2} maxLength={40} />
          </Field>
          <div className="form-row">
            <Field label="From" block>
              <DatePicker name="starts_on" value={from} onChange={setFrom} min={today} />
            </Field>
            <Field label="Until" block>
              <DatePicker
                name="ends_on"
                value={until < from ? from : until}
                onChange={setUntil}
                min={from}
              />
            </Field>
          </div>
          <Field label="Reason">
            <textarea
              name="reason"
              rows={3}
              required
              minLength={3}
              maxLength={500}
              placeholder="Exams, holiday…"
            />
          </Field>
          <div className="form-actions">
            <GlassButton material="tinted" type="submit" className="btn btn-light" disabled={save.isPending}>
              Submit
            </GlassButton>
          </div>
        </form>
      </Modal>
    </div>
  );
}
