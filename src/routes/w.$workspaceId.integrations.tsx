import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import {
  ArrowUpRight,
  BarChart3,
  Check,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Unlink,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { DiscordIcon, RobloxIcon } from "@/components/mantra/brand";
import { confirmed } from "@/components/mantra/blocks";
import { LinkedServers } from "@/components/mantra/linked-servers";
import {
  ErrorNote,
  Field,
  Modal,
  PageHeader,
  Spinner,
  formatMinutes,
  timeAgo,
} from "@/components/mantra/ui";
import { CustomBotSection } from "@/components/mantra/workspace-plan";
import { activitySummary } from "@/lib/mantra/api.functions";
import { getSiteSettings } from "@/lib/mantra/setup.functions";
import {
  getIntegrations,
  getReportSettings,
  linkRobloxGroup,
  newRobloxVerifyCode,
  removeRobloxApiKey,
  saveReportSettings,
  setRobloxApiKey,
  syncRobloxGroup,
  unlinkRobloxGroup,
  verifyRobloxGroup,
} from "@/lib/mantra/integrations.functions";
import { DISCORD_BOT_PERMISSIONS } from "@/lib/mantra/templates";
import { GlassCard, GlassButton } from "@/components/liquid-glass";
import { useWorkspace } from "@/lib/mantra/hooks";

export const Route = createFileRoute("/w/$workspaceId/integrations")({
  head: () => ({
    meta: [
      { title: "Mantra Integrations" },
      { name: "description", content: "Connect your Roblox group and Discord server." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Integrations,
});

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function inviteUrl(clientId: string | null) {
  if (!clientId) return null;
  const u = new URL("https://discord.com/oauth2/authorize");
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("scope", "bot applications.commands");
  u.searchParams.set("permissions", DISCORD_BOT_PERMISSIONS);
  return u.toString();
}

function CopyButton({
  value,
  className = "btn btn-ghost btn-sm",
}: {
  value: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        toast.success("Copied.");
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />} Copy
    </button>
  );
}

function Integrations() {
  const { workspaceId } = Route.useParams();
  const wsQ = useWorkspace(workspaceId);
  const ws = wsQ.data;
  const client = useQueryClient();

  const load = useServerFn(getIntegrations);
  const data = useQuery({
    queryKey: ["integrations", workspaceId],
    queryFn: () => load({ data: { id: workspaceId } }),
  });
  const refresh = () => {
    client.invalidateQueries({ queryKey: ["integrations", workspaceId] });
    client.invalidateQueries({ queryKey: ["workspace", workspaceId] });
    client.invalidateQueries({ queryKey: ["servers", workspaceId] });
  };

  if (wsQ.error) return <ErrorNote error={wsQ.error} />;
  if (!ws || data.isPending) return <Spinner label="Loading integrations" />;
  if (data.error) return <ErrorNote error={data.error} />;
  const d = data.data;
  if (!ws.my_perms.admin) {
    return (
      <div className="page">
        <PageHeader
          eyebrow={ws.name}
          title="Integrations"
          text="Connect your Roblox group and Discord server."
        />
        <GlassCard className="card rounded-[20px]">
          <p className="muted">Only workspace admins can see and change integrations.</p>
        </GlassCard>
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow={ws.name}
        title="Integrations"
        text="Connect your Roblox group and Discord server."
      />
      <RobloxGroupSection ws={ws} d={d} refresh={refresh} />
      <DiscordSection ws={ws} />
      <CustomBotSection ws={ws} />
      <ReportSection ws={ws} />
    </div>
  );
}

type GroupData = Awaited<ReturnType<typeof getIntegrations>>;

function RobloxGroupSection({
  ws,
  d,
  refresh,
}: {
  ws: NonNullable<ReturnType<typeof useWorkspace>["data"]>;
  d: GroupData;
  refresh: () => void;
}) {
  const g = d.group;
  const link = useServerFn(linkRobloxGroup);
  const verify = useServerFn(verifyRobloxGroup);
  const newCode = useServerFn(newRobloxVerifyCode);
  const sync = useServerFn(syncRobloxGroup);
  const unlink = useServerFn(unlinkRobloxGroup);
  const saveKey = useServerFn(setRobloxApiKey);
  const dropKey = useServerFn(removeRobloxApiKey);

  const [linkOpen, setLinkOpen] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  const [groupInput, setGroupInput] = useState("");
  const [apiKey, setApiKey] = useState("");

  const onDone = (msg: string) => {
    toast.success(msg);
    refresh();
  };
  const linkMut = useMutation({
    mutationFn: () => link({ data: { id: ws.id, group: groupInput } }),
    onSuccess: (r) => {
      setLinkOpen(false);
      setGroupInput("");
      onDone(`Linked ${r.name}. Now verify it.`);
    },
    onError: (e) => toast.error(e.message),
  });
  const verifyMut = useMutation({
    mutationFn: () => verify({ data: { id: ws.id } }),
    onSuccess: (r) => onDone(`Verified ${r.name}.`),
    onError: (e) => toast.error(e.message),
  });
  const codeMut = useMutation({
    mutationFn: () => newCode({ data: { id: ws.id } }),
    onSuccess: () => onDone("New code made."),
    onError: (e) => toast.error(e.message),
  });
  const syncMut = useMutation({
    mutationFn: () => sync({ data: { id: ws.id } }),
    onSuccess: (r) =>
      onDone(`Synced ${r.name}: ${r.memberCount.toLocaleString()} members, ${r.roles} ranks.`),
    onError: (e) => toast.error(e.message),
  });
  const unlinkMut = useMutation({
    mutationFn: () => unlink({ data: { id: ws.id } }),
    onSuccess: () => onDone("Roblox group unlinked."),
    onError: (e) => toast.error(e.message),
  });
  const keyMut = useMutation({
    mutationFn: () => saveKey({ data: { id: ws.id, apiKey } }),
    onSuccess: (r) => {
      setApiKey("");
      setKeyOpen(false);
      onDone(`API key saved (${r.hint}). Ranking is on.`);
    },
    onError: (e) => toast.error(e.message),
  });
  const dropKeyMut = useMutation({
    mutationFn: () => dropKey({ data: { id: ws.id } }),
    onSuccess: () => onDone("API key removed."),
    onError: (e) => toast.error(e.message),
  });

  const verified = !!g.verifiedAt;
  const live = d.live;

  return (
    <GlassCard className="card section-card rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>Roblox groups</h2>
          <p>
            Link the group this workspace runs. Verify it, then add an API key so Mantra can rank
            people.
          </p>
        </div>
        <GlassButton material="tinted" type="button" className="btn btn-light btn-sm" onClick={() => setLinkOpen(true)}>
          {g.id ? "Change group" : "Link group"}
        </GlassButton>
      </div>

      {!g.id ? (
        <div className="empty">
          <strong>No Roblox group linked</strong>
          <p>Link your group to see ranks and promote people.</p>
          <GlassButton material="clear" type="button" className="btn btn-dark btn-sm" onClick={() => setLinkOpen(true)}>
            Link group
          </GlassButton>
        </div>
      ) : (
        <>
          <div className="list-row">
            {(g.icon ?? live?.iconUrl) ? (
              <img className="ws-icon" src={g.icon ?? live?.iconUrl ?? ""} alt="" />
            ) : (
              <span className="ws-icon-fallback">
                <RobloxIcon size={18} />
              </span>
            )}
            <div className="list-grow">
              <div className="row wrap">
                <strong>{live?.name ?? g.name ?? `Group ${g.id}`}</strong>
                <span className="chip chip-active">Primary</span>
                <span className={`chip ${verified ? "chip-active" : "chip-pending"}`}>
                  {verified ? "Verified" : "Not verified"}
                </span>
                <span className={`chip ${g.hasApiKey ? "chip-active" : "chip-pending"}`}>
                  {g.hasApiKey ? "Ranking enabled" : "No API key"}
                </span>
              </div>
              <small>
                <a href={`https://www.roblox.com/groups/${g.id}`} target="_blank" rel="noreferrer">
                  Group {g.id} <ArrowUpRight size={11} />
                </a>
                {live ? (
                  <>
                    , owner {live.ownerName ?? "?"}, {live.memberCount.toLocaleString()} members,{" "}
                    {live.roles} ranks
                  </>
                ) : (
                  d.liveError && <>, {d.liveError}</>
                )}
                , synced {g.syncedAt ? timeAgo(g.syncedAt) : "never"}
              </small>
            </div>
          </div>

          {!verified && (
            <div className="note note-warn integration-verify">
              <strong>Verify that this is your group</strong>
              <span>
                Until it is verified, Mantra will not rank people or run Discord commands for it.
              </span>
              <ol className="connect-steps">
                <li>
                  <span className="step-dot">1</span>
                  <div>
                    <strong>Copy this code</strong>
                    <p>
                      <code className="verify-code">{g.verifyCode ?? "Press New code"}</code>
                    </p>
                  </div>
                  {g.verifyCode && <CopyButton value={g.verifyCode} />}
                </li>
                <li>
                  <span className="step-dot">2</span>
                  <div>
                    <strong>Paste it in your group description</strong>
                    <p>
                      On Roblox, open{" "}
                      <a
                        href={`https://www.roblox.com/groups/configure?id=${g.id}#!/info`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        your group's settings
                      </a>{" "}
                      and paste the code anywhere in the description. Save.
                    </p>
                  </div>
                </li>
                <li>
                  <span className="step-dot">3</span>
                  <div>
                    <strong>Come back and press Verify</strong>
                    <p>You can remove the code from the description afterwards.</p>
                  </div>
                </li>
              </ol>
              <div className="row wrap">
                <GlassButton material="clear"
                  type="button"
                  className="btn btn-dark btn-sm"
                  disabled={verifyMut.isPending}
                  onClick={() => verifyMut.mutate()}
                >
                  <ShieldCheck size={14} /> {verifyMut.isPending ? "Checking Roblox…" : "Verify"}
                </GlassButton>
                <GlassButton material="clear"
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={codeMut.isPending}
                  onClick={() => codeMut.mutate()}
                >
                  <RefreshCw size={14} /> New code
                </GlassButton>
              </div>
            </div>
          )}

          <div className="row wrap integration-actions">
            <GlassButton material="clear"
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setKeyOpen(true)}
            >
              <KeyRound size={14} /> {g.hasApiKey ? "Replace API key" : "Add API key"}
            </GlassButton>
            <GlassButton material="clear"
              type="button"
              className="btn btn-outline btn-sm"
              disabled={syncMut.isPending}
              onClick={() => syncMut.mutate()}
            >
              <RefreshCw size={14} /> {syncMut.isPending ? "Syncing…" : "Sync ranks"}
            </GlassButton>
            {g.hasApiKey && (
              <GlassButton material="clear"
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={dropKeyMut.isPending}
                onClick={() =>
                  void confirmed("Remove the API key?", {
                    body: "Ranking will stop working for this group.",
                    confirmLabel: "Remove key",
                  }).then((ok) => ok && dropKeyMut.mutate())
                }
              >
                Remove key
              </GlassButton>
            )}
            <GlassButton material="clear"
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() =>
                void confirmed("Unlink this Roblox group?", {
                  body: "Its verification and API key are deleted too. Staff, ranks and Discord roles stay as they are.",
                  confirmLabel: "Unlink",
                  danger: true,
                }).then((ok) => ok && unlinkMut.mutate())
              }
            >
              <Unlink size={14} /> Unlink
            </GlassButton>
          </div>

          {g.hasApiKey && (
            <p className="field-hint">
              API key saved on the server ({g.apiKeyHint ?? "hidden"}). It is never shown again.
            </p>
          )}

          <details className="integration-guide">
            <summary>How to get a Roblox API key for ranking</summary>
            <ol className="connect-steps">
              <li>
                <span className="step-dot">1</span>
                <div>
                  <strong>Open Roblox Open Cloud</strong>
                  <p>
                    Go to{" "}
                    <a
                      href="https://create.roblox.com/dashboard/credentials"
                      target="_blank"
                      rel="noreferrer"
                    >
                      create.roblox.com → Open Cloud → API Keys
                    </a>
                    . If your group owns it, switch to the group first.
                  </p>
                </div>
              </li>
              <li>
                <span className="step-dot">2</span>
                <div>
                  <strong>Create a key with group permissions</strong>
                  <p>
                    Under <b>Access permissions</b>, add <b>groups</b> and tick <b>group:read</b>{" "}
                    and <b>group:write</b>, then choose your group.
                  </p>
                </div>
              </li>
              <li>
                <span className="step-dot">3</span>
                <div>
                  <strong>Allow requests from the internet</strong>
                  <p>
                    Under Security, allow IP <code>0.0.0.0/0</code> (Mantra's servers don't have a
                    fixed IP).
                  </p>
                </div>
              </li>
              <li>
                <span className="step-dot">4</span>
                <div>
                  <strong>Paste the key here</strong>
                  <p>
                    The account that owns the key must be allowed to change ranks in the group.
                    Mantra checks the key with Roblox before saving it.
                  </p>
                </div>
              </li>
            </ol>
          </details>
        </>
      )}

      <Modal open={linkOpen} onClose={() => setLinkOpen(false)} title="Link Roblox group">
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            linkMut.mutate();
          }}
        >
          <Field
            label="Group ID or link"
            hint="For example 1234567 or https://www.roblox.com/groups/1234567/..."
          >
            <input
              value={groupInput}
              onChange={(e) => setGroupInput(e.target.value)}
              required
              autoFocus
            />
          </Field>
          {g.id && (
            <p className="field-hint">
              Linking a different group clears the current verification and API key.
            </p>
          )}
          {linkMut.error && <ErrorNote error={linkMut.error} />}
          <div className="form-actions">
            <GlassButton material="clear" type="submit" className="btn btn-dark" disabled={linkMut.isPending}>
              {linkMut.isPending ? "Checking with Roblox…" : "Link group"}
            </GlassButton>
          </div>
        </form>
      </Modal>

      <Modal open={keyOpen} onClose={() => setKeyOpen(false)} title="Roblox API key">
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            keyMut.mutate();
          }}
        >
          <p className="muted">
            Mantra checks the key with Roblox before saving it. Keys are stored encrypted on the
            server and never shown again.
          </p>
          <Field label="Open Cloud API key">
            <textarea
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              required
              minLength={20}
              rows={4}
              autoFocus
              style={{ fontFamily: "monospace" }}
            />
          </Field>
          {keyMut.error && <ErrorNote error={keyMut.error} />}
          <div className="form-actions">
            <GlassButton material="clear" type="submit" className="btn btn-dark" disabled={keyMut.isPending}>
              {keyMut.isPending ? "Checking with Roblox…" : "Check and save"}
            </GlassButton>
          </div>
        </form>
      </Modal>
    </GlassCard>
  );
}

