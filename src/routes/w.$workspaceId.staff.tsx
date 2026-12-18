import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { Download, RefreshCw, Search, Trash2, UserPlus, UsersRound } from "lucide-react";
import { confirmed } from "@/components/mantra/blocks";
import { Select } from "@/components/mantra/controls";
import { addStaffByUsername } from "@/lib/mantra/workspace.functions";
import { toast } from "sonner";
import {
  Avatar,
  Empty,
  ErrorNote,
  Field,
  Modal,
  PageHeader,
  Spinner,
  timeAgo,
} from "@/components/mantra/ui";
import { activitySummary, robloxHeadshots, syncRoster } from "@/lib/mantra/api.functions";
import {
  can,
  useDeleteRecord,
  useRecords,
  useSaveRecord,
  useWorkspace,
} from "@/lib/mantra/hooks";
import type { StaffMember } from "@/lib/mantra/types";
import { formatPoints } from "@/lib/mantra/points";
import { Checkbox } from "@/components/mantra/blocks";

export const Route = createFileRoute("/w/$workspaceId/staff")({
  head: () => ({ meta: [{ title: "Staff · Mantra" }, { name: "robots", content: "noindex" }] }),
  component: StaffPage,
});

const statuses = ["active", "loa", "suspended", "inactive"] as const;

function StaffPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const staff = useRecords<StaffMember>("staff_members", workspaceId);
  const save = useSaveRecord("staff_members", workspaceId, "Staff member updated.");
  const remove = useDeleteRecord("staff_members", workspaceId);
  const client = useQueryClient();
  const sync = useServerFn(syncRoster);
  const loadActivity = useServerFn(activitySummary);
  const loadHeads = useServerFn(robloxHeadshots);
  const [q, setQ] = useState("");
  const [rank, setRank] = useState("all");
  const [showInactive, setShowInactive] = useState(false);
  const [adding, setAdding] = useState(false);
  const addStaff = useServerFn(addStaffByUsername);
  const add = useMutation({
    mutationFn: (v: { username: string; rankName?: string }) =>
      addStaff({ data: { id: workspaceId, ...v } }),
    onSuccess: (r) => {
      toast.success(`Added ${r.name} as ${r.rank}.`);
      setAdding(false);
      client.invalidateQueries({ queryKey: ["records", "staff_members", workspaceId] });
    },
  });
  const [editing, setEditing] = useState<StaffMember | null>(null);

  const activity = useQuery({
    queryKey: ["activity", workspaceId, 7],
    queryFn: () => loadActivity({ data: { id: workspaceId, days: 7 } }),
  });
  const ids = (staff.data ?? []).slice(0, 300).map((s) => Number(s.roblox_user_id));
  const heads = useQuery({
    queryKey: ["heads", ids.join(",")],
    queryFn: () => loadHeads({ data: { userIds: ids } }),
    enabled: ids.length > 0,
    staleTime: 3600000,
  });

  const runSync = useMutation({
    mutationFn: () => sync({ data: { id: workspaceId } }),
    onSuccess: (r) => {
      toast.success(`Synced ${r.synced} staff across ${r.roles} ranks.`);
      client.invalidateQueries({ queryKey: ["records", "staff_members", workspaceId] });
    },
    onError: (e) => toast.error(e.message),
  });

  const points = useMemo(
    () =>
      new Map(
        (activity.data?.people ?? [])
          .filter((p) => p.roblox_user_id)
          .map((p) => [Number(p.roblox_user_id), p.points]),
      ),
    [activity.data],
  );
  const ranks = [...new Set((staff.data ?? []).map((s) => s.rank_name))];
  const quota = ws?.quota_points ?? 0;
  const rows = (staff.data ?? []).filter(
    (s) =>
      (showInactive || s.status !== "inactive") &&
      (rank === "all" || s.rank_name === rank) &&
      `${s.roblox_username} ${s.display_name ?? ""}`.toLowerCase().includes(q.toLowerCase()),
  );
  const manager = can(ws?.my_role, "manager");

  function exportCsv() {
    const cell = (v: string | number | null | undefined) =>
      `"${String(v ?? "").replaceAll('"', '""')}"`;
    const lines = [
      [
        "Display name",
        "Roblox username",
        "Roblox ID",
        "Rank",
        "Rank number",
        "Status",
        "Points this week",
        "Weekly quota",
        "Synced",
      ]
        .map(cell)
        .join(","),
    ];
    for (const s of rows) {
      const m = points.get(Number(s.roblox_user_id)) ?? 0;
      lines.push(
        [
          s.display_name ?? "",
          s.roblox_username,
          s.roblox_user_id,
          s.rank_name,
          s.rank_number,
          s.status,
          m,
          quota,
          s.synced_at,
        ]
          .map(cell)
          .join(","),
      );
    }
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(ws?.name ?? "workspace")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")}-staff-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success(`Exported ${rows.length} staff to CSV.`);
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="Staff"
        title="Your team"
        text={`Everyone ranked ${ws?.min_staff_rank ?? 1}+ in your Roblox group. Weekly quota: ${quota ? `${formatPoints(quota)} points` : "not set"}.`}
        actions={
          <>
            {rows.length > 0 && (
              <button className="btn btn-ghost" onClick={exportCsv}>
                <Download size={15} /> Export CSV
              </button>
            )}
            {manager && (
              <>
                <button className="btn btn-outline" onClick={() => setAdding(true)}>
                  <UserPlus size={15} /> Add staff
                </button>
                <button
                  className="btn btn-light"
                  onClick={() => runSync.mutate()}
                  disabled={runSync.isPending}
                >
                  <RefreshCw size={15} className={runSync.isPending ? "spin" : ""} />{" "}
                  {runSync.isPending ? "Syncing…" : "Sync from Roblox"}
                </button>
              </>
            )}
          </>
        }
      />

      <div className="toolbar">
        <label className="search">
          <Search size={15} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search staff…"
            aria-label="Search staff"
          />
        </label>
        <div className="toolbar-select">
          <Select
            size="sm"
            label="Filter by rank"
            value={rank}
            onChange={setRank}
            options={[
              { value: "all", label: "All ranks" },
              ...ranks.map((r) => ({ value: r, label: r })),
            ]}
          />
        </div>
        <Checkbox checked={showInactive} onChange={setShowInactive} label="Show inactive" />
      </div>

      {staff.error ? (
        <ErrorNote error={staff.error} />
      ) : staff.isPending ? (
        <Spinner />
      ) : !staff.data?.length ? (
        <Empty
          icon={<UsersRound size={22} />}
          title="No staff yet"
          text="Sync your Roblox group to pull in everyone with a staff rank."
          action={
            manager && (
              <button className="btn btn-light btn-sm" onClick={() => runSync.mutate()}>
                Sync now
              </button>
            )
          }
        />
      ) : (
        <div className="table-wrap card staff-wrap">
          <table className="table staff-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Rank</th>
                <th>This week</th>
                <th>Status</th>
                <th>Synced</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const m = points.get(Number(s.roblox_user_id)) ?? 0;
                const pct = quota ? Math.min(100, (m / quota) * 100) : 100;
                return (
                  <tr
                    key={s.id}
                    onClick={() => manager && setEditing(s)}
                    className={manager ? "clickable" : ""}
                  >
                    <td data-label="Member">
                      <div className="person">
                        <Avatar
                          name={s.roblox_username}
                          src={heads.data?.[Number(s.roblox_user_id)] ?? null}
                        />
                        <span>
                          <strong>{s.display_name ?? s.roblox_username}</strong>
                          <small>@{s.roblox_username}</small>
                        </span>
                      </div>
                    </td>
                    <td data-label="Rank">
                      <span className="rank-pill">
                        <b>{s.rank_number}</b> {s.rank_name}
                      </span>
                    </td>
                    <td data-label="This week">
                      <div className="quota">
                        <span>{formatPoints(m)} pts</span>
                        <span className={`quota-bar ${pct >= 100 ? "is-met" : ""}`}>
                          <i style={{ width: `${pct}%` }} />
                        </span>
                      </div>
                    </td>
                    <td data-label="Status">
                      <span className={`chip chip-${s.status}`}>
                        {s.status === "loa" ? "LOA" : s.status}
                      </span>
                    </td>
                    <td className="muted" data-label="Synced">
                      {timeAgo(s.synced_at)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!rows.length && (
            <p className="muted pad">
              No one matches those filters.{" "}
              <button
                type="button"
                className="auth__text-link"
                onClick={() => {
                  setQ("");
                  setRank("all");
                  setShowInactive(true);
                }}
              >
                Clear filters
              </button>
            </p>
          )}
        </div>
      )}

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.roblox_username ?? ""}
        description={editing ? `${editing.rank_name} · Roblox ID ${editing.roblox_user_id}` : ""}
      >
        {editing && (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              save.mutate(
                {
                  recordId: editing.id,
                  values: { status: f.get("status"), notes: String(f.get("notes") ?? "") || null },
                },
                { onSuccess: () => setEditing(null) },
              );
            }}
          >
            <Field label="Status" block>
              <StatusSelect initial={editing.status} />
            </Field>
            <Field label="Private notes">
              <textarea name="notes" defaultValue={editing.notes ?? ""} rows={4} maxLength={1000} />
            </Field>
            <div className="form-actions">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={remove.isPending || save.isPending}
                onClick={() =>
                  void confirmed(`Remove ${editing.display_name ?? editing.roblox_username} from staff?`, {
                    body: "This deletes their Mantra staff entry, notes and quota progress here. Their Roblox rank and Discord roles stay as they are. They come back if you sync or add them again.",
                    confirmLabel: "Remove from staff",
                    danger: true,
                  }).then(
                    (ok) =>
                      ok &&
                      remove.mutate(editing.id, {
                        onSuccess: () => {
                          toast.success("Removed from staff.");
                          setEditing(null);
                        },
                      }),
                  )
                }
              >
                <Trash2 size={14} /> Remove from staff
              </button>
              <span className="grow" />
              <a
                className="btn btn-ghost"
                href={`https://www.roblox.com/users/${editing.roblox_user_id}/profile`}
                target="_blank"
                rel="noreferrer"
              >
                Roblox profile
              </a>
              <button className="btn btn-light" disabled={save.isPending || remove.isPending}>
                Save
              </button>
            </div>
          </form>
        )}
      </Modal>
      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        title="Add staff"
        description="Add someone by their Roblox username. We'll use their group rank if they're in your group."
      >
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const rankName = String(f.get("rank") || "").trim();
            add.mutate({
              username: String(f.get("username")).trim(),
              ...(rankName ? { rankName } : {}),
            });
          }}
        >
          <Field label="Roblox username">
            <input
              name="username"
              required
              minLength={3}
              maxLength={20}
              pattern="\w+"
              autoFocus
              aria-invalid={!!add.error}
              aria-describedby={add.error ? "add-staff-error" : undefined}
              onChange={() => add.reset()}
            />
            {add.error && (
              <p id="add-staff-error" className="auth__field-error" role="alert">
                {add.error.message}
              </p>
            )}
          </Field>
          <Field label="Rank name" hint="Optional. Leave empty to use their rank in your group.">
            <input name="rank" maxLength={40} placeholder="Trainee" />
          </Field>
          <div className="form-actions">
            <button className="btn btn-light" disabled={add.isPending}>
              {add.isPending ? "Looking them up…" : "Add to staff"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function StatusSelect({ initial }: { initial: StaffMember["status"] }) {
  const [value, setValue] = useState<StaffMember["status"]>(initial);
  return (
    <Select
      name="status"
      label="Status"
      value={value}
      onChange={setValue}
      options={[
        { value: "active", label: "Active" },
        { value: "loa", label: "On leave (LOA)" },
        { value: "suspended", label: "Suspended" },
        { value: "inactive", label: "Inactive" },
      ]}
    />
  );
}
