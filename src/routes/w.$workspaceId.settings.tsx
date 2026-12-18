import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Check, Copy, KeyRound, LogOut, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  ApiSection,
  CustomBotSection,
  FeatureRequestsSection,
  InviteCodeEditor,
  PlanSection,
} from "@/components/mantra/workspace-plan";
import { Avatar, ErrorNote, Field, formatMinutes, PageHeader } from "@/components/mantra/ui";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { useDisplayName } from "@/components/mantra/user-menu";
import {
  deleteWorkspace,
  listMembers,
  rotateCode,
  setMemberRole,
} from "@/lib/mantra/api.functions";
import { leaveWorkspace } from "@/lib/mantra/workspace.functions";
import { can, useUpdateWorkspace, useWorkspace } from "@/lib/mantra/hooks";
import type { QuotaMode, WorkspaceSummary } from "@/lib/mantra/types";
import { Select } from "@/components/mantra/controls";
import { formatPoints, POINTS_PER_MINUTE, QUOTA_MODES } from "@/lib/mantra/points";
import { confirmed, asked } from "@/components/mantra/blocks";
import { SaveBar } from "@/components/mantra/blocks";
import { WorkspacePicture } from "@/components/mantra/workspace-picture";
import { TrelloSection } from "@/components/mantra/trello-section";

type SettingsTab = "general" | "people" | "connections" | "plan";
const SETTINGS_TABS: { id: SettingsTab; label: string; text: string }[] = [
  { id: "general", label: "General", text: "Name, picture, Roblox group and activity quota." },
  { id: "people", label: "People", text: "Who can open this workspace and what they can change." },
  {
    id: "connections",
    label: "Connections",
    text: "Your Roblox game, Trello and the API for your own tools.",
  },
  {
    id: "plan",
    label: "Plan",
    text: "Your plan, what it includes, and the extras on Pro and Ultra.",
  },
];

export const Route = createFileRoute("/w/$workspaceId/settings")({
  head: () => ({ meta: [{ title: "Settings · Mantra" }, { name: "robots", content: "noindex" }] }),
  validateSearch: (search: Record<string, unknown>): { tab?: SettingsTab } =>
    ["people", "connections", "plan"].includes(String(search["tab"]))
      ? { tab: search["tab"] as SettingsTab }
      : {},
  component: SettingsPage,
});

function SettingsPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const tab: SettingsTab = Route.useSearch().tab ?? "general";
  const navigate = Route.useNavigate();
  if (!ws) return null;
  const admin = can(ws.my_role, "admin");
  return (
    <div className="page">
      <PageHeader
        eyebrow="Settings"
        title="Workspace settings"
        text="Your workspace name and picture, Roblox group, quota, who has access, game tracking and API keys."
      />
      <div className="segmented bot-tabs" role="tablist">
        {SETTINGS_TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? "is-active" : ""}
            onClick={() =>
              void navigate({ search: t.id === "general" ? {} : { tab: t.id }, replace: true })
            }
          >
            {t.label}
          </button>
        ))}
      </div>
      <p className="tab-explainer">{SETTINGS_TABS.find((t) => t.id === tab)?.text}</p>
      {!admin && (
        <div className="note note-info">
          <strong>View only</strong>
          <span>Only admins can change settings.</span>
        </div>
      )}
      {tab === "people" ? (
        <Team ws={ws} admin={admin} />
      ) : (
        <fieldset disabled={!admin} className="bare">
          {tab === "general" && (
            <>
              <WorkspacePicture ws={ws} />
              <General ws={ws} />
              {ws.my_role === "owner" && <Danger ws={ws} />}
            </>
          )}
          {tab === "connections" && (
            <>
              <GameTracking ws={ws} />
              <TrelloSection ws={ws} />
              <ApiSection ws={ws} />
            </>
          )}
          {tab === "plan" && (
            <>
              <PlanSection ws={ws} />
              <CustomBotSection ws={ws} />
              <FeatureRequestsSection ws={ws} />
            </>
          )}
        </fieldset>
      )}
    </div>
  );
}

