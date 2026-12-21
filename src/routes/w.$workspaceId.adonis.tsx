import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Search, Terminal, X } from "lucide-react";
import pluginSource from "../../roblox/Server-MantraAdonis.lua?raw";
import { Empty, ErrorNote, PageHeader, Spinner, Toggle, timeAgo } from "@/components/mantra/ui";
import { Select } from "@/components/mantra/controls";
import { SaveBar } from "@/components/mantra/blocks";
import { lookupRobloxGroup } from "@/lib/mantra/api.functions";
import { listAdonisLogs } from "@/lib/mantra/workspace.functions";
import { usePlanFor, useUpdateWorkspace, useWorkspace } from "@/lib/mantra/hooks";
import type { AdonisLog, WorkspaceSummary } from "@/lib/mantra/types";
import { GlassButton, GlassCard } from "@/components/liquid-glass";

// Adonis (the Roblox admin system) commands from the game, logged to the workspace and Discord.

export const Route = createFileRoute("/w/$workspaceId/adonis")({
  head: () => ({
    meta: [{ title: "Mantra In-game log" }, { name: "robots", content: "noindex" }],
  }),
  component: AdonisPage,
});

/** Common Adonis commands, offered as quick picks for the filter. */
const COMMON = [
  "kick",
  "ban",
  "unban",
  "tempban",
  "warn",
  "mute",
  "unmute",
  "kill",
  "jail",
  "unjail",
  "tp",
  "bring",
  "to",
  "fly",
  "god",
  "shutdown",
  "m",
  "h",
];

function AdonisPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  if (!ws) return null;
  const allowed = ws.my_perms.moderation;
  return (
    <div className="page">
      <PageHeader
        eyebrow="Safety"
        title="In-game log"
        text="Every Adonis admin command used in your Roblox game, with who used it and on whom. Pick which ones are posted to Discord."
      />
      {!allowed ? (
        <div className="note note-info">
          <strong>Not for your rank</strong>
          <span>People with the Moderation cases permission can see in-game commands.</span>
        </div>
      ) : (
        <>
          <Setup ws={ws} />
          <Filters ws={ws} />
          <ReviewSettings ws={ws} />
          <Logs ws={ws} />
        </>
      )}
    </div>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <GlassButton material="clear"
      type="button"
      className="btn btn-outline btn-sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check size={14} /> : <Copy size={14} />} {done ? "Copied" : label}
    </GlassButton>
  );
}

function Setup({ ws }: { ws: WorkspaceSummary }) {
  const url = import.meta.env["VITE_SUPABASE_URL"] as string;
  const anon = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string;
  const config = `local CONFIG = {
\tGAME_KEY = "paste-your-game-key-here",
\tAPI_URL = "${url}/rest/v1/rpc/mantra_log_adonis",
\tAPI_KEY = "${anon}",
\tGROUP_ID = ${ws.roblox_group_id ?? 0},
}`;
  const plugin = pluginSource.replace(/local CONFIG = \{[\s\S]*?\n\}/, config);
  const done = !!ws.game_key_hash;
  return (
    <GlassCard className="card section-card rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>Setup</h2>
          <p>About two minutes, once. Works with the Adonis you already have in your game.</p>
        </div>
        <span className={`chip ${ws.adonis_enabled ? "chip-active" : "chip-pending"}`}>
          {ws.adonis_enabled ? "Logging on" : "Logging off"}
        </span>
      </div>
      <ol className="connect-steps">
        <li>
          <span className="step-dot">1</span>
          <div>
            <strong>Have a game key</strong>
            <p>
              {done
                ? "You already have one. Use the same key as your activity script."
                : "Make one in Settings → Connections. It's shown once, so keep it somewhere safe."}
            </p>
          </div>
          {!done && (
            <GlassButton asChild material="tinted" className="btn btn-light btn-sm"><Link
              to="/w/$workspaceId/settings"
              params={{ workspaceId: ws.id }}
              search={{ tab: "connections" }}
              className="btn btn-light btn-sm"
            >
              Get a key
            </Link></GlassButton>
          )}
        </li>
        <li>
          <span className="step-dot">2</span>
          <div>
            <strong>Add the Mantra plugin to Adonis</strong>
            <p>
              In Roblox Studio open <code>Adonis_Loader → Config → Plugins</code>, add a
              ModuleScript named <code>Server-MantraAdonis</code> and paste the plugin in. Put your
              game key in <code>GAME_KEY</code>.
            </p>
          </div>
          <CopyButton text={plugin} label="Copy plugin" />
        </li>
        <li>
          <span className="step-dot">3</span>
          <div>
            <strong>Allow HTTP requests</strong>
            <p>Game Settings → Security → Allow HTTP Requests. Then publish your game.</p>
          </div>
        </li>
        <li>
          <span className="step-dot">4</span>
          <div>
            <strong>Switch logging on below</strong>
            <p>Commands start showing up here as soon as someone uses one in a live server.</p>
          </div>
        </li>
      </ol>
    </GlassCard>
  );
}

