import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AtSign,
  Bot,
  CaseUpper,
  ExternalLink,
  Link2Off,
  MessageSquareWarning,
  Plus,
  Send,
  Trash2,
  UserX,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { Empty, ErrorNote, Field, Spinner, Toggle, timeAgo } from "@/components/mantra/ui";
import { Select } from "@/components/mantra/controls";
import { confirmed, SaveBar } from "@/components/mantra/blocks";
import {
  getModBot,
  listMantraUpdates,
  saveMantraUpdate,
  saveModBot,
  type AutomationId,
  type AutomationRule,
  type Automations,
  type MantraUpdate,
  type ModAction,
  type ModBotCase,
  type ModBotServer,
} from "@/lib/mantra/modbot.functions";

// Moderation portal pages for Mantra Moderation, the bot in Mantra's own Discord server.

function Section({
  title,
  text,
  aside,
  children,
}: {
  title: string;
  text?: string;
  aside?: ReactNode;
  children: ReactNode;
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

const ACTIONS: { value: ModAction; label: string; hint: string }[] = [
  { value: "delete", label: "Delete the message", hint: "Nothing else happens" },
  { value: "warn", label: "Delete and warn", hint: "Logged as a case" },
  { value: "timeout", label: "Delete and time out", hint: "For the minutes below" },
  { value: "kick", label: "Kick", hint: "They can rejoin" },
  { value: "ban", label: "Ban", hint: "Until someone unbans them" },
];
const JOIN_ACTIONS = ACTIONS.filter((a) => a.value === "kick" || a.value === "ban");

const RULES: {
  id: AutomationId;
  title: string;
  text: string;
  icon: typeof Zap;
  join?: boolean;
}[] = [
  {
    id: "spam",
    title: "Spam",
    text: "Someone sends a lot of messages very quickly.",
    icon: Zap,
  },
  {
    id: "invites",
    title: "Discord invite links",
    text: "Invites to other servers. Moderators are never stopped.",
    icon: Link2Off,
  },
  {
    id: "mentions",
    title: "Mass mentions",
    text: "One message that pings lots of people.",
    icon: AtSign,
  },
  {
    id: "words",
    title: "Blocked words",
    text: "Messages with any word on your list.",
    icon: MessageSquareWarning,
  },
  {
    id: "caps",
    title: "Shouting in capitals",
    text: "Long messages that are mostly CAPITAL LETTERS.",
    icon: CaseUpper,
  },
  {
    id: "new_accounts",
    title: "Brand-new accounts",
    text: "Discord accounts younger than a few days when they join. Stops most alts.",
    icon: UserX,
    join: true,
  },
];

const REVIEW_LABEL = {
  pending: "Needs review",
  changes_requested: "Changes requested",
  approved: "Approved",
  declined: "Declined",
} as const;

function online(lastSeen: string | null) {
  return !!lastSeen && Date.now() - new Date(lastSeen).getTime() < 3 * 60 * 1000;
}

// ------------------------------------------------------------------ Mantra Moderation

export function ModBotTab() {
  const load = useServerFn(getModBot);
  const save = useServerFn(saveModBot);
  const client = useQueryClient();
  const [picked, setPicked] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["modbot", picked],
    queryFn: () => load({ data: picked ? { guild_id: picked } : {} }),
    refetchInterval: 30000,
  });
  const servers = q.data?.servers ?? [];
  const saved = servers.find((x) => x.guild_id === picked) ?? servers[0] ?? null;
  const [draft, setDraft] = useState<ModBotServer | null>(null);
  useEffect(() => {
    if (saved && (!draft || draft.guild_id !== saved.guild_id)) setDraft(saved);
  }, [saved, draft]);
  const dirty =
    !!draft &&
    !!saved &&
    draft.guild_id === saved.guild_id &&
    JSON.stringify(draft) !== JSON.stringify(saved);
  const act = useMutation({
    mutationFn: (v: Parameters<typeof save>[0]["data"]) => save({ data: v }),
    onSuccess: async (_r, v) => {
      await client.invalidateQueries({ queryKey: ["modbot"] });
      setDraft(null);
      toast.success(
        v.leave
          ? "Removed. The bot leaves that server within a minute."
          : "Saved. The bot picks it up within 30 seconds.",
      );
    },
    onError: (e) => toast.error(e.message),
  });

  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <Spinner />;
  const { bot, multi } = q.data;
  const isOnline = online(bot.last_seen);
  const invite = bot.client_id
    ? `https://discord.com/oauth2/authorize?client_id=${bot.client_id}&scope=bot%20applications.commands&permissions=1099511720966`
    : null;

  return (
    <div className="page-wide modbot">
      <section className="card modbot-status">
        {bot.avatar ? (
          <img className="modbot-avatar" src={bot.avatar} alt="" />
        ) : (
          <span className="modbot-avatar">
            <Bot size={18} />
          </span>
        )}
        <div className="list-grow">
          <strong>
            {bot.name ?? "Mantra Moderation"}{" "}
            <span className={`modbot-state ${isOnline ? "is-on" : ""}`}>
              {isOnline ? "Online" : "Offline"}
            </span>
          </strong>
          <small>
            {servers.length
              ? `In ${servers.length} server${servers.length === 1 ? "" : "s"}`
              : "Not in any server yet"}
            {bot.last_seen ? ` · last check-in ${timeAgo(bot.last_seen)}` : ""}
          </small>
        </div>
        {invite && (
          <a className="btn btn-light btn-sm" href={invite} target="_blank" rel="noreferrer">
            <Plus size={14} /> Add a server
          </a>
        )}
      </section>

      {!multi && (
        <div className="note note-info">
          <strong>One server for now</strong>
          <span>
            Apply the v8 part of docs/database.sql to add more servers. Until then the bot only
            looks after the main Mantra server.
          </span>
        </div>
      )}

      {servers.length === 0 ? (
        <Empty
          icon={<Bot size={22} />}
          title="No servers yet"
          text="Start the bot and invite it to the Mantra server. It shows up here by itself."
        />
      ) : (
        <div className="modbot-servers" role="tablist" aria-label="Servers">
          {servers.map((x) => (
            <button
              key={x.guild_id}
              type="button"
              role="tab"
              aria-selected={x.guild_id === saved?.guild_id}
              className={`modbot-server ${x.guild_id === saved?.guild_id ? "is-active" : ""} ${x.enabled ? "" : "is-off"}`}
              onClick={() => {
                setPicked(x.guild_id);
                setDraft(null);
              }}
            >
              {x.icon_url ? (
                <img src={x.icon_url} alt="" />
              ) : (
                <span className="modbot-server-icon">{(x.name ?? "?").slice(0, 1)}</span>
              )}
              <span className="list-grow">
                <strong>{x.name ?? x.guild_id}</strong>
                <small>
                  {x.is_main ? "Main server" : x.enabled ? "On" : "Paused"}
                  {x.member_count ? ` · ${x.member_count} members` : ""}
                </small>
              </span>
            </button>
          ))}
        </div>
      )}

      {draft && saved && (
        <ServerSettings
          key={draft.guild_id}
          s={draft}
          set={(p) => setDraft({ ...draft, ...p })}
          cases={q.data.cases}
          multi={multi}
          busy={act.isPending}
          onAction={(v) => act.mutate({ guild_id: draft.guild_id, ...v })}
        />
      )}

      <SaveBar
        dirty={dirty}
        saving={act.isPending}
        onSave={() =>
          draft &&
          act.mutate({
            guild_id: draft.guild_id,
            log_channel_id: draft.log_channel_id,
            updates_channel_id: draft.updates_channel_id,
            mod_role_ids: draft.mod_role_ids,
            automations: draft.automations,
            review_enabled: draft.review_enabled ?? false,
            review_channel_id: draft.review_channel_id ?? null,
            reviewer_role_ids: draft.reviewer_role_ids ?? [],
          })
        }
        onDiscard={() => setDraft(saved)}
      />
    </div>
  );
}

