import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type ReactNode } from "react";
import { ArrowUpRight, Check, Copy, Link2, Plus, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Select } from "@/components/mantra/controls";
import { RankRoles } from "@/components/mantra/rank-roles";
import { DiscordIcon, RobloxIcon } from "@/components/mantra/brand";
import { ErrorNote, Field, PageHeader, Toggle, timeAgo } from "@/components/mantra/ui";
import { lookupRobloxGroup } from "@/lib/mantra/api.functions";
import { getSiteSettings } from "@/lib/mantra/setup.functions";
import {
  can,
  useDeleteRecord,
  useRecords,
  useSaveRecord,
  useUpdateWorkspace,
  useWorkspace,
} from "@/lib/mantra/hooks";
import { DISCORD_BOT_PERMISSIONS } from "@/lib/mantra/templates";
import type { BotJob, RoleBind, WorkspaceSummary } from "@/lib/mantra/types";
import { LinkedServers } from "@/components/mantra/linked-servers";

export const Route = createFileRoute("/w/$workspaceId/bot")({
  validateSearch: (search: Record<string, unknown>): { tab?: "members" | "channels" | "safety" } =>
    ["members", "channels", "safety"].includes(String(search["tab"]))
      ? { tab: search["tab"] as "members" | "channels" | "safety" }
      : {},
  component: BotPage,
});

function inviteUrl(clientId: string | null, guildId: string | null) {
  if (!clientId) return null;
  const u = new URL("https://discord.com/oauth2/authorize");
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("scope", "bot applications.commands");
  u.searchParams.set("permissions", DISCORD_BOT_PERMISSIONS);
  if (guildId) {
    u.searchParams.set("guild_id", guildId);
    u.searchParams.set("disable_guild_select", "true");
  }
  return u.toString();
}

type BotTab = "setup" | "members" | "channels" | "safety";
const BOT_TABS: { id: BotTab; label: string }[] = [
  { id: "setup", label: "Setup" },
  { id: "members", label: "Members & roles" },
  { id: "channels", label: "Channels" },
  { id: "safety", label: "Safety" },
];

function BotPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const tab: BotTab = Route.useSearch().tab ?? "setup";
  const navigate = Route.useNavigate();
  const go = (t: BotTab) =>
    void navigate({ search: t === "setup" ? {} : { tab: t }, replace: true });
  if (!ws) return null;
  const admin = can(ws.my_role, "admin");
  return (
    <div className="page">
      <PageHeader
        eyebrow="Discord bot"
        title="Your Discord server"
        text="Link your server, then work through the steps below. Everything here only changes your Discord server, nothing in your Roblox group."
      />
      {!admin && (
        <div className="note note-info">
          <strong>View only</strong>
          <span>Only admins can change bot settings.</span>
        </div>
      )}
      <div className="segmented bot-tabs" role="tablist">
        {BOT_TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? "is-active" : ""}
            onClick={() => go(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "setup" && (
        <>
          <SetupGuide ws={ws} go={go} />
          <Connection ws={ws} />
          {ws.bot_connected_at && (
            <Section
              title="Discord servers"
              text="Your main server, plus any department servers linked to this workspace."
            >
              <LinkedServers ws={ws} admin={admin} />
            </Section>
          )}
        </>
      )}
      <fieldset disabled={!admin} className="bare">
        {tab === "members" && (
          <>
            <Verification ws={ws} />
            <Section
              title="Rank roles"
              text="One Discord role for each rank in your Roblox group. Pick names and colours, and the bot creates the roles and gives everyone the right one."
            >
              <RankRoles ws={ws} />
            </Section>
            <RoleBinds ws={ws} />
            <MemberSync ws={ws} />
          </>
        )}
        {tab === "channels" && <Channels ws={ws} />}
        {tab === "safety" && (
          <>
            <ModerationCommands ws={ws} />
            <AltLock ws={ws} />
          </>
        )}
      </fieldset>
    </div>
  );
}