/** Which commands count as punishments that need evidence and review, and appeals. */
function ReviewSettings({ ws }: { ws: WorkspaceSummary }) {
  const update = useUpdateWorkspace(ws.id);
  const plan = usePlanFor(ws);
  const base = useMemo(
    () => ({
      adonis_review_enabled: ws.adonis_review_enabled,
      adonis_review_commands: ws.adonis_review_commands,
      appeals_enabled: ws.appeals_enabled,
      appeal_message: ws.appeal_message ?? "",
    }),
    [ws.adonis_review_enabled, ws.adonis_review_commands, ws.appeals_enabled, ws.appeal_message],
  );
  const [draft, setDraft] = useState(base);
  const [typed, setTyped] = useState("");
  useEffect(() => setDraft(base), [base]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  const set = (p: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...p }));
  const add = (c: string) => {
    const name = c
      .trim()
      .toLowerCase()
      .replace(/^[:!;/]+/, "");
    if (!/^[a-z0-9_:!-]{1,40}$/.test(name)) return;
    set({ adonis_review_commands: [...new Set([...draft.adonis_review_commands, name])] });
    setTyped("");
  };
  const pro = !!plan?.appeals;
  return (
    <GlassCard className="card section-card rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>Reviews and appeals</h2>
          <p>
            Punishment commands become cases. The moderator adds evidence under My actions, then
            someone with the "Review punishments" permission approves (keeps it) or declines (undoes
            it in the game).
          </p>
        </div>
        <Toggle
          label="Review punishments"
          checked={draft.adonis_review_enabled}
          onChange={(v) => set({ adonis_review_enabled: v })}
        />
      </div>
      <div className={`settings-list ${draft.adonis_review_enabled ? "" : "is-dim"}`}>
        <div className="setting setting-stack">
          <div>
            <strong>Commands that need review</strong>
            <p>Anything else is only logged.</p>
          </div>
          <div className="cmd-roles">
            {draft.adonis_review_commands.map((c) => (
              <span key={c} className="chip">
                :{c}
                <button
                  type="button"
                  aria-label={`Remove ${c}`}
                  onClick={() =>
                    set({
                      adonis_review_commands: draft.adonis_review_commands.filter((x) => x !== c),
                    })
                  }
                >
                  <X size={11} />
                </button>
              </span>
            ))}
            <form
              className="adonis-add"
              onSubmit={(e) => {
                e.preventDefault();
                add(typed);
              }}
            >
              <input
                value={typed}
                placeholder="Add a command"
                aria-label="Add a command that needs review"
                maxLength={40}
                onChange={(e) => setTyped(e.target.value)}
              />
            </form>
          </div>
        </div>
        <div className="setting">
          <div>
            <strong>Appeals {!pro && <span className="chip chip-plan">Pro</span>}</strong>
            <p>
              Punished players can appeal at <code>/appeal</code>, even if they aren't in your
              workspace. Accepting one undoes the punishment.
            </p>
          </div>
          <Toggle
            label="Appeals"
            checked={draft.appeals_enabled && pro}
            disabled={!pro}
            onChange={(v) => set({ appeals_enabled: v })}
          />
        </div>
        {pro && draft.appeals_enabled && (
          <div className="setting setting-stack">
            <div>
              <strong>Message for people appealing</strong>
              <p>Shown above their punishments, for example how long you take to reply.</p>
            </div>
            <textarea
              rows={2}
              maxLength={500}
              value={draft.appeal_message}
              placeholder="We reply to appeals within 3 days."
              onChange={(e) => set({ appeal_message: e.target.value })}
            />
          </div>
        )}
      </div>
      <SaveBar
        dirty={dirty}
        saving={update.isPending}
        label="Review settings changed"
        onSave={() =>
          update.mutate({ ...draft, appeal_message: draft.appeal_message.trim() || null } as never)
        }
        onDiscard={() => setDraft(base)}
      />
    </GlassCard>
  );
}