function ServerSettings({
  s,
  set,
  cases,
  multi,
  busy,
  onAction,
}: {
  s: ModBotServer;
  set: (p: Partial<ModBotServer>) => void;
  cases: ModBotCase[];
  multi: boolean;
  busy: boolean;
  onAction: (v: { enabled?: boolean; leave?: boolean }) => void;
}) {
  const setRule = (id: AutomationId, patch: Partial<AutomationRule>) =>
    set({ automations: { ...s.automations, [id]: { ...s.automations[id], ...patch } } });
  const channels = s.discord_channels.map((c) => ({ value: c.id, label: `#${c.name}` }));
  const roles = s.discord_roles.filter((r) => !s.mod_role_ids.includes(r.id));
  return (
    <>
      {multi && !s.is_main && (
        <Section
          title={s.enabled ? "This server is on" : "This server is paused"}
          text={
            s.enabled
              ? "The bot runs its commands and automations here."
              : "The bot stays in the server but does nothing until you turn it back on."
          }
          aside={
            <div className="modbot-actions">
              <Toggle
                label="Server on"
                checked={s.enabled}
                disabled={busy}
                onChange={(v) => onAction({ enabled: v })}
              />
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy}
                onClick={() =>
                  void confirmed(`Remove ${s.name ?? "this server"}?`, {
                    body: "The bot leaves the server and its settings here are deleted.",
                    confirmLabel: "Remove",
                    danger: true,
                  }).then((ok) => ok && onAction({ leave: true }))
                }
              >
                Remove
              </button>
            </div>
          }
        >
          {null}
        </Section>
      )}

      <Section
        title="Channels and moderators"
        text="Where the bot posts, and who counts as a moderator. Moderators can use the commands and are never caught by automations."
      >
        <div className="settings-list">
          <Field label="Log channel" hint="Every case shows up here as a card." block>
            <Select
              label="Log channel"
              value={s.log_channel_id}
              placeholder="Pick a channel"
              options={channels}
              onChange={(v) => set({ log_channel_id: v })}
            />
          </Field>
          <Field
            label="Updates channel"
            hint="Where Mantra updates get posted. Leave it empty to skip this server."
            block
          >
            <Select
              label="Updates channel"
              value={s.updates_channel_id}
              placeholder="Pick a channel"
              options={channels}
              onChange={(v) => set({ updates_channel_id: v })}
            />
          </Field>
          <Field
            label="Moderator roles"
            hint="Anyone with one of these roles is a moderator."
            block
          >
            <div className="modbot-roles">
              {s.mod_role_ids.map((id) => (
                <span key={id} className="chip">
                  @{s.discord_roles.find((r) => r.id === id)?.name ?? "deleted role"}
                  <button
                    type="button"
                    aria-label="Remove role"
                    onClick={() => set({ mod_role_ids: s.mod_role_ids.filter((r) => r !== id) })}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
              {roles.length > 0 && (
                <Select
                  size="sm"
                  label="Add a moderator role"
                  value={null}
                  placeholder="Add a role"
                  options={roles.map((r) => ({ value: r.id, label: `@${r.name}` }))}
                  onChange={(v) => set({ mod_role_ids: [...s.mod_role_ids, v] })}
                />
              )}
            </div>
          </Field>
        </div>
      </Section>

      <Section
        title="Review queue"
        text="When a moderator punishes someone, the bot posts it in the review channel for your reviewers and asks the moderator to add evidence on the website."
        aside={
          <Toggle
            label="Review queue"
            checked={!!s.review_enabled}
            onChange={(v) => set({ review_enabled: v })}
          />
        }
      >
        {s.review_enabled && (
          <div className="settings-list">
            <Field label="Review channel" hint="Where cases wait for a reviewer." block>
              <Select
                label="Review channel"
                value={s.review_channel_id ?? null}
                placeholder="Pick a channel"
                options={channels}
                onChange={(v) => set({ review_channel_id: v })}
              />
            </Field>
            <Field
              label="Reviewer roles"
              hint="They get pinged for new cases and can approve, request changes or decline. Declining undoes the punishment."
              block
            >
              <div className="modbot-roles">
                {(s.reviewer_role_ids ?? []).map((id) => (
                  <span key={id} className="chip">
                    @{s.discord_roles.find((r) => r.id === id)?.name ?? "deleted role"}
                    <button
                      type="button"
                      aria-label="Remove role"
                      onClick={() =>
                        set({
                          reviewer_role_ids: (s.reviewer_role_ids ?? []).filter((r) => r !== id),
                        })
                      }
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
                <Select
                  size="sm"
                  label="Add a reviewer role"
                  value={null}
                  placeholder="Add a role"
                  options={s.discord_roles
                    .filter((r) => !(s.reviewer_role_ids ?? []).includes(r.id))
                    .map((r) => ({ value: r.id, label: `@${r.name}` }))}
                  onChange={(v) => set({ reviewer_role_ids: [...(s.reviewer_role_ids ?? []), v] })}
                />
              </div>
            </Field>
          </div>
        )}
      </Section>

      <Section
        title="Mantra automations"
        text="Rules the bot applies by itself. Every time one catches someone, it logs a case."
      >
        <div className="modbot-rules">
          {RULES.map((r) => {
            const rule = s.automations[r.id];
            return (
              <div key={r.id} className={`modbot-rule ${rule.enabled ? "is-on" : ""}`}>
                <div className="modbot-rule-head">
                  <span className="modbot-rule-icon">
                    <r.icon size={17} />
                  </span>
                  <div className="list-grow">
                    <strong>{r.title}</strong>
                    <small>{r.text}</small>
                  </div>
                  <Toggle
                    label={r.title}
                    checked={rule.enabled}
                    onChange={(v) => setRule(r.id, { enabled: v })}
                  />
                </div>
                {rule.enabled && (
                  <div className="modbot-rule-body">
                    <RuleLimits id={r.id} rule={rule} onChange={(p) => setRule(r.id, p)} />
                    <Field label="Then" block>
                      <Select
                        size="sm"
                        label="Action"
                        value={rule.action}
                        options={r.join ? JOIN_ACTIONS : ACTIONS}
                        onChange={(v) => setRule(r.id, { action: v })}
                      />
                    </Field>
                    {rule.action === "timeout" && (
                      <NumberField
                        label="Time out for (minutes)"
                        value={rule.minutes ?? 10}
                        min={1}
                        max={40320}
                        onChange={(v) => setRule(r.id, { minutes: v })}
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Section>

      <Section
        title="Recent cases"
        text="The last 50 cases. The numbers match the cards in the log channel."
      >
        {cases.length === 0 ? (
          <Empty
            icon={<Bot size={22} />}
            title="No cases yet"
            text="Nothing has happened here yet."
          />
        ) : (
          <div className="list">
            {cases.map((c) => (
              <div key={c.id} className="list-row">
                <span className={`chip modbot-case-${c.action}`}>{c.action}</span>
                {c.review_status && (
                  <span className={`chip modbot-review-${c.review_status}`}>
                    {REVIEW_LABEL[c.review_status]}
                  </span>
                )}
                <div className="list-grow">
                  <strong>
                    #{c.number} {c.user_name ?? c.user_id}
                  </strong>
                  <small>
                    {c.reason ?? "No reason"} ·{" "}
                    {c.source === "automation"
                      ? `caught by ${c.automation ?? "an automation"}`
                      : `by ${c.moderator_name ?? "a moderator"}`}{" "}
                    · {timeAgo(c.created_at)}
                  </small>
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>
    </>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <Field label={label}>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => {
          const n = Math.round(Number(e.target.value));
          if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
        }}
      />
    </Field>
  );
}

function RuleLimits({
  id,
  rule,
  onChange,
}: {
  id: AutomationId;
  rule: AutomationRule;
  onChange: (p: Partial<AutomationRule>) => void;
}) {
  const [word, setWord] = useState("");
  if (id === "spam")
    return (
      <>
        <NumberField
          label="Messages"
          value={rule.messages ?? 6}
          min={2}
          max={50}
          onChange={(v) => onChange({ messages: v })}
        />
        <NumberField
          label="Within (seconds)"
          value={rule.seconds ?? 8}
          min={2}
          max={120}
          onChange={(v) => onChange({ seconds: v })}
        />
      </>
    );
  if (id === "mentions")
    return (
      <NumberField
        label="More than (mentions)"
        value={rule.max ?? 5}
        min={1}
        max={50}
        onChange={(v) => onChange({ max: v })}
      />
    );
  if (id === "caps")
    return (
      <>
        <NumberField
          label="Capitals (%)"
          value={rule.percent ?? 70}
          min={30}
          max={100}
          onChange={(v) => onChange({ percent: v })}
        />
        <NumberField
          label="Only messages longer than"
          value={rule.min_length ?? 12}
          min={4}
          max={200}
          onChange={(v) => onChange({ min_length: v })}
        />
      </>
    );
  if (id === "new_accounts")
    return (
      <NumberField
        label="Younger than (days)"
        value={rule.min_days ?? 7}
        min={1}
        max={365}
        onChange={(v) => onChange({ min_days: v })}
      />
    );
  if (id === "words") {
    const list = rule.list ?? [];
    const add = () => {
      const w = word.trim().toLowerCase();
      if (w && !list.includes(w)) onChange({ list: [...list, w].slice(0, 300) });
      setWord("");
    };
    return (
      <Field label="Words" hint="Matched as whole words, any capitals." block>
        <div className="modbot-roles">
          {list.map((w) => (
            <span key={w} className="chip">
              {w}
              <button
                type="button"
                aria-label={`Remove ${w}`}
                onClick={() => onChange({ list: list.filter((x) => x !== w) })}
              >
                <X size={12} />
              </button>
            </span>
          ))}
          <input
            className="modbot-word"
            value={word}
            placeholder="Add a word, press Enter"
            maxLength={60}
            onChange={(e) => setWord(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
          />
        </div>
      </Field>
    );
  }
  return null;
}

// ------------------------------------------------------------------ Mantra updates

const KINDS = [
  { value: "new" as const, label: "New feature", hint: "Something that wasn't there before" },
  { value: "improved" as const, label: "Improved", hint: "Something got better" },
  { value: "fixed" as const, label: "Fixed", hint: "A bug is gone" },
];
const KIND_COLOR = { new: "#2563eb", improved: "#7c3aed", fixed: "#16a34a" } as const;
const STATUS = {
  draft: "Draft",
  queued: "Posting…",
  posted: "Posted",
  failed: "Didn't post",
} as const;

export function UpdatesTab() {
  const load = useServerFn(listMantraUpdates);
  const save = useServerFn(saveMantraUpdate);
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["mantra-updates"],
    queryFn: () => load(),
    refetchInterval: (query) =>
      query.state.data?.some((u) => u.status === "queued") ? 4000 : false,
  });
  const [editing, setEditing] = useState<MantraUpdate | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [kind, setKind] = useState<MantraUpdate["kind"]>("new");
  const reset = () => {
    setEditing(null);
    setTitle("");
    setBody("");
    setKind("new");
  };
  const act = useMutation({
    mutationFn: (v: Parameters<typeof save>[0]["data"]) => save({ data: v }),
    onSuccess: async (_r, v) => {
      await client.invalidateQueries({ queryKey: ["mantra-updates"] });
      if (!v.remove && (v.title !== undefined || v.post)) reset();
      if (v.post) toast.success("Sent to Mantra Moderation. It posts in a few seconds.");
    },
    onError: (e) => toast.error(e.message),
  });
  const ready = title.trim().length >= 2;
  const submit = (post: boolean) =>
    act.mutate({ id: editing?.id, title: title.trim(), body: body.trim(), kind, post });

  return (
    <div className="page-wide modbot">
      <p className="muted">
        Write what changed on Mantra and post it to the updates channel in the Mantra Discord
        server. Pick that channel in Mantra Moderation.
      </p>
      <div className="modbot-compose">
        <Section title={editing ? "Edit update" : "Write an update"}>
          <div className="settings-list">
            <Field label="Type" block>
              <Select label="Type" value={kind} options={KINDS} onChange={(v) => setKind(v)} />
            </Field>
            <Field label="Title">
              <input
                value={title}
                maxLength={120}
                placeholder="Portals open their first page"
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>
            <Field
              label="What changed"
              hint="Plain sentences. **bold** and - lists work in Discord."
            >
              <textarea
                rows={6}
                value={body}
                maxLength={3500}
                placeholder="Picking a portal now takes you straight to its first page."
                onChange={(e) => setBody(e.target.value)}
              />
            </Field>
            <div className="section-row">
              {editing ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={reset}>
                  Cancel
                </button>
              ) : (
                <span />
              )}
              <div className="modbot-actions">
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={!ready || act.isPending}
                  onClick={() => submit(false)}
                >
                  Save draft
                </button>
                <button
                  type="button"
                  className="btn btn-light btn-sm"
                  disabled={!ready || act.isPending}
                  onClick={() => submit(true)}
                >
                  <Send size={14} /> Post to Discord
                </button>
              </div>
            </div>
          </div>
        </Section>
        <div className="modbot-preview-wrap">
          <span className="side-label">Preview in Discord</span>
          <DiscordPreview kind={kind} title={title} body={body} />
        </div>
      </div>

      <Section title="Posted and drafts">
        {q.error ? (
          <ErrorNote error={q.error} />
        ) : !q.data ? (
          <Spinner />
        ) : q.data.length === 0 ? (
          <Empty
            icon={<Plus size={22} />}
            title="No updates yet"
            text="Write your first one above."
          />
        ) : (
          <div className="list">
            {q.data.map((u) => (
              <div key={u.id} className="list-row">
                <span className="modbot-kind" style={{ background: KIND_COLOR[u.kind] }} />
                <div className="list-grow">
                  <strong>{u.title}</strong>
                  <small>
                    {KINDS.find((k) => k.value === u.kind)?.label} ·{" "}
                    {u.posted_at
                      ? `posted ${timeAgo(u.posted_at)}`
                      : `saved ${timeAgo(u.created_at)}`}
                    {u.error ? ` · ${u.error}` : ""}
                  </small>
                </div>
                <span className={`chip modbot-status-${u.status}`}>{STATUS[u.status]}</span>
                {u.message_url && (
                  <a
                    className="icon-btn"
                    href={u.message_url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open in Discord"
                  >
                    <ExternalLink size={15} />
                  </a>
                )}
                {u.status !== "queued" && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setEditing(u);
                      setTitle(u.title);
                      setBody(u.body);
                      setKind(u.kind);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  >
                    {u.status === "posted" ? "Edit" : "Open"}
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn bad"
                  aria-label="Delete update"
                  onClick={() =>
                    void confirmed("Delete this update?", {
                      body:
                        u.status === "posted"
                          ? "It's removed here. The message already in Discord stays."
                          : "The draft is gone for good.",
                      confirmLabel: "Delete",
                      danger: true,
                    }).then((ok) => ok && act.mutate({ id: u.id, remove: true }))
                  }
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}

/** What the post looks like in Discord: same layout the bot sends. */
function DiscordPreview({
  kind,
  title,
  body,
}: {
  kind: MantraUpdate["kind"];
  title: string;
  body: string;
}) {
  const label = useMemo(() => KINDS.find((k) => k.value === kind)?.label ?? "Update", [kind]);
  return (
    <div className="dc-msg">
      <img className="dc-avatar" src="/icon-512.png" alt="" />
      <div className="dc-main">
        <div className="dc-name">
          Mantra Moderation <span className="dc-app">APP</span>
          <span className="dc-time">Today</span>
        </div>
        <div className="dc-embed" style={{ borderLeftColor: KIND_COLOR[kind] }}>
          <strong className="dc-title">{title.trim() || "Your title"}</strong>
          <span className="dc-kind">{label}</span>
          <p className="dc-body">{body.trim() || "What changed, in a sentence or two."}</p>
          <span className="dc-button">Open Mantra</span>
          <span className="dc-foot">Mantra updates · Today</span>
        </div>
      </div>
    </div>
  );
}