/** The steps to a working bot, with what's done already. Each one opens the right tab. */
function SetupGuide({ ws, go }: { ws: WorkspaceSummary; go: (t: BotTab) => void }) {
  const binds = useRecords<RoleBind>("role_binds", ws.id);
  const steps: { done: boolean; title: string; text: string; tab: BotTab; optional?: boolean }[] = [
    {
      done: !!ws.bot_connected_at,
      title: "Link your Discord server",
      text: "Invite the bot and run /setup with your code. The steps are just below.",
      tab: "setup",
    },
    {
      done: !!ws.verified_role_id,
      title: "Pick a verified role",
      text: "The role members get after they link their Roblox account with /verify.",
      tab: "members",
    },
    {
      done: (binds.data?.length ?? 0) > 0,
      title: "Give ranks their roles",
      text: "Create a role for each Roblox rank in one click, or bind roles you already have.",
      tab: "members",
    },
    {
      done: !!ws.log_channel_id,
      title: "Choose a log channel",
      text: "Where the bot writes down verifications and role changes.",
      tab: "channels",
    },
    {
      done: !!ws.moderation_commands_enabled || !!ws.alt_lock_enabled,
      title: "Decide on safety tools",
      text: "Moderation commands and the alt lock are off until you want them.",
      tab: "safety",
      optional: true,
    },
  ];
  const done = steps.filter((s) => s.done && !s.optional).length;
  const required = steps.filter((s) => !s.optional).length;
  return (
    <section className="card setup-guide">
      <div className="card-head">
        <div>
          <h2>{done === required ? "Your bot is set up" : "Set up your bot"}</h2>
          <p>
            {done} of {required} done
            {done === required ? ". You can change anything below whenever you like." : ""}
          </p>
        </div>
        <div className="progress">
          <i style={{ width: `${(done / required) * 100}%` }} />
        </div>
      </div>
      <ol className="guide-steps">
        {steps.map((s, i) => (
          <li key={s.title} className={s.done ? "is-done" : ""}>
            <button type="button" onClick={() => go(s.tab)}>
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
              {!s.done && <span className="guide-go">Open</span>}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Section({
  title,
  text,
  children,
  aside,
}: {
  title: string;
  text?: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section className="card section-card">
      <div className="card-head">
        <div>
          <h2>{title}</h2>
          {text && <p>{text}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Connection({ ws }: { ws: WorkspaceSummary }) {
  const [copied, setCopied] = useState(false);
  const loadSettings = useServerFn(getSiteSettings);
  const settings = useQuery({ queryKey: ["site-settings"], queryFn: () => loadSettings() });
  const url = inviteUrl(settings.data?.discordClientId ?? null, ws.discord_server_id);
  const connected = !!ws.bot_connected_at;
  const command = `/setup code:${ws.link_code ?? "…"}`;
  return (
    <Section
      title="Connection"
      aside={
        <span className={`chip ${connected ? "chip-active" : "chip-pending"}`}>
          {connected ? "Connected" : "Not connected"}
        </span>
      }
    >
      {connected ? (
        <div className="connected-guild">
          {ws.discord_guild_icon ? (
            <img src={ws.discord_guild_icon} alt="" />
          ) : (
            <span className="ws-icon-fallback">
              <DiscordIcon />
            </span>
          )}
          <div>
            <strong>{ws.discord_guild_name ?? "Discord server"}</strong>
            <small>
              Connected {timeAgo(ws.bot_connected_at!)} · {ws.discord_roles.length} roles ·{" "}
              {ws.discord_channels.length} channels
            </small>
          </div>
          <span className="link-chain">
            <DiscordIcon size={15} />
            <Link2 size={14} />
            <RobloxIcon size={15} />
          </span>
          <strong className="muted">{ws.roblox_group_name ?? `Group ${ws.roblox_group_id}`}</strong>
        </div>
      ) : (
        <ol className="connect-steps">
          <li>
            <span className="step-dot">1</span>
            <div>
              <strong>Invite Mantra to your server</strong>
              <p>You need the Manage Server permission.</p>
            </div>
            {url ? (
              <a className="btn btn-discord btn-sm" href={url} target="_blank" rel="noreferrer">
                <DiscordIcon size={15} /> Invite bot <ArrowUpRight size={13} />
              </a>
            ) : (
              <span
                className="chip chip-pending"
                title="A site admin needs to save the Discord application ID"
              >
                Bot client ID not configured
              </span>
            )}
          </li>
          <li>
            <span className="step-dot">2</span>
            <div>
              <strong>Run this command in your server</strong>
              <p>This links the server to this workspace. Keep the code private.</p>
            </div>
            <button
              className="code-copy"
              onClick={async () => {
                await navigator.clipboard.writeText(command);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              <code>{command}</code> {copied ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </li>
        </ol>
      )}
    </Section>
  );
}

const NONE = "__none__";

function RoleSelect({
  ws,
  value,
  onChange,
  label,
}: {
  ws: WorkspaceSummary;
  value: string | null;
  onChange: (v: string | null) => void;
  label: string;
}) {
  if (!ws.discord_roles.length)
    return (
      <input
        aria-label={label}
        placeholder="Role ID"
        defaultValue={value ?? ""}
        onBlur={(e) => onChange(e.target.value.trim() || null)}
      />
    );
  return (
    <div className="setting-select">
      <Select
        label={label}
        value={value ?? NONE}
        onChange={(v) => onChange(v === NONE ? null : v)}
        searchable
        options={[
          { value: NONE, label: "None" },
          ...ws.discord_roles.map((r) => ({
            value: r.id,
            label: `@${r.name}`,
            icon: (
              <span
                className="role-dot"
                style={{
                  background: r.color
                    ? `#${r.color.toString(16).padStart(6, "0")}`
                    : "var(--m-dim)",
                }}
              />
            ),
          })),
        ]}
      />
    </div>
  );
}

function ChannelSelect({
  ws,
  value,
  onChange,
  label,
}: {
  ws: WorkspaceSummary;
  value: string | null;
  onChange: (v: string | null) => void;
  label: string;
}) {
  if (!ws.discord_channels.length)
    return (
      <input
        aria-label={label}
        placeholder="Channel ID"
        defaultValue={value ?? ""}
        onBlur={(e) => onChange(e.target.value.trim() || null)}
      />
    );
  return (
    <div className="setting-select">
      <Select
        label={label}
        value={value ?? NONE}
        onChange={(v) => onChange(v === NONE ? null : v)}
        searchable
        options={[
          { value: NONE, label: "None" },
          ...ws.discord_channels.map((c) => ({ value: c.id, label: `#${c.name}` })),
        ]}
      />
    </div>
  );
}

function Verification({ ws }: { ws: WorkspaceSummary }) {
  const update = useUpdateWorkspace(ws.id);
  const queue = useSaveRecord("bot_jobs", ws.id);
  const set = (patch: Partial<WorkspaceSummary>) => update.mutate(patch);
  const [nick, setNick] = useState(ws.nickname_template);
  const saveNickname = () => {
    const value = nick.trim();
    if (!value || value === ws.nickname_template) return;
    update.mutate(
      { nickname_template: value },
      {
        onSuccess: () => {
          if (!ws.bot_connected_at) return;
          // Re-apply the new template to everyone in the server.
          queue.mutate(
            { values: { kind: "sync_all", payload: {} } },
            { onSuccess: () => toast.success("Nickname saved. The bot is renaming members now.") },
          );
        },
      },
    );
  };
  return (
    <Section
      title="Verification"
      text="Members run /verify to link their Roblox account. Pick the role they get, and how their nickname looks."
    >
      <div className="settings-list">
        <div className="setting">
          <div>
            <strong>Verification</strong>
            <p>Members run /verify to link their Roblox account.</p>
          </div>
          <Toggle
            label="Verification"
            checked={ws.verification_enabled}
            onChange={(v) => set({ verification_enabled: v })}
          />
        </div>
        <div className="setting">
          <div>
            <strong>Verified role</strong>
            <p>Given to everyone who verifies.</p>
          </div>
          <RoleSelect
            ws={ws}
            label="Verified role"
            value={ws.verified_role_id}
            onChange={(v) => set({ verified_role_id: v })}
          />
        </div>
        <div className="setting">
          <div>
            <strong>Unverified role</strong>
            <p>Given to new members until they verify.</p>
          </div>
          <RoleSelect
            ws={ws}
            label="Unverified role"
            value={ws.unverified_role_id}
            onChange={(v) => set({ unverified_role_id: v })}
          />
        </div>
        <div className="setting">
          <div>
            <strong>Rank role sync</strong>
            <p>Apply role binds automatically when members join or run /update.</p>
          </div>
          <Toggle
            label="Rank role sync"
            checked={ws.role_sync_enabled}
            onChange={(v) => set({ role_sync_enabled: v })}
          />
        </div>
        <div className="setting setting-stack">
          <div>
            <strong>Nickname template</strong>
            <p>
              Use {"{roblox-name}"}, {"{display-name}"}, {"{rank}"}, {"{discord-name}"}.
            </p>
          </div>
          <div className="nick-edit">
            <input
              value={nick}
              maxLength={60}
              onChange={(e) => setNick(e.target.value)}
              onBlur={saveNickname}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            <div className="nick-tags">
              {["{roblox-name}", "{display-name}", "{rank}", "{discord-name}"].map((t) => (
                <button
                  key={t}
                  type="button"
                  className="chip"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() =>
                    setNick((v) => (v + (v && !v.endsWith(" ") ? " " : "") + t).slice(0, 60))
                  }
                >
                  {t}
                </button>
              ))}
            </div>
            <small className="muted">
              Looks like:{" "}
              <strong>
                {nick
                  .replaceAll("{roblox-name}", "builderman")
                  .replaceAll("{display-name}", "Builder")
                  .replaceAll("{rank}", "Moderator")
                  .replaceAll("{discord-name}", "builder")
                  .slice(0, 32) || "empty"}
              </strong>
              . Saving renames everyone in the server.
            </small>
          </div>
        </div>
      </div>
    </Section>
  );
}

function Channels({ ws }: { ws: WorkspaceSummary }) {
  const update = useUpdateWorkspace(ws.id);
  const set = (patch: Partial<WorkspaceSummary>) => update.mutate(patch);
  return (
    <Section
      title="Channels & messages"
      text="Where the bot posts things in your server. Leave one empty and the bot just doesn't post that."
    >
      <div className="settings-list">
        <div className="setting">
          <div>
            <strong>Welcome message</strong>
            <p>Greets new members. {"{user}"} mentions them.</p>
          </div>
          <Toggle
            label="Welcome message"
            checked={ws.welcome_enabled}
            onChange={(v) => set({ welcome_enabled: v })}
          />
        </div>
        {ws.welcome_enabled && (
          <div className="setting setting-stack">
            <div className="form-row">
              <Field label="Channel">
                <ChannelSelect
                  ws={ws}
                  label="Welcome channel"
                  value={ws.welcome_channel_id}
                  onChange={(v) => set({ welcome_channel_id: v })}
                />
              </Field>
              <Field label="Message">
                <input
                  defaultValue={ws.welcome_message}
                  maxLength={500}
                  onBlur={(e) =>
                    e.target.value !== ws.welcome_message &&
                    e.target.value.trim() &&
                    set({ welcome_message: e.target.value })
                  }
                />
              </Field>
            </div>
          </div>
        )}
        <div className="setting">
          <div>
            <strong>Session announcements</strong>
            <p>Where the bot posts sessions you announce.</p>
          </div>
          <ChannelSelect
            ws={ws}
            label="Session channel"
            value={ws.session_channel_id}
            onChange={(v) => set({ session_channel_id: v })}
          />
        </div>
        <div className="setting">
          <div>
            <strong>Announcements</strong>
            <p>Where the bot posts announcements you choose to share in Discord.</p>
          </div>
          <ChannelSelect
            ws={ws}
            label="Announcement channel"
            value={ws.announce_channel_id}
            onChange={(v) => set({ announce_channel_id: v })}
          />
        </div>
        <div className="setting">
          <div>
            <strong>Log channel</strong>
            <p>Verifications and role changes are logged here.</p>
          </div>
          <ChannelSelect
            ws={ws}
            label="Log channel"
            value={ws.log_channel_id}
            onChange={(v) => set({ log_channel_id: v })}
          />
        </div>
      </div>
    </Section>
  );
}

function RoleBinds({ ws }: { ws: WorkspaceSummary }) {
  const binds = useRecords<RoleBind>("role_binds", ws.id);
  const save = useSaveRecord("role_binds", ws.id, "Bind added.");
  const remove = useDeleteRecord("role_binds", ws.id);
  const lookup = useServerFn(lookupRobloxGroup);
  const group = useQuery({
    queryKey: ["group", ws.roblox_group_id],
    queryFn: () => lookup({ data: { groupId: ws.roblox_group_id! } }),
    enabled: !!ws.roblox_group_id,
    staleTime: 600000,
  });
  const ranks = group.data?.roles.filter((r) => r.rank > 0) ?? [];
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const [role, setRole] = useState("");
  const rankName = (n: number) => ranks.find((r) => r.rank === n)?.name ?? `Rank ${n}`;

  return (
    <Section
      title="Role binds"
      text="Roblox group ranks that give a Discord role. Like Bloxlink binds."
    >
      {binds.error ? (
        <ErrorNote error={binds.error} />
      ) : (
        <div className="list">
          {binds.data?.map((b) => (
            <div key={b.id} className="list-row bind-item">
              <span className="bind-side">
                <RobloxIcon size={13} />{" "}
                {b.min_rank === b.max_rank
                  ? rankName(b.min_rank)
                  : `${rankName(b.min_rank)} → ${rankName(b.max_rank)}`}
              </span>
              <span className="bind-line">
                <i />
              </span>
              <span className="bind-side bind-discord">
                <DiscordIcon size={13} /> @{b.discord_role_name ?? b.discord_role_id}
              </span>
              <button
                className="icon-btn"
                aria-label="Remove bind"
                onClick={() => remove.mutate(b.id)}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {binds.data?.length === 0 && <p className="muted">No binds yet.</p>}
        </div>
      )}
      <form
        className="bind-form"
        onSubmit={(e) => {
          e.preventDefault();
          const lo = Number(min);
          const hi = Number(max || min);
          const r = ws.discord_roles.find((x) => x.id === role);
          save.mutate(
            {
              values: {
                min_rank: Math.min(lo, hi),
                max_rank: Math.max(lo, hi),
                discord_role_id: role,
                discord_role_name: r?.name ?? null,
              },
            },
            {
              onSuccess: () => {
                setMin("");
                setMax("");
                setRole("");
              },
            },
          );
        }}
      >
        <select
          aria-label="From rank"
          value={min}
          onChange={(e) => setMin(e.target.value)}
          required
        >
          <option value="">From rank…</option>
          {ranks.map((r) => (
            <option key={r.id} value={r.rank}>
              {r.rank} · {r.name}
            </option>
          ))}
        </select>
        <select aria-label="To rank" value={max} onChange={(e) => setMax(e.target.value)}>
          <option value="">…to (same)</option>
          {ranks.map((r) => (
            <option key={r.id} value={r.rank}>
              {r.rank} · {r.name}
            </option>
          ))}
        </select>
        {ws.discord_roles.length ? (
          <select
            aria-label="Discord role"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            required
          >
            <option value="">Discord role…</option>
            {ws.discord_roles.map((r) => (
              <option key={r.id} value={r.id}>
                @{r.name}
              </option>
            ))}
          </select>
        ) : (
          <input
            aria-label="Discord role ID"
            placeholder="Discord role ID"
            value={role}
            onChange={(e) => setRole(e.target.value.replace(/\D/g, ""))}
            required
          />
        )}
        <button className="btn btn-light btn-sm" disabled={save.isPending}>
          <Plus size={14} /> Add bind
        </button>
      </form>
    </Section>
  );
}

function ModerationCommands({ ws }: { ws: WorkspaceSummary }) {
  const update = useUpdateWorkspace(ws.id);
  const queue = useSaveRecord("bot_jobs", ws.id);
  return (
    <Section
      title="Moderation commands"
      text="/warn, /timeout, /kick, /ban, /unban and /history. They're off until you switch them on, and they only appear in your server."
      aside={
        <Toggle
          label="Moderation commands"
          checked={!!ws.moderation_commands_enabled}
          onChange={(v) =>
            update.mutate(
              { moderation_commands_enabled: v },
              {
                onSuccess: () =>
                  ws.bot_connected_at &&
                  queue.mutate({ values: { kind: "refresh_guild", payload: {} } }),
              },
            )
          }
        />
      }
    >
      <p className="muted">
        {ws.moderation_commands_enabled
          ? "On. Discord can take a minute to show the commands after you change this."
          : "Off. Use another bot for moderation, or switch this on to log cases in Mantra."}
      </p>
    </Section>
  );
}

function MemberSync({ ws }: { ws: WorkspaceSummary }) {
  const jobs = useRecords<BotJob>("bot_jobs", ws.id, { refetchInterval: 5000 });
  const queue = useSaveRecord("bot_jobs", ws.id);
  const running = jobs.data?.some((j) => j.status === "pending" || j.status === "running");
  return (
    <Section
      title="Member sync"
      text="Re-checks every member of your server: verified role, rank binds and nickname. Use it after changing binds."
      aside={
        <button
          className="btn btn-outline btn-sm"
          disabled={!ws.bot_connected_at || queue.isPending || running}
          title={ws.bot_connected_at ? undefined : "Connect the bot first"}
          onClick={() =>
            queue.mutate(
              { values: { kind: "sync_all", payload: {} } },
              { onSuccess: () => toast.success("The bot is syncing your members.") },
            )
          }
        >
          <RefreshCw size={14} className={running ? "spin" : ""} />{" "}
          {running ? "Syncing…" : "Sync all members"}
        </button>
      }
    >
      {jobs.data?.length ? (
        <div className="jobs">
          {jobs.data.slice(0, 5).map((j) => (
            <div key={j.id} className="job">
              <span className={`job-dot job-${j.status}`} />
              <span>{j.kind.replace("_", " ")}</span>
              <span className="muted grow">{j.result ?? j.status}</span>
              <small className="muted">{timeAgo(j.created_at)}</small>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">No syncs yet.</p>
      )}
    </Section>
  );
}

function AltLock({ ws }: { ws: WorkspaceSummary }) {
  const update = useUpdateWorkspace(ws.id);
  const set = (patch: Partial<WorkspaceSummary>) => update.mutate(patch);
  return (
    <Section
      title="Alt lock"
      text="Checks everyone who joins your server and stops new or throwaway accounts."
      aside={
        <Toggle
          label="Alt lock"
          checked={ws.alt_lock_enabled}
          onChange={(v) => set({ alt_lock_enabled: v })}
        />
      }
    >
      <div className={`settings-list ${ws.alt_lock_enabled ? "" : "is-dim"}`}>
        <div className="setting">
          <div>
            <strong>Minimum Discord account age</strong>
            <p>Days since the Discord account was made. 0 turns this check off.</p>
          </div>
          <input
            type="number"
            min={0}
            max={3650}
            defaultValue={ws.alt_min_discord_days}
            onBlur={(e) =>
              Number(e.target.value) !== ws.alt_min_discord_days &&
              set({ alt_min_discord_days: Number(e.target.value) })
            }
          />
        </div>
        <div className="setting">
          <div>
            <strong>Minimum Roblox account age</strong>
            <p>Days since the linked Roblox account was made. Only checked for verified members.</p>
          </div>
          <input
            type="number"
            min={0}
            max={3650}
            defaultValue={ws.alt_min_roblox_days}
            onBlur={(e) =>
              Number(e.target.value) !== ws.alt_min_roblox_days &&
              set({ alt_min_roblox_days: Number(e.target.value) })
            }
          />
        </div>
        <div className="setting">
          <div>
            <strong>Must be verified</strong>
            <p>Only let people in who have already linked a Roblox account with Mantra.</p>
          </div>
          <Toggle
            label="Must be verified"
            checked={ws.alt_require_verified}
            onChange={(v) => set({ alt_require_verified: v })}
          />
        </div>
        <div className="setting">
          <div>
            <strong>What happens to them</strong>
            <p>Kick sends them a DM with the reason. Hold gives them a role you lock down.</p>
          </div>
          <select
            aria-label="Alt lock action"
            value={ws.alt_action}
            onChange={(e) => set({ alt_action: e.target.value as "kick" })}
          >
            <option value="kick">Kick them</option>
            <option value="quarantine">Hold them with a role</option>
          </select>
        </div>
        {ws.alt_action === "quarantine" && (
          <div className="setting">
            <div>
              <strong>Hold role</strong>
              <p>Set this role up so it can't see your channels.</p>
            </div>
            <RoleSelect
              ws={ws}
              label="Hold role"
              value={ws.alt_quarantine_role_id}
              onChange={(v) => set({ alt_quarantine_role_id: v })}
            />
          </div>
        )}
      </div>
    </Section>
  );
}