function Filters({ ws }: { ws: WorkspaceSummary }) {
  const update = useUpdateWorkspace(ws.id);
  const lookup = useServerFn(lookupRobloxGroup);
  const group = useQuery({
    queryKey: ["group", ws.roblox_group_id],
    queryFn: () => lookup({ data: { groupId: ws.roblox_group_id! } }),
    enabled: !!ws.roblox_group_id,
    staleTime: 600000,
  });
  const ranks = (group.data?.roles ?? []).filter((r) => r.rank > 0).sort((a, b) => a.rank - b.rank);
  const [draft, setDraft] = useState({
    adonis_enabled: ws.adonis_enabled,
    adonis_channel_id: ws.adonis_channel_id,
    adonis_min_rank: ws.adonis_min_rank,
    adonis_commands: ws.adonis_commands,
  });
  const [typed, setTyped] = useState("");
  const base = useMemo(
    () => ({
      adonis_enabled: ws.adonis_enabled,
      adonis_channel_id: ws.adonis_channel_id,
      adonis_min_rank: ws.adonis_min_rank,
      adonis_commands: ws.adonis_commands,
    }),
    [ws.adonis_enabled, ws.adonis_channel_id, ws.adonis_min_rank, ws.adonis_commands],
  );
  useEffect(() => setDraft(base), [base]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  const set = (p: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...p }));
  const addCommand = (c: string) => {
    const name = c
      .trim()
      .toLowerCase()
      .replace(/^[:!;/]+/, "");
    if (!name || !/^[a-z0-9_:!-]{1,40}$/.test(name)) return;
    set({ adonis_commands: [...new Set([...draft.adonis_commands, name])].slice(0, 100) });
    setTyped("");
  };
  const only = draft.adonis_commands.length > 0;

  return (
    <GlassCard className="card section-card rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>What gets logged</h2>
          <p>
            Every command is kept here. These rules decide which ones the bot also posts to Discord.
          </p>
        </div>
        <Toggle
          label="Log Adonis commands"
          checked={draft.adonis_enabled}
          onChange={(v) => set({ adonis_enabled: v })}
        />
      </div>
      <div className={`settings-list ${draft.adonis_enabled ? "" : "is-dim"}`}>
        <div className="setting">
          <div>
            <strong>Discord channel</strong>
            <p>Where the bot posts them. Defaults to your command log, then your main log.</p>
          </div>
          <div className="setting-select">
            <Select
              label="Discord channel"
              value={draft.adonis_channel_id ?? "__log"}
              onChange={(v) => set({ adonis_channel_id: v === "__log" ? null : v })}
              options={[
                { value: "__log", label: "Same as the log channel" },
                ...ws.discord_channels.map((c) => ({ value: c.id, label: `#${c.name}` })),
              ]}
            />
          </div>
        </div>
        <div className="setting">
          <div>
            <strong>Whose commands</strong>
            <p>
              Only post commands from people at this Roblox rank or higher. "Everyone" includes
              anyone Adonis lets run commands.
            </p>
          </div>
          <div className="setting-select">
            <Select
              label="Whose commands"
              value={String(draft.adonis_min_rank)}
              onChange={(v) => set({ adonis_min_rank: Number(v) })}
              options={[
                { value: "0", label: "Everyone" },
                ...ranks.map((r) => ({
                  value: String(r.rank),
                  label: `${r.name} and up`,
                  hint: `Rank ${r.rank}`,
                })),
              ]}
            />
          </div>
        </div>
        <div className="setting setting-stack">
          <div>
            <strong>Which commands</strong>
            <p>
              {only
                ? "Only these commands are posted. Remove them all to post every command."
                : "Every command is posted. Add some to post only those."}
            </p>
          </div>
          <div className="cmd-roles">
            {draft.adonis_commands.map((c) => (
              <span key={c} className="chip">
                :{c}
                <button
                  type="button"
                  aria-label={`Remove ${c}`}
                  onClick={() =>
                    set({ adonis_commands: draft.adonis_commands.filter((x) => x !== c) })
                  }
                >
                  <X size={11} />
                </button>
              </span>
            ))}
            <form
              className="adonis-add"
              onSubmit={(e) => {
                e.preventDefault();
                addCommand(typed);
              }}
            >
              <input
                value={typed}
                placeholder="Add a command, like kick"
                aria-label="Add a command"
                maxLength={40}
                onChange={(e) => setTyped(e.target.value)}
              />
            </form>
          </div>
          <div className="adonis-quick">
            <small className="muted">Quick add:</small>
            {COMMON.filter((c) => !draft.adonis_commands.includes(c)).map((c) => (
              <button key={c} type="button" className="chip" onClick={() => addCommand(c)}>
                :{c}
              </button>
            ))}
          </div>
        </div>
      </div>
      <SaveBar
        dirty={dirty}
        saving={update.isPending}
        label="In-game command settings changed"
        onSave={() => update.mutate(draft as never)}
        onDiscard={() => setDraft(base)}
      />
    </GlassCard>
  );
}