function DiscordSection({ ws }: { ws: NonNullable<ReturnType<typeof useWorkspace>["data"]> }) {
  const loadSettings = useServerFn(getSiteSettings);
  const settings = useQuery({ queryKey: ["site-settings"], queryFn: () => loadSettings() });
  const url = inviteUrl(settings.data?.discordClientId ?? null);
  const [codeOpen, setCodeOpen] = useState(false);
  const command = `/setup code:${ws.link_code ?? "…"}`;
  return (
    <GlassCard className="card section-card rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>Discord servers</h2>
          <p>Add the Mantra bot, then run /setup in your server with the link code.</p>
        </div>
        <div className="row wrap">
          {url ? (
            <GlassButton asChild material="tinted" className="btn btn-light btn-sm"><a className="btn btn-light btn-sm" href={url} target="_blank" rel="noreferrer">
              <DiscordIcon size={14} /> Add Mantra <ArrowUpRight size={12} />
            </a></GlassButton>
          ) : (
            <span className="chip chip-pending">Bot invite not configured</span>
          )}
          <GlassButton material="clear" type="button" className="btn btn-dark btn-sm" onClick={() => setCodeOpen(true)}>
            Get link code
          </GlassButton>
        </div>
      </div>
      <div className="stack-sm">
        <span className={`chip ${ws.bot_connected_at ? "chip-active" : "chip-pending"}`}>
          {ws.bot_connected_at ? `Connected ${timeAgo(ws.bot_connected_at)}` : "Not connected"}
        </span>
        <LinkedServers ws={ws} admin />
      </div>
      <Modal
        open={codeOpen}
        onClose={() => setCodeOpen(false)}
        title="Link a Discord server"
        description="Run this command in any channel. You need the Manage Server permission."
      >
        <ol className="connect-steps">
          <li>
            <span className="step-dot">1</span>
            <div>
              <strong>Add the Mantra bot</strong>
              <p>Use the Add Mantra button if the bot is not in your server yet.</p>
            </div>
            {url && (
              <GlassButton asChild material="tinted" className="btn btn-light btn-sm"><a className="btn btn-light btn-sm" href={url} target="_blank" rel="noreferrer">
                <DiscordIcon size={14} /> Add Mantra
              </a></GlassButton>
            )}
          </li>
          <li>
            <span className="step-dot">2</span>
            <div>
              <strong>Run this command</strong>
              <p>
                Tick the <b>create_channels</b> option to let the bot make the channels for you.
                Keep the code private.
              </p>
            </div>
          </li>
        </ol>
        <div className="code-block">
          <pre>{command}</pre>
          <CopyButton value={command} className="code-copy" />
        </div>
        <p className="field-hint">Refresh the page after running the command.</p>
      </Modal>
    </GlassCard>
  );
}

