import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import {
  Check,
  Copy,
  Gamepad2,
  KeyRound,
  Layers,
  LogOut,
  MessageSquare,
  RefreshCw,
  Trash2,
  Trophy,
} from "lucide-react";
import { toast } from "@/lib/toast";
import {
  ApiSection,
  CustomBotSection,
  FeatureRequestsSection,
  PlanSection,
} from "@/components/mantra/workspace-plan";
import { ErrorNote, Field, formatMinutes, PageHeader } from "@/components/mantra/ui";
import { InviteCard, MembersList, RanksAccess } from "@/components/mantra/access-settings";
import { SessionTypesEditor } from "@/components/mantra/session-types";
import { MusicCornerSettings } from "@/components/mantra/music-corner";
import { deleteWorkspace, rotateCode } from "@/lib/mantra/api.functions";
import { leaveWorkspace } from "@/lib/mantra/workspace.functions";
import { useUpdateWorkspace, useWorkspace } from "@/lib/mantra/hooks";
import type { QuotaMode, WorkspaceSummary } from "@/lib/mantra/types";
import {
  formatPoints,
  POINTS_PER_MESSAGE,
  POINTS_PER_MINUTE,
  QUOTA_MODES,
} from "@/lib/mantra/points";
import { confirmed, asked } from "@/components/mantra/blocks";
import { SaveBar } from "@/components/mantra/blocks";
import { WorkspacePicture } from "@/components/mantra/workspace-picture";
import { GlassCard, GlassButton } from "@/components/liquid-glass";
import { TrelloSection } from "@/components/mantra/trello-section";

type SettingsTab = "start" | "general" | "access" | "sessions" | "connections" | "plan";
// Each tab is its own page in the Admin portal menu, so the page header says what it is
// and what it's for. The sidebar is the only menu: no second row of tabs here.
const SETTINGS_TABS: { id: SettingsTab; label: string; text: string }[] = [
  {
    id: "start",
    label: "Start here",
    text: "The few things to set up so your workspace works. Tick them off in any order: each step opens the right page.",
  },
  {
    id: "general",
    label: "Workspace basics",
    text: "The basics: your workspace's name and picture, which Roblox group it belongs to, the weekly activity goal and the Music Corner.",
  },
  {
    id: "access",
    label: "Who can do what",
    text: "Who can join and what they can do. Share an invite, then decide per Roblox rank whether it gets in and which permissions it has.",
  },
  {
    id: "sessions",
    label: "Session types",
    text: "The kinds of sessions you run, like trainings and shifts, and the co-host and helper slots on each.",
  },
  {
    id: "connections",
    label: "Connections",
    text: "Hook up other things: track time in your Roblox game, send cards to Trello, or use the API from your own tools.",
  },
  {
    id: "plan",
    label: "Plan",
    text: "What your plan includes, how much of it you're using, and how to get more.",
  },
];