function General({ ws }: { ws: WorkspaceSummary }) {
  const update = useUpdateWorkspace(ws.id);
  const [quotaMode, setQuotaMode] = useState<QuotaMode>(ws.quota_mode ?? "game");
  const [dirty, setDirty] = useState(false);
  const [formKey, setFormKey] = useState(0);
  return (
    <section className="card section-card">
      <div className="card-head">
        <div>
          <h2>General</h2>
          <p>Your workspace and its Roblox group.</p>
        </div>
      </div>
      <form
        id="ws-general"
        key={formKey}
        className="form"
        onInput={() => setDirty(true)}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const groupId = String(f.get("roblox_group_id"));
          update.mutate(
            {
              name: String(f.get("name")),
              description: String(f.get("description") || "") || null,
              min_staff_rank: Number(f.get("min_staff_rank")),
              quota_mode: quotaMode,
              quota_points: Math.round(Number(f.get("quota_points"))),
              ...(groupId && groupId !== ws.roblox_group_id ? { roblox_group_id: groupId } : {}),
            },
            { onSuccess: () => setDirty(false) },
          );
        }}
      >
        <div className="form-row">
          <Field label="Name">
            <input name="name" defaultValue={ws.name} required minLength={2} maxLength={60} />
          </Field>
          <Field
            label="Roblox group ID"
            hint={
              ws.roblox_group_name ??
              (ws.roblox_group_id ? undefined : "Not linked yet. One group per workspace.")
            }
          >
            <input
              name="roblox_group_id"
              defaultValue={ws.roblox_group_id ?? ""}
              inputMode="numeric"
              pattern="\d+"
              placeholder="12345678"
            />
          </Field>
        </div>
        <Field label="Description">
          <input name="description" defaultValue={ws.description ?? ""} maxLength={200} />
        </Field>
        <div className="form-row">
          <Field
            label="Lowest staff rank"
            hint="Group ranks at or above this number count as staff (1–254)."
          >
            <input
              name="min_staff_rank"
              type="number"
              min={1}
              max={254}
              defaultValue={ws.min_staff_rank}
              required
            />
          </Field>
          <Field label="Quota counts">
            <Select
              value={quotaMode}
              onChange={setQuotaMode}
              options={QUOTA_MODES}
              label="Quota counts"
            />
          </Field>
        </div>
        <Field
          label="Weekly quota (points)"
          hint={`A minute in game and a Discord message are worth ${POINTS_PER_MINUTE} points each. Messages count once a minute per person. ${(ws.quota_points ?? 0) > 0 ? `${formatPoints(ws.quota_points)} points is about ${formatMinutes(Math.round(ws.quota_points / POINTS_PER_MINUTE))} in game.` : "0 turns the quota off."}`}
        >
          <input
            name="quota_points"
            type="number"
            min={0}
            max={100000}
            step={1}
            defaultValue={ws.quota_points ?? 360}
            required
          />
        </Field>
        {update.error && <ErrorNote error={update.error} />}
      </form>
      <SaveBar
        dirty={dirty || quotaMode !== (ws.quota_mode ?? "game")}
        saving={update.isPending}
        form="ws-general"
        onDiscard={() => {
          setQuotaMode(ws.quota_mode ?? "game");
          setDirty(false);
          setFormKey((k) => k + 1);
        }}
      />
    </section>
  );
}

function CopyField({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="code-copy"
      aria-label={`Copy ${label}`}
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      <code>{value}</code> {done ? <Check size={14} /> : <Copy size={14} />}
    </button>
  );
}