type ReportData = Awaited<ReturnType<typeof getReportSettings>>;

function ReportSection({ ws }: { ws: NonNullable<ReturnType<typeof useWorkspace>["data"]> }) {
  const load = useServerFn(getReportSettings);
  const save = useServerFn(saveReportSettings);
  const loadActivity = useServerFn(activitySummary);
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["report-settings", ws.id],
    queryFn: () => load({ data: { id: ws.id } }),
  });
  const activity = useQuery({
    queryKey: ["activity", ws.id, 7],
    queryFn: () => loadActivity({ data: { id: ws.id, days: 7 } }),
    enabled: !!q.data?.allowed,
  });
  const [channelId, setChannelId] = useState<string | null>(null);
  const [weekday, setWeekday] = useState<number | null>(null);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  // Hooks run before the early returns below, so they're called the same way every render.
  const run = useMutation({
    mutationFn: (v: { enabled: boolean; channelId: string; weekday: number }) =>
      save({
        data: { id: ws.id, enabled: v.enabled, channelId: v.channelId || null, weekday: v.weekday },
      }),
    onSuccess: () => {
      toast.success("Report settings saved.");
      void client.invalidateQueries({ queryKey: ["report-settings", ws.id] });
    },
    onError: (e) => toast.error(e.message),
  });

  if (q.error) return <ErrorNote error={q.error} />;
  if (q.isPending) return <Spinner label="Loading reports" />;
  const d: ReportData = q.data;
  const cur = {
    enabled: enabled ?? d.report.enabled,
    channelId: channelId ?? d.report.channelId ?? "",
    weekday: weekday ?? d.report.weekday,
  };

  const a = activity.data;
  const top = (a?.people ?? []).slice(0, 5);
  const text = a
    ? [
        `Mantra weekly activity: ${ws.name}`,
        `Week ending ${new Date().toLocaleDateString()}`,
        `Time in game: ${formatMinutes(a.totalMinutes)}${a.mode !== "discord" ? "" : " (Discord only)"}`,
        `Messages: ${a.totalMessages.toLocaleString()}, Points: ${a.totalPoints.toLocaleString()}`,
        "",
        "Top activity:",
        ...top.map(
          (p, i) =>
            `${i + 1}. ${p.roblox_username}: ${p.points.toLocaleString()} points (${formatMinutes(p.minutes)}${p.messages ? `, ${p.messages.toLocaleString()} messages` : ""})`,
        ),
      ].join("\n")
    : "";

  return (
    <GlassCard className="card section-card rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>Activity reports {!d.allowed && <span className="chip chip-plan">Pro</span>}</h2>
          <p>A weekly summary of activity posted to a Discord channel.</p>
        </div>
        <span className={`chip ${d.report.enabled && d.allowed ? "chip-active" : "chip-pending"}`}>
          {d.report.enabled && d.allowed ? "On" : "Off"}
        </span>
      </div>

      {!d.allowed ? (
        <p className="muted">
          Weekly activity reports are part of Pro and Ultra. <Link to="/pricing">See plans</Link>.
        </p>
      ) : !d.ready ? (
        <div className="note note-warn">
          <strong>Database update pending</strong>
          <span>Apply docs/database.sql to turn on weekly reports.</span>
        </div>
      ) : (
        <>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              run.mutate(cur);
            }}
          >
            <label className="check">
              <input
                type="checkbox"
                checked={cur.enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              <span>
                <strong>Send a weekly report</strong>
              </span>
            </label>
            <div className="form-row">
              <Field label="Discord channel" hint="Where the report is posted.">
                <select
                  value={cur.channelId}
                  onChange={(e) => setChannelId(e.target.value)}
                  required={cur.enabled}
                >
                  <option value="">Pick a channel</option>
                  {ws.discord_channels
                    .filter((c) => c.type === undefined || c.type === 0)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        #{c.name}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Day" hint="The report goes out on this day each week (UTC).">
                <select value={cur.weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
                  {WEEKDAYS.map((day, i) => (
                    <option key={day} value={i}>
                      {day}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {run.error && <ErrorNote error={run.error} />}
            <div className="form-actions">
              <GlassButton material="clear" type="submit" className="btn btn-dark" disabled={run.isPending}>
                {run.isPending ? "Saving…" : "Save report settings"}
              </GlassButton>
            </div>
          </form>

          <div className="integration-preview">
            <div className="row wrap">
              <strong>
                <BarChart3 size={14} /> This week's preview
              </strong>
              {text && <CopyButton value={text} />}
            </div>
            {activity.isPending ? (
              <p className="muted">Loading activity…</p>
            ) : a ? (
              <div className="code-block">
                <pre>{text}</pre>
              </div>
            ) : (
              <p className="muted">No activity data yet.</p>
            )}
          </div>
        </>
      )}
    </GlassCard>
  );
}
