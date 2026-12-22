import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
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
import {
  activitySummary,
  listMembers,
  robloxHeadshots,
  syncRoster,
} from "@/lib/mantra/api.functions";
import {
  useDeleteRecord,
  useUpdateWorkspace,
  useRecords,
  useSaveRecord,
  useWorkspace,
} from "@/lib/mantra/hooks";
import type {
  MemberRole,
  StaffMember,
  WorkspaceMember,
  WorkspaceSummary,
} from "@/lib/mantra/types";
import { formatPoints, QUOTA_MODES } from "@/lib/mantra/points";
import { QuotaBar, quotaState } from "@/components/mantra/mod-kit";
import { Checkbox } from "@/components/mantra/blocks";
import { toHex } from "@/components/mantra/rank-roles";
import { listRoles } from "@/lib/mantra/roles.functions";
import { hasRole } from "@/lib/mantra/roles";

export const Route = createFileRoute("/w/$workspaceId/staff")({
  head: () => ({ meta: [{ title: "Mantra Staff" }, { name: "robots", content: "noindex" }] }),
  component: StaffPage,
});

const statuses = ["active", "loa", "suspended", "inactive"] as const;

function StaffPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const staff = useRecords<StaffMember>("staff_members", workspaceId, { refetchInterval: 30000 });
  // Everyone with access, so people show up the moment they join, with their workspace role.
  const loadMembers = useServerFn(listMembers);
  const members = useQuery({
    queryKey: ["members", workspaceId],
    queryFn: () => loadMembers({ data: { id: workspaceId } }),
    refetchInterval: 30000,
  });
  const loadRoles = useServerFn(listRoles);
  const roles = useQuery({
    queryKey: ["roles", workspaceId],
    queryFn: () => loadRoles({ data: { id: workspaceId } }),
  });
  const team = useMemo(
    () => withMembers(staff.data ?? [], members.data ?? []),
    [staff.data, members.data],
  );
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
  const ids = team
    .filter((s) => s.roblox_user_id)
    .slice(0, 300)
    .map((s) => Number(s.roblox_user_id));
  const heads = useQuery({
    queryKey: ["heads", ids.join(",")],
    queryFn: () => loadHeads({ data: { userIds: ids } }),
    enabled: ids.length > 0,
    staleTime: 3600000,
  });

  const queueJob = useSaveRecord("bot_jobs", workspaceId);
  const source = ws?.staff_source ?? "roblox";
  const fromRoblox = source !== "discord" && !!ws?.roblox_group_id;
  const fromDiscord = source !== "roblox";
  /** Syncs from wherever this workspace's staff come from: the Roblox group, Discord roles or both. */
  const runSync = useMutation({
    mutationFn: async () => {
      const notes: string[] = [];
      if (fromRoblox) {
        const r = await sync({ data: { id: workspaceId } });
        notes.push(`${r.synced} from Roblox`);
      }
      if (fromDiscord) {
        if (!ws?.bot_connected_at) throw new Error("Connect the Discord bot first.");
        if (!ws.staff_role_ids.length) throw new Error("Pick your Discord staff roles first.");
        await queueJob.mutateAsync({ values: { kind: "sync_staff", payload: {} } });
        notes.push("Discord is syncing now (give it a few seconds)");
      }
      if (!notes.length) throw new Error("Link a Roblox group or pick Discord staff roles first.");
      return notes.join(", ");
    },
    onSuccess: (msg) => {
      toast.success(`Synced: ${msg}.`);
      void client.invalidateQueries({ queryKey: ["records", "staff_members", workspaceId] });
      setTimeout(
        () =>
          void client.invalidateQueries({ queryKey: ["records", "staff_members", workspaceId] }),
        6000,
      );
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
  const ranks = [...new Set(team.map((s) => s.rank_name))];
  const quota = ws?.quota_points ?? 0;
  const hasQuota = quota > 0;
  const quotaMode = QUOTA_MODES.find((m) => m.value === ws?.quota_mode)?.label ?? "Gameplay";
  const rows = team.filter(
    (s) =>
      (showInactive || s.status !== "inactive") &&
      (rank === "all" || s.rank_name === rank) &&
      `${s.roblox_username} ${s.display_name ?? ""}`.toLowerCase().includes(q.toLowerCase()),
  );
  const manager = !!ws?.my_perms.records;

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
        "Workspace role",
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
          s.role ?? "",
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
        text={`${
          source === "discord"
            ? "Everyone with one of your Discord staff roles."
            : source === "both"
              ? `Everyone ranked ${ws?.min_staff_rank ?? 1}+ in your Roblox group, plus everyone with a Discord staff role.`
              : `Everyone ranked ${ws?.min_staff_rank ?? 1}+ in your Roblox group.`
        } People who join the workspace are added too. Ranks and roles stay up to date by themselves. Weekly quota: ${
          hasQuota ? `${formatPoints(quota)} points (${quotaMode.toLowerCase()})` : "not set"
        }.`}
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
                  {runSync.isPending
                    ? "Syncing…"
                    : source === "discord"
                      ? "Sync from Discord"
                      : source === "both"
                        ? "Sync staff"
                        : "Sync from Roblox"}
                </button>
              </>
            )}
          </>
        }
      />

      {ws && manager && <StaffSource ws={ws} />}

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
      ) : !team.length ? (
        <Empty
          icon={<UsersRound size={22} />}
          title="No staff yet"
          text={
            source === "discord"
              ? "Pick your staff roles above, then sync to pull in everyone who has one."
              : "Sync to pull in everyone with a staff rank."
          }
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
                <th>Roblox rank</th>
                <th>Workspace role</th>
                <th>This week</th>
                <th>Status</th>
                <th>Synced</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const m = points.get(Number(s.roblox_user_id)) ?? 0;
                const st = quotaState(m, quota);
                const mine = (roles.data?.roles ?? []).filter((r) =>
                  hasRole(r, { userId: s.user_id, rank: s.rank_number, discordId: s.discord_id }),
                );
                return (
                  <tr
                    key={s.id}
                    onClick={() => manager && !s.unsaved && setEditing(s)}
                    className={manager && !s.unsaved ? "clickable" : ""}
                  >
                    <td data-label="Member">
                      <div className="person">
                        <Avatar
                          name={s.roblox_username}
                          src={
                            (s.roblox_user_id ? heads.data?.[Number(s.roblox_user_id)] : null) ??
                            s.discord_avatar ??
                            s.avatar ??
                            null
                          }
                        />
                        <span>
                          <strong>{s.display_name ?? s.roblox_username}</strong>
                          <small>
                            {s.roblox_user_id ? `@${s.roblox_username}` : "Roblox not linked"}
                            {s.discord_username ? `, Discord @${s.discord_username}` : ""}
                          </small>
                        </span>
                      </div>
                    </td>
                    <td data-label="Roblox rank">
                      <span className="rank-pill">
                        {s.rank_number > 0 && <b>{s.rank_number}</b>} {s.rank_name}
                      </span>
                    </td>
                    <td data-label="Workspace role">
                      {s.role ? (
                        <span className={`chip cap role-${s.role}`}>{s.role}</span>
                      ) : (
                        <span className="muted">Hasn't joined</span>
                      )}
                      {mine.length > 0 && (
                        <span className="team-roles">
                          {mine.slice(0, 5).map((r) => (
                            <span key={r.id}>
                              <i
                                className={`role-dot ${r.color ? "" : "is-none"}`}
                                style={r.color ? { background: toHex(r.color) } : undefined}
                              />
                              {r.name}
                            </span>
                          ))}
                          {mine.length > 5 && (
                            <span
                              title={mine
                                .slice(5)
                                .map((r) => r.name)
                                .join(", ")}
                            >
                              and {mine.length - 5} more
                            </span>
                          )}
                        </span>
                      )}
                    </td>
                    <td data-label="This week">
                      <div className="quota-cell">
                        <div className="quota-row-top">
                          <span className="quota-row-points">
                            <b>{formatPoints(m)}</b>
                            <small>{hasQuota ? ` / ${formatPoints(quota)} pts` : " pts"}</small>
                          </span>
                          {hasQuota && (
                            <span className={`quota-status sm ${st.met ? "is-met" : ""}`}>
                              {st.label}
                            </span>
                          )}
                        </div>
                        {hasQuota && (
                          <QuotaBar
                            value={m}
                            quota={quota}
                            label={`${s.display_name ?? s.roblox_username}: ${m} of ${quota} points`}
                          />
                        )}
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
        description={
          editing
            ? [
                editing.rank_name,
                editing.roblox_user_id ? `Roblox ID ${editing.roblox_user_id}` : null,
                editing.discord_username ? `Discord @${editing.discord_username}` : null,
              ]
                .filter(Boolean)
                .join(", ")
            : ""
        }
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
                  void confirmed(
                    `Remove ${editing.display_name ?? editing.roblox_username} from staff?`,
                    {
                      body: "This deletes their Mantra staff entry, notes and quota progress here. Their Roblox rank and Discord roles stay as they are. They come back if you sync or add them again.",
                      confirmLabel: "Remove from staff",
                      danger: true,
                    },
                  ).then(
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
              {editing.roblox_user_id && (
                <a
                  className="btn btn-ghost"
                  href={`https://www.roblox.com/users/${editing.roblox_user_id}/profile`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Roblox profile
                </a>
              )}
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

type TeamRow = StaffMember & {
  user_id?: string;
  /** Their role in the workspace. Empty when they are staff but never joined it. */
  role?: MemberRole;
  avatar?: string | null;
  /** In the workspace, but the sync hasn't put them on the staff list yet. */
  unsaved?: boolean;
};

/** The staff list with everyone's workspace role, plus members who aren't on the list yet. */
function withMembers(staff: StaffMember[], members: WorkspaceMember[]): TeamRow[] {
  const byRoblox = new Map(
    members.filter((m) => m.roblox_user_id).map((m) => [Number(m.roblox_user_id), m]),
  );
  const rankName = new Map(staff.map((s) => [s.rank_number, s.rank_name]));
  const seen = new Set<string>();
  const rows: TeamRow[] = staff.map((s) => {
    const m = s.roblox_user_id ? byRoblox.get(Number(s.roblox_user_id)) : undefined;
    if (!m) return s;
    seen.add(m.user_id);
    return { ...s, user_id: m.user_id, role: m.role, avatar: m.avatar_url };
  });
  for (const m of members) {
    if (seen.has(m.user_id)) continue;
    const rank = m.roblox_rank ?? 0;
    rows.push({
      id: m.user_id,
      user_id: m.user_id,
      workspace_id: m.workspace_id,
      roblox_user_id: m.roblox_user_id ?? null,
      roblox_username: m.roblox_username ?? m.display_name ?? "Unnamed member",
      display_name: m.display_name,
      rank_number: rank,
      rank_name: rank ? (rankName.get(rank) ?? `Rank ${rank}`) : "No group rank",
      status: "active",
      notes: null,
      synced_at: m.created_at,
      role: m.role,
      avatar: m.avatar_url,
      unsaved: true,
    });
  }
  return rows.sort((a, b) => b.rank_number - a.rank_number);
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

/** Where the Staff list comes from: Roblox group ranks, Discord roles, or both. */
function StaffSource({ ws }: { ws: WorkspaceSummary }) {
  const update = useUpdateWorkspace(ws.id);
  const [source, setSource] = useState(ws.staff_source);
  const [roles, setRoles] = useState(ws.staff_role_ids);
  useEffect(() => {
    setSource(ws.staff_source);
    setRoles(ws.staff_role_ids);
  }, [ws.staff_source, ws.staff_role_ids]);
  const dirty =
    source !== ws.staff_source || JSON.stringify(roles) !== JSON.stringify(ws.staff_role_ids);
  const options = [
    {
      value: "roblox" as const,
      label: "Roblox group ranks",
      text: ws.roblox_group_id
        ? `Rank ${ws.min_staff_rank} and up in ${ws.roblox_group_name ?? "your group"}`
        : "Link a Roblox group in Settings first",
      disabled: !ws.roblox_group_id,
    },
    {
      value: "discord" as const,
      label: "Discord roles",
      text: ws.bot_connected_at ? "Anyone with a staff role you pick" : "Connect the bot first",
      disabled: !ws.bot_connected_at,
    },
    {
      value: "both" as const,
      label: "Both",
      text: "Verified people are matched, so nobody shows twice",
      disabled: !ws.roblox_group_id || !ws.bot_connected_at,
    },
  ];
  const roleOptions = ws.discord_roles
    .filter((r) => r.name !== "@everyone" && !roles.includes(r.id))
    .map((r) => ({ value: r.id, label: `@${r.name}` }));
  return (
    <section className="card section-card staff-source">
      <div className="card-head">
        <div>
          <h2>Where your staff come from</h2>
          <p>Pick what fits your group. You can change it any time.</p>
        </div>
      </div>
      <div className="source-options" role="radiogroup">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={source === o.value}
            disabled={o.disabled}
            className={`source-option ${source === o.value ? "is-active" : ""}`}
            onClick={() => setSource(o.value)}
          >
            <strong>{o.label}</strong>
            <small>{o.text}</small>
          </button>
        ))}
      </div>
      {source !== "roblox" && (
        <div className="setting setting-stack">
          <div>
            <strong>Discord staff roles</strong>
            <p>Everyone with one of these is staff. Their highest one becomes their rank.</p>
          </div>
          <div className="cmd-roles">
            {roles.map((id) => (
              <span key={id} className="chip">
                @{ws.discord_roles.find((r) => r.id === id)?.name ?? id}
                <button
                  type="button"
                  aria-label="Remove role"
                  onClick={() => setRoles(roles.filter((x) => x !== id))}
                >
                  ×
                </button>
              </span>
            ))}
            <div className="cmd-who">
              <Select
                size="sm"
                label="Add a staff role"
                value={null}
                placeholder="Add a role…"
                onChange={(v) => setRoles([...roles, v])}
                options={roleOptions}
              />
            </div>
          </div>
        </div>
      )}
      {dirty && (
        <div className="form-actions">
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setSource(ws.staff_source);
              setRoles(ws.staff_role_ids);
            }}
          >
            Reset
          </button>
          <button
            className="btn btn-light btn-sm"
            disabled={update.isPending}
            onClick={() => update.mutate({ staff_source: source, staff_role_ids: roles } as never)}
          >
            Save
          </button>
        </div>
      )}
    </section>
  );
}