export const Route = createFileRoute("/w/$workspaceId/settings")({
  head: () => ({ meta: [{ title: "Mantra Settings" }, { name: "robots", content: "noindex" }] }),
  validateSearch: (search: Record<string, unknown>): { tab?: SettingsTab } =>
    ["start", "access", "sessions", "connections", "plan"].includes(String(search["tab"]))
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
  const admin = ws.my_perms.admin;
  const current = SETTINGS_TABS.find((t) => t.id === tab) ?? SETTINGS_TABS[1]!;
  const open = (t: SettingsTab) =>
    void navigate({ search: t === "general" ? {} : { tab: t as Exclude<SettingsTab, "general"> } });
  return (
    <div className="page">
      <PageHeader eyebrow="Admin portal" title={current.label} text={current.text} />
      {!admin && (
        <div className="note note-info">
          <strong>View only</strong>
          <span>Only admins can change settings.</span>
        </div>
      )}
      <fieldset disabled={!admin} className="bare">
        {tab === "start" && <StartHere ws={ws} open={open} />}
        {tab === "general" && (
          <>
            <WorkspacePicture ws={ws} />
            <General ws={ws} />
            <MusicCornerSettings ws={ws} />
            {ws.my_role === "owner" && <Danger ws={ws} />}
          </>
        )}
        {tab === "access" && (
          <>
            <InviteCard ws={ws} />
            <RanksAccess ws={ws} />
            <MembersList ws={ws} />
          </>
        )}
        {tab === "sessions" && <SessionTypesEditor ws={ws} />}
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
      {tab === "access" && ws.my_role !== "owner" && <LeaveWorkspace ws={ws} />}
    </div>
  );
}

const QUOTA_PRESETS = [0, 120, 240, 360, 540, 720];
const QUOTA_MODE_ICONS = {
  game: Gamepad2,
  discord: MessageSquare,
  both: Layers,
} as const;

function General({ ws }: { ws: WorkspaceSummary }) {
  const update = useUpdateWorkspace(ws.id);
  const [quotaMode, setQuotaMode] = useState<QuotaMode>(ws.quota_mode ?? "game");
  const [quotaPoints, setQuotaPoints] = useState(ws.quota_points ?? 0);
  const [dirty, setDirty] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const goal = Math.max(0, Math.round(Number(quotaPoints) || 0));
  const showGame = quotaMode !== "discord";
  const showMessages = quotaMode !== "game";
  const goalMinutes = Math.round(goal / POINTS_PER_MINUTE);
  const goalMessages = Math.round(goal / POINTS_PER_MESSAGE);
  return (
    <GlassCard className="card section-card rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>About this workspace</h2>
          <p>What people see, and the Roblox group it's for.</p>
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
        <Field label="Description" hint="A line about your group, shown on the home page.">
          <input name="description" defaultValue={ws.description ?? ""} maxLength={200} />
        </Field>
        <h3 className="form-subhead">Activity</h3>
        <Field
          label="Lowest staff rank"
          hint="People at this Roblox rank number or above show up on the Staff page and are tracked in game (1 to 254)."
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

        <div className="quota-settings">
          <div className="quota-settings-head">
            <div className="quota-settings-title">
              <span className="quota-settings-icon">
                <Trophy size={17} />
              </span>
              <div>
                <strong>Weekly quota</strong>
                <p>
                  How many points each staff member should earn each week. Set it to 0 to turn
                  the goal off.
                </p>
              </div>
            </div>
            <span className={`quota-status ${goal > 0 ? "" : "is-off"}`}>
              {goal > 0 ? `${formatPoints(goal)} pts / week` : "Off"}
            </span>
          </div>

          <div className="quota-mode-grid" role="radiogroup" aria-label="What counts towards the quota">
            {QUOTA_MODES.map((m) => {
              const Icon = QUOTA_MODE_ICONS[m.value];
              const on = quotaMode === m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={`quota-mode ${on ? "is-active" : ""}`}
                  onClick={() => {
                    setQuotaMode(m.value);
                    setDirty(true);
                  }}
                >
                  <span className="quota-mode-icon">
                    <Icon size={16} />
                  </span>
                  <span>
                    <strong>{m.label}</strong>
                    <small>{m.hint}</small>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="quota-goal-row">
            <Field label="Weekly goal, in points" hint="Set to 0 to turn the weekly goal off.">
              <input
                name="quota_points"
                type="number"
                min={0}
                max={100000}
                step={1}
                required
                value={quotaPoints}
                onChange={(e) => {
                  const v = e.target.value === "" ? 0 : Number(e.target.value);
                  setQuotaPoints(Number.isFinite(v) ? v : 0);
                  setDirty(true);
                }}
              />
            </Field>
            <div className="quota-presets">
              <span className="field-label">Quick pick</span>
              <div className="quota-preset-row" role="group" aria-label="Quick goals">
                {QUOTA_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={`quota-preset ${goal === p ? "is-active" : ""}`}
                    aria-pressed={goal === p}
                    onClick={() => {
                      setQuotaPoints(p);
                      setDirty(true);
                    }}
                  >
                    {p === 0 ? "Off" : formatPoints(p)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {goal > 0 ? (
            <div className="quota-preview">
              <div className="quota-preview-items">
                {showGame && (
                  <span className="quota-preview-item">
                    <Gamepad2 size={15} />
                    <strong>{formatMinutes(goalMinutes)}</strong> in game
                  </span>
                )}
                {showGame && showMessages && <span className="quota-preview-or">or</span>}
                {showMessages && (
                  <span className="quota-preview-item">
                    <MessageSquare size={15} />
                    <strong>{formatPoints(goalMessages)}</strong> messages
                  </span>
                )}
              </div>
              <p>
                A minute in game and a counted Discord message are worth {POINTS_PER_MINUTE}{" "}
                points each. Messages count once a minute per person. So {formatPoints(goal)}{" "}
                points is about {formatMinutes(goalMinutes)} in game, or {formatPoints(goalMessages)}{" "}
                messages.
              </p>
            </div>
          ) : (
            <p className="quota-preview-off">
              The weekly quota is off. Staff still earn points, but nobody is marked below a goal.
            </p>
          )}
        </div>
        {update.error && <ErrorNote error={update.error} />}
      </form>
      <SaveBar
        dirty={
          dirty ||
          quotaMode !== (ws.quota_mode ?? "game") ||
          quotaPoints !== (ws.quota_points ?? 0)
        }
        saving={update.isPending}
        form="ws-general"
        onDiscard={() => {
          setQuotaMode(ws.quota_mode ?? "game");
          setQuotaPoints(ws.quota_points ?? 0);
          setDirty(false);
          setFormKey((k) => k + 1);
        }}
      />
    </GlassCard>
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

/** Anyone but the owner can leave. Shown outside the admin-only fieldset. */
function LeaveWorkspace({ ws }: { ws: WorkspaceSummary }) {
  const leave = useServerFn(leaveWorkspace);
  const navigate = useNavigate();
  const client = useQueryClient();
  const leaveRun = useMutation({
    mutationFn: () => leave({ data: { id: ws.id } }),
    onSuccess: () => {
      toast.success(`You left ${ws.name}.`);
      void client.invalidateQueries({ queryKey: ["workspaces"] });
      void navigate({ to: "/dashboard" });
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <GlassCard className="card section-card rounded-[20px]">
      <div className="leave-row">
        <div className="list-grow">
          <strong>Leave workspace</strong>
          <p className="muted">
            You lose access until you use the invite again. Your posts and records stay.
          </p>
        </div>
        <GlassButton material="clear"
          type="button"
          className="btn btn-outline btn-sm"
          disabled={leaveRun.isPending}
          onClick={() =>
            void confirmed(`Leave ${ws.name}?`, {
              body: "You lose access to this workspace until you join again.",
              confirmLabel: "Leave",
              danger: true,
            }).then((ok) => ok && leaveRun.mutate())
          }
        >
          <LogOut size={14} /> {leaveRun.isPending ? "Leaving…" : "Leave workspace"}
        </GlassButton>
      </div>
    </GlassCard>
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
    <GlassCard className="card section-card rounded-[20px]" id="game">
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
          <GlassButton material="tinted"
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
          </GlassButton>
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
    </GlassCard>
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
    <GlassCard className="card section-card danger rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>Delete workspace</h2>
          <p>
            Permanently deletes all staff, activity, sessions and settings. Roles and channels the
            bot created in Discord are kept.
          </p>
        </div>
        <GlassButton material="tinted"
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
        </GlassButton>
      </div>
    </GlassCard>
  );
}

/** Admin portal front page: what's set up, what isn't, and a button to the page for each. */
function StartHere({ ws, open }: { ws: WorkspaceSummary; open: (t: SettingsTab) => void }) {
  const navigate = useNavigate();
  const toBot = () => void navigate({ to: "/w/$workspaceId/bot", params: { workspaceId: ws.id } });
  const steps: {
    done: boolean;
    title: string;
    text: string;
    go: () => void;
    optional?: boolean;
  }[] = [
    {
      done: !!ws.roblox_group_id,
      title: "Link your Roblox group",
      text: "Mantra reads ranks and members from it. Set it in Workspace basics.",
      go: () => open("general"),
    },
    {
      done: Object.keys(ws.rank_access ?? {}).length > 0,
      title: "Decide what each rank can do",
      text: "Pick which Roblox ranks can join, and what each one can see and change.",
      go: () => open("access"),
    },
    {
      done: (ws.activity_quota_minutes ?? 0) > 0 || (ws.quota_points ?? 0) > 0,
      title: "Set a weekly activity goal",
      text: "How much staff should be active each week. Mantra counts it for you.",
      go: () => open("general"),
    },
    {
      done: (ws.session_types?.length ?? 0) > 0,
      title: "Add your session types",
      text: "Trainings, shifts and the like, with their co-host and helper slots.",
      go: () => open("sessions"),
    },
    {
      done: !!ws.bot_connected_at,
      title: "Connect the Discord bot",
      text: "Verification, rank roles and moderation in your Discord server.",
      go: toBot,
    },
    {
      done: !!ws.game_key_hash,
      title: "Track time in your game",
      text: "Add the Mantra script to your Roblox game so activity counts itself.",
      go: () => open("connections"),
      optional: true,
    },
  ];
  const required = steps.filter((s) => !s.optional);
  const done = required.filter((s) => s.done).length;
  const all = done === required.length;
  return (
    <GlassCard className="card setup-guide rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>{all ? "Your workspace is set up" : "Set up your workspace"}</h2>
          <p>
            {done} of {required.length} done
            {all ? ". Change anything from the menu whenever you like." : ""}
          </p>
        </div>
        <div className="progress">
          <i style={{ width: `${(done / required.length) * 100}%` }} />
        </div>
      </div>
      <ol className="guide-steps">
        {steps.map((s, i) => (
          <li key={s.title} className={s.done ? "is-done" : ""}>
            <button type="button" onClick={s.go}>
              <span className="guide-num">
                {s.done ? <Check size={14} strokeWidth={3} /> : i + 1}
              </span>
              <span className="list-grow">
                <strong>
                  {s.title}
                  {s.optional && <em> optional</em>}
                </strong>
                <small>{s.text}</small>
              </span>
              <span className="guide-go">{s.done ? "Change" : "Open"}</span>
            </button>
          </li>
        ))}
      </ol>
    </GlassCard>
  );
}