function Team({ ws, admin }: { ws: WorkspaceSummary; admin: boolean }) {
  const { user } = useMantraAuth();
  const { name: myName } = useDisplayName();
  const memberName = (m: { user_id: string; display_name: string | null }) =>
    m.display_name ?? (m.user_id === user?.id ? myName : "Member");
  const load = useServerFn(listMembers);
  const setRole = useServerFn(setMemberRole);
  const rotate = useServerFn(rotateCode);
  const leave = useServerFn(leaveWorkspace);
  const navigate = useNavigate();
  const client = useQueryClient();
  const members = useQuery({
    queryKey: ["members", ws.id],
    queryFn: () => load({ data: { id: ws.id } }),
  });
  const change = useMutation({
    mutationFn: (v: { userId: string; role: "admin" | "manager" | "staff" | null }) =>
      setRole({ data: { id: ws.id, ...v } }),
    onSuccess: () => {
      toast.success("Role updated.");
      client.invalidateQueries({ queryKey: ["members", ws.id] });
      client.invalidateQueries({ queryKey: ["workspace", ws.id] });
    },
    onError: (e) => toast.error(e.message),
  });
  const newInvite = useMutation({
    mutationFn: () => rotate({ data: { id: ws.id, kind: "invite" } }),
    onSuccess: () => {
      toast.success("New invite code created. The old code no longer works.");
      client.invalidateQueries({ queryKey: ["workspace", ws.id] });
    },
    onError: (e) => toast.error(e.message),
  });
  const leaveRun = useMutation({
    mutationFn: () => leave({ data: { id: ws.id } }),
    onSuccess: () => {
      toast.success(`You left ${ws.name}.`);
      client.invalidateQueries({ queryKey: ["workspaces"] });
      void navigate({ to: "/dashboard" });
    },
    onError: (e) => toast.error(e.message),
  });
  const adminCount = (members.data ?? []).filter(
    (m) => m.role === "admin" || m.role === "owner",
  ).length;

  function changeRole(
    m: { user_id: string; display_name: string | null; role: string },
    next: "admin" | "manager" | "staff" | null,
  ) {
    const who = m.display_name ?? (m.user_id === user?.id ? myName : "this member");
    if (next === null) {
      void confirmed(`Remove ${who}?`, {
        body: "They lose access to the workspace. Their posts and records stay.",
        confirmLabel: "Remove",
        danger: true,
      }).then((ok) => ok && change.mutate({ userId: m.user_id, role: null }));
      return;
    }
    if (m.role === "admin" && next !== "admin") {
      if (adminCount <= 1) {
        toast.error("Keep at least one admin. Make someone else an admin first.");
        return;
      }
      void confirmed(`Make ${who} ${next}?`, {
        body: "They lose admin access to workspace settings, people and billing.",
        confirmLabel: "Change role",
      }).then((ok) => ok && change.mutate({ userId: m.user_id, role: next }));
      return;
    }
    change.mutate({ userId: m.user_id, role: next });
  }

  return (
    <section className="card section-card">
      <div className="card-head">
        <div>
          <h2>Team access</h2>
          <p>People who can open this dashboard. Share the invite code to add someone as staff.</p>
        </div>
      </div>
      {admin && (
        <>
          <div className="invite-row">
            <span className="muted">Invite code</span>
            {ws.invite_code ? (
              <CopyField value={ws.invite_code} label="invite code" />
            ) : (
              <span className="muted">None</span>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                if (!ws.invite_code) {
                  newInvite.mutate();
                  return;
                }
                void confirmed("Generate a new invite code?", {
                  body: "The old code stops working. Anyone who has not joined yet will need the new code.",
                  confirmLabel: "New code",
                }).then((ok) => ok && newInvite.mutate());
              }}
              disabled={newInvite.isPending}
            >
              <RefreshCw size={13} /> New code
            </button>
          </div>
          <InviteCodeEditor ws={ws} />
        </>
      )}
      {members.error ? (
        <ErrorNote error={members.error} />
      ) : (
        <div className="list">
          {members.data?.map((m) => (
            <div key={m.user_id} className="list-row">
              <Avatar name={memberName(m) ?? "?"} src={m.avatar_url} />
              <div className="list-grow">
                <strong>
                  {memberName(m)}
                  {m.user_id === user?.id ? " (you)" : ""}
                </strong>
                <small>
                  {m.role === "owner"
                    ? "Owner · full control, can delete the workspace"
                    : m.role === "admin"
                      ? "Admin · settings, people, bot and billing"
                      : m.role === "manager"
                        ? "Manager · sessions, leave, staff record and documents"
                        : "Staff · view, post on the wall, request leave"}
                </small>
              </div>
              {m.role === "owner" || m.user_id === user?.id || !admin ? (
                <span className="chip">{m.role}</span>
              ) : (
                <>
                  <select
                    aria-label={`Role for ${memberName(m)}`}
                    value={m.role}
                    disabled={change.isPending}
                    onChange={(e) =>
                      changeRole(m, e.target.value as "admin" | "manager" | "staff")
                    }
                  >
                    <option value="admin">admin</option>
                    <option value="manager">manager</option>
                    <option value="staff">staff</option>
                  </select>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Remove ${memberName(m)}`}
                    disabled={change.isPending}
                    onClick={() => changeRole(m, null)}
                  >
                    <Trash2 size={14} />
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      )}
      <p className="field-hint">
        Admins configure everything. Managers run sessions, notices, staff records and documents.
        Staff can view, post on the wall and request notices.
      </p>
      {ws.my_role !== "owner" && (
        <div className="leave-row">
          <div className="list-grow">
            <strong>Leave workspace</strong>
            <p className="muted">
              You lose access until an admin invites you again. Your posts and records stay.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={leaveRun.isPending}
            onClick={() =>
              void confirmed(`Leave ${ws.name}?`, {
                body: "You lose access to this workspace until someone invites you again.",
                confirmLabel: "Leave",
                danger: true,
              }).then((ok) => ok && leaveRun.mutate())
            }
          >
            <LogOut size={14} /> {leaveRun.isPending ? "Leaving…" : "Leave workspace"}
          </button>
        </div>
      )}
    </section>
  );
}

function GameTracking({ ws }: { ws: WorkspaceSummary }) {
  const rotate = useServerFn(rotateCode);
  const client = useQueryClient();
  const [key, setKey] = useState<string | null>(null);
  const gen = useMutation({
    mutationFn: () => rotate({ data: { id: ws.id, kind: "game_key" } }),
    onSuccess: ({ code }) => {
      setKey(code);
      client.invalidateQueries({ queryKey: ["workspace", ws.id] });
    },
    onError: (e) => toast.error(e.message),
  });
  const url = import.meta.env["VITE_SUPABASE_URL"] as string;
  const anon = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string;
  const config = `local CONFIG = {
\tGAME_KEY = "${key ?? "paste-your-game-key-here"}",
\tAPI_URL = "${url}/rest/v1/rpc/mantra_log_activity",
\tAPI_KEY = "${anon}",
\tGROUP_ID = ${ws.roblox_group_id ?? 0},
\tMIN_RANK = ${ws.min_staff_rank},
}`;
  return (
    <section className="card section-card" id="game">
      <div className="card-head">
        <div>
          <h2>Activity tracking</h2>
          <p>Logs how long staff spend in your Roblox game.</p>
        </div>
        <span className={`chip ${ws.game_key_hash ? "chip-active" : "chip-pending"}`}>
          {ws.game_key_hash ? "Key set" : "No key"}
        </span>
      </div>
      <ol className="connect-steps">
        <li>
          <span className="step-dot">1</span>
          <div>
            <strong>Generate a game key</strong>
            <p>It's shown once. Generating a new one stops the old key working.</p>
          </div>
          <button
            type="button"
            className="btn btn-light btn-sm"
            onClick={() =>
              void (
                ws.game_key_hash
                  ? confirmed("Replace the game key?", {
                      body: "Your game stops logging activity until you paste in the new key.",
                      confirmLabel: "Replace",
                    })
                  : Promise.resolve(true)
              ).then((ok) => ok && gen.mutate())
            }
            disabled={gen.isPending}
          >
            <KeyRound size={14} /> {ws.game_key_hash ? "Regenerate" : "Generate"}
          </button>
        </li>
        <li>
          <span className="step-dot">2</span>
          <div>
            <strong>Add the script to your game</strong>
            <p>
              Copy <code>roblox/MantraActivity.server.lua</code> into ServerScriptService, replace
              its CONFIG block with this one, and turn on <em>Allow HTTP Requests</em> in Game
              Settings → Security.
            </p>
          </div>
        </li>
      </ol>
      {key && (
        <div className="note note-warn">
          <strong>Copy your key now</strong>
          <span>It won't be shown again.</span>
        </div>
      )}
      <div className="code-block">
        <pre>{config}</pre>
        <CopyField value={config} label="config" />
      </div>
    </section>
  );
}

function Danger({ ws }: { ws: WorkspaceSummary }) {
  const remove = useServerFn(deleteWorkspace);
  const navigate = useNavigate();
  const client = useQueryClient();
  const run = useMutation({
    mutationFn: () => remove({ data: { id: ws.id } }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["workspaces"] });
      toast.success("Workspace deleted.");
      navigate({ to: "/dashboard" });
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <section className="card section-card danger">
      <div className="card-head">
        <div>
          <h2>Delete workspace</h2>
          <p>
            Permanently deletes all staff, activity, sessions and settings. Roles and channels the
            bot created in Discord are kept.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-danger btn-sm"
          disabled={run.isPending}
          onClick={() =>
            void asked(`Delete ${ws.name}?`, {
              body: `Everything in it is deleted for everyone, and it can't be undone. Type "${ws.name}" to confirm.`,
              confirmLabel: "Delete forever",
              danger: true,
              input: { match: ws.name },
            }).then((v) => v !== null && run.mutate())
          }
        >
          <Trash2 size={14} /> Delete
        </button>
      </div>
    </section>
  );
}