/** Would the bot post this one to Discord, under the saved rules? */
function postable(ws: WorkspaceSummary, l: AdonisLog) {
  if (ws.adonis_min_rank && (l.roblox_rank ?? 0) < ws.adonis_min_rank) return false;
  if (ws.adonis_commands.length && !ws.adonis_commands.includes(l.command)) return false;
  return true;
}

function Logs({ ws }: { ws: WorkspaceSummary }) {
  const load = useServerFn(listAdonisLogs);
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setTerm(search), 300);
    return () => clearTimeout(t);
  }, [search]);
  const q = useQuery({
    queryKey: ["adonis-logs", ws.id, term],
    queryFn: () => load({ data: { id: ws.id, ...(term ? { search: term } : {}) } }),
    refetchInterval: 15000,
  });
  return (
    <GlassCard className="card section-card rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>Command log</h2>
          <p>The last 200 commands. Faded ones were kept here but not posted to Discord.</p>
        </div>
        <label className="ra-search">
          <Search size={14} />
          <input
            value={search}
            placeholder="Search player or command…"
            aria-label="Search the command log"
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data ? (
        <Spinner />
      ) : !q.data.length ? (
        <Empty
          icon={<Terminal size={22} />}
          title={term ? "Nothing matches" : "No commands yet"}
          text={
            term
              ? "Try a different player or command."
              : "Once the plugin is in your game and logging is on, every Adonis command shows up here."
          }
        />
      ) : (
        <div className="list">
          {q.data.map((l) => (
            <div key={l.id} className={`list-row ${postable(ws, l) ? "" : "is-dim"}`}>
              <code className="adonis-cmd">:{l.command}</code>
              <div className="list-grow">
                <strong>
                  {l.roblox_username}
                  {l.roblox_rank != null && <span className="muted">, rank {l.roblox_rank}</span>}
                </strong>
                <small>{l.args || l.message || "No arguments"}</small>
              </div>
              <small className="muted" title={new Date(l.created_at).toLocaleString()}>
                {timeAgo(l.created_at)}
              </small>
            </div>
          ))}
        </div>
      )}
    </GlassCard>
  );
}
