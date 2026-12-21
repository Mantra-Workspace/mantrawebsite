import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Select } from "@/components/mantra/controls";
import { AutoFlagSettings, FlagQueue } from "@/components/mantra/flags";
import { getWorkspacePlan } from "@/lib/mantra/workspace.functions";
import { useState } from "react";
import {
  Ban,
  Clock,
  Gavel,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  StickyNote,
  TriangleAlert,
  UserX,
  Undo2,
} from "lucide-react";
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
import { can, useRecords, useSaveRecord, useWorkspace } from "@/lib/mantra/hooks";
import type { ModCase, ModKind } from "@/lib/mantra/types";
import { GlassButton, GlassCard } from "@/components/liquid-glass";

export const Route = createFileRoute("/w/$workspaceId/moderation")({
  head: () => ({ meta: [{ title: "Mantra Moderation" }, { name: "robots", content: "noindex" }] }),
  component: ModerationPage,
});

const kinds: Record<ModKind, { label: string; icon: typeof Gavel; tone: string }> = {
  warn: { label: "Warning", icon: TriangleAlert, tone: "warning" },
  timeout: { label: "Timeout", icon: Clock, tone: "pending" },
  kick: { label: "Kick", icon: UserX, tone: "denied" },
  ban: { label: "Ban", icon: Ban, tone: "denied" },
  unban: { label: "Unban", icon: Undo2, tone: "active" },
  note: { label: "Note", icon: StickyNote, tone: "" },
  alt_lock: { label: "Alt lock", icon: Lock, tone: "pending" },
};
const manualKinds: ModKind[] = ["warn", "timeout", "kick", "ban", "unban", "note"];
/** Actions the bot carries out in Discord when there's a Discord ID. */
const discordActions: ModKind[] = ["timeout", "kick", "ban", "unban"];

function ModerationPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const cases = useRecords<ModCase>("mod_cases", workspaceId, { refetchInterval: 20000 });
  const save = useSaveRecord("mod_cases", workspaceId);
  const queue = useSaveRecord("bot_jobs", workspaceId);
  const { name } = useDisplayName();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ModKind>("warn");
  const [filter, setFilter] = useState<"all" | ModKind>("all");
  const [q, setQ] = useState("");
  const manager = !!ws?.my_perms.moderation;
  const [view, setView] = useState<"cases" | "flags" | "settings">("cases");
  const loadPlan = useServerFn(getWorkspacePlan);
  const plan = useQuery({
    queryKey: ["workspace-plan", workspaceId],
    queryFn: () => loadPlan({ data: { id: workspaceId } }),
  });

  const list = (cases.data ?? []).filter(
    (c) =>
      (filter === "all" || c.kind === filter) &&
      `${c.target_name} ${c.target_discord_id ?? ""} ${c.reason}`
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  const week = (cases.data ?? []).filter(
    (c) => Date.now() - Date.parse(c.created_at) < 7 * 86400000,
  );
  const count = (k: ModKind) => week.filter((c) => c.kind === k).length;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Moderation"
        title="Cases"
        text="Warns, timeouts, kicks and bans from Discord or from here. Every case gets a number, so you can pull up anyone's history in seconds."
        actions={
          manager && (
            <GlassButton material="tinted" type="submit" className="btn btn-light" onClick={() => setOpen(true)}>
              <Plus size={16} /> New case
            </GlassButton>
          )
        }
      />

      <div className="segmented" role="tablist">
        {(
          [
            ["cases", "Cases"],
            ["flags", "Flags"],
            ["settings", "Auto flag"],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            role="tab"
            aria-selected={view === v}
            className={view === v ? "is-active" : ""}
            onClick={() => setView(v)}
          >
            {label}
          </button>
        ))}
      </div>

      {view === "flags" ? (
        <FlagQueue scope="workspace" workspaceId={workspaceId} />
      ) : view === "settings" ? (
        ws && <AutoFlagSettings ws={ws} allowed={!!plan.data?.limits?.auto_flag} />
      ) : (
        <>
          <div className="stat-grid">
            {(
              [
                ["Warnings this week", count("warn"), TriangleAlert],
                ["Timeouts this week", count("timeout"), Clock],
                ["Bans this week", count("ban"), Ban],
                ["Alt locks this week", count("alt_lock"), ShieldAlert],
              ] as const
            ).map(([label, n, Icon]) => (
              <div key={label} className="stat">
                <span className="stat-label">
                  <span className="ic ic-sm">
                    <Icon size={15} />
                  </span>
                  {label}
                </span>
                <strong>{cases.data ? n : "..."}</strong>
              </div>
            ))}
          </div>

          <div className="toolbar">
            <label className="search">
              <Search size={15} />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search by name, Discord ID or reason…"
                aria-label="Search cases"
              />
            </label>
            <div className="toolbar-select">
              <Select
                size="sm"
                label="Filter by type"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "all" as const, label: "All types" },
                  ...(Object.keys(kinds) as ModKind[]).map((k) => ({
                    value: k,
                    label: kinds[k].label,
                  })),
                ]}
              />
            </div>
          </div>

          {cases.error ? (
            <ErrorNote error={cases.error} />
          ) : cases.isPending ? (
            <Spinner />
          ) : !list.length ? (
            <Empty
              icon={<Gavel size={22} />}
              title={cases.data.length ? "Nothing matches" : "No cases yet"}
              text={
                cases.data.length
                  ? "Try another type or clear the search."
                  : manager
                    ? "Log your first warning, timeout, kick or ban here. Cases from Discord slash commands also show up here."
                    : "Cases show up here when your mods use /warn, /timeout, /kick or /ban, or when the alt lock catches someone."
              }
              action={
                cases.data.length ? (
                  <GlassButton material="clear" type="submit"
                    className="btn btn-outline btn-sm"
                    onClick={() => {
                      setFilter("all");
                      setQ("");
                    }}
                  >
                    Clear filters
                  </GlassButton>
                ) : manager ? (
                  <GlassButton material="tinted" type="submit" className="btn btn-light btn-sm" onClick={() => setOpen(true)}>
                    <Plus size={14} /> Log first case
                  </GlassButton>
                ) : undefined
              }
            />
          ) : (
            <GlassCard className="card list rounded-[20px]">
              {list.map((c) => {
                const K = kinds[c.kind];
                return (
                  <div key={c.id} className="list-row case-row">
                    <span className="ic ic-sm">
                      <K.icon size={15} />
                    </span>
                    <div className="list-grow">
                      <div>
                        <strong>{c.target_name}</strong>{" "}
                        <span className={`chip chip-${K.tone}`}>{K.label}</span>
                        {c.duration_minutes ? (
                          <span className="muted">, {formatDuration(c.duration_minutes)}</span>
                        ) : null}
                      </div>
                      <small>{c.reason}</small>
                    </div>
                    <div className="case-meta">
                      <span className="case-no">#{c.number}</span>
                      <small className="muted">
                        {c.moderator_name ?? (c.source === "auto" ? "Mantra" : "Unknown")},{" "}
                        {timeAgo(c.created_at)}
                      </small>
                    </div>
                  </div>
                );
              })}
            </GlassCard>
          )}
        </>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="New case">
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const discordId = String(f.get("discord_id") || "").trim() || null;
            const minutes = Number(f.get("minutes") || 0) || null;
            save.mutate(
              {
                values: {
                  kind,
                  target_name: f.get("target"),
                  target_discord_id: discordId,
                  target_roblox_id: null,
                  reason: f.get("reason"),
                  duration_minutes: kind === "timeout" ? (minutes ?? 60) : null,
                  moderator_name: name,
                  source: "dashboard",
                },
              },
              {
                onSuccess: (row) => {
                  setOpen(false);
                  if (discordId && discordActions.includes(kind) && ws?.bot_connected_at) {
                    queue.mutate({
                      values: { kind: "mod_action", payload: { case_id: row["id"] } },
                    });
                    toast.success("Case logged. The bot is applying it in Discord.");
                  } else {
                    toast.success("Case logged.");
                  }
                },
              },
            );
          }}
        >
          <Field label="Type">
            <div className="kind-picker">
              {manualKinds.map((k) => {
                const K = kinds[k];
                return (
                  <button
                    type="button"
                    key={k}
                    className={`kind ${kind === k ? "is-active" : ""}`}
                    onClick={() => setKind(k)}
                  >
                    <K.icon size={14} /> {K.label}
                  </button>
                );
              })}
            </div>
          </Field>
          <div className="form-row">
            <Field label="Who">
              <input name="target" required maxLength={60} placeholder="Discord or Roblox name" />
            </Field>
            <Field
              label="Discord ID"
              hint={
                discordActions.includes(kind)
                  ? "Needed for the bot to do it in Discord."
                  : "Optional."
              }
            >
              <input
                name="discord_id"
                inputMode="numeric"
                pattern="\d{17,20}"
                placeholder="123456789012345678"
              />
            </Field>
          </div>
          {kind === "timeout" && (
            <Field label="Length (minutes)" hint="Discord allows up to 28 days.">
              <input name="minutes" type="number" min={1} max={40320} defaultValue={60} />
            </Field>
          )}
          <Field label="Reason">
            <textarea name="reason" rows={3} required minLength={2} maxLength={1000} />
          </Field>
          <div className="form-actions">
            <GlassButton material="tinted" type="submit" className="btn btn-light" disabled={save.isPending}>
              Log {kinds[kind].label.toLowerCase()}
            </GlassButton>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function formatDuration(m: number) {
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.round(m / 60)} h`;
  return `${Math.round(m / 1440)} d`;
}
