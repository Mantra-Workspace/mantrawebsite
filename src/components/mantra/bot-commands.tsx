import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Lock, Pencil, Plus, ScrollText, Slash, Trash2, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { ErrorNote, Field, Modal, Spinner, Toggle, timeAgo } from "./ui";
import { Select } from "./controls";
import { SaveBar, confirmed } from "./blocks";
import { lookupRobloxGroup } from "@/lib/mantra/api.functions";
import {
  deleteCustomCommand,
  listCommandLogs,
  listCustomCommands,
  saveCustomCommand,
  type CustomCommand,
} from "@/lib/mantra/workspace.functions";
import { useIsPro, usePlanFor, useUpdateWorkspace } from "@/lib/mantra/hooks";
import { BOT_COMMANDS } from "@/lib/mantra/commands";
import type { CommandRule, CommandRules, WorkspaceSummary } from "@/lib/mantra/types";
import { GlassButton, GlassCard } from "@/components/liquid-glass";

type Who = "everyone" | "rank" | "roles";
// A roles list (even an empty one while picking) means "certain roles".
const whoOf = (r: CommandRule | undefined): Who =>
  r?.roles ? "roles" : (r?.min_rank ?? 0) > 0 ? "rank" : "everyone";
type RulePatch = { enabled?: boolean; min_rank?: number; roles?: string[] | null; log?: boolean };

function useRanks(ws: WorkspaceSummary) {
  const lookup = useServerFn(lookupRobloxGroup);
  const q = useQuery({
    queryKey: ["group", ws.roblox_group_id],
    queryFn: () => lookup({ data: { groupId: ws.roblox_group_id! } }),
    enabled: !!ws.roblox_group_id,
    staleTime: 600000,
  });
  return (q.data?.roles ?? []).filter((r) => r.rank > 0).sort((a, b) => a.rank - b.rank);
}

/** Who can use each bot command, and where uses are logged. */
export function CommandRulesSection({ ws }: { ws: WorkspaceSummary }) {
  const update = useUpdateWorkspace(ws.id);
  const ranks = useRanks(ws);
  const pro = useIsPro(ws);
  const [rules, setRules] = useState<CommandRules>(ws.command_rules);
  const [logOn, setLogOn] = useState(ws.command_log_enabled);
  const [logChannel, setLogChannel] = useState(ws.command_log_channel_id);
  useEffect(() => {
    setRules(ws.command_rules);
    setLogOn(ws.command_log_enabled);
    setLogChannel(ws.command_log_channel_id);
  }, [ws.command_rules, ws.command_log_enabled, ws.command_log_channel_id]);
  const dirty =
    JSON.stringify(rules) !== JSON.stringify(ws.command_rules) ||
    logOn !== ws.command_log_enabled ||
    logChannel !== ws.command_log_channel_id;
  const set = (name: string, patch: RulePatch) =>
    setRules((r) => {
      const next = { ...r };
      const merged: RulePatch = { ...(r[name] ?? {}), ...patch };
      // Drop empty rules so the saved JSON stays small.
      if (!merged.roles) delete merged.roles;
      if (!merged.min_rank) delete merged.min_rank;
      if (merged.enabled !== false) delete merged.enabled;
      if (merged.log !== false) delete merged.log;
      if (Object.keys(merged).length) next[name] = merged as CommandRule;
      else delete next[name];
      return next;
    });
  const channelOptions = [
    { value: "__log", label: "Same as the log channel" },
    ...ws.discord_channels.map((c) => ({ value: c.id, label: `#${c.name}` })),
  ];
  const roleOptions = ws.discord_roles
    .filter((r) => r.name !== "@everyone")
    .map((r) => ({ value: r.id, label: `@${r.name}` }));
  const groups = ["Everyone", "Staff tools", "Moderation"] as const;

  return (
    <GlassCard className="card section-card rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>Command rules</h2>
          <p>
            Choose who can use each command. Anyone with Administrator in your server can always use
            everything, so you can't lock yourself out.
          </p>
        </div>
      </div>

      <div className="settings-list">
        <div className="setting">
          <div>
            <strong>Log every command</strong>
            <p>Each use (and each blocked try) is posted to a channel and listed below.</p>
          </div>
          <Toggle label="Log every command" checked={logOn} onChange={setLogOn} />
        </div>
        {logOn && (
          <div className="setting">
            <div>
              <strong>Command log channel</strong>
              <p>Where the bot posts each use. Defaults to your main log channel.</p>
            </div>
            <div className="setting-select">
              <Select
                label="Command log channel"
                value={logChannel ?? "__log"}
                onChange={(v) => setLogChannel(v === "__log" ? null : v)}
                options={channelOptions}
              />
            </div>
          </div>
        )}
      </div>

      {groups.map((g) => (
        <div key={g} className="cmd-group">
          <span className="side-label">{g}</span>
          {BOT_COMMANDS.filter((c) => c.group === g).map((c) => {
            const r = rules[c.name];
            const who = whoOf(r);
            const on = r?.enabled !== false;
            const locked = c.plan === "Pro" && !pro;
            return (
              <div key={c.name} className={`cmd-row ${on ? "" : "is-off"}`}>
                <Toggle
                  label={`/${c.name} on`}
                  checked={on}
                  disabled={!!c.locked}
                  onChange={(v) => set(c.name, { enabled: v })}
                />
                <div className="cmd-name">
                  <code>/{c.name}</code>
                  <small>
                    {c.text}
                    {c.plan && (
                      <span className="chip chip-plan">
                        {locked && <Lock size={10} />} {c.plan}
                      </span>
                    )}
                  </small>
                </div>
                {c.locked ? (
                  <small className="muted cmd-locked">Always on, for everyone</small>
                ) : (
                  <>
                    <div className="cmd-who">
                      <Select
                        size="sm"
                        label={`Who can use /${c.name}`}
                        value={who}
                        searchable={false}
                        disabled={!on}
                        onChange={(v) =>
                          set(c.name, {
                            roles: v === "roles" ? (r?.roles ?? []) : null,
                            min_rank: v === "rank" ? (r?.min_rank ?? ranks[0]?.rank ?? 1) : 0,
                          })
                        }
                        options={[
                          { value: "everyone", label: "Everyone" },
                          {
                            value: "rank",
                            label: "A Roblox rank and up",
                            hint: ws.roblox_group_id ? undefined : "Link a Roblox group first",
                          },
                          { value: "roles", label: "Certain Discord roles" },
                        ]}
                      />
                    </div>
                    {who === "rank" && (
                      <div className="cmd-who">
                        <Select
                          size="sm"
                          label={`Lowest rank for /${c.name}`}
                          value={String(r?.min_rank ?? 1)}
                          disabled={!on}
                          onChange={(v) => set(c.name, { min_rank: Number(v) })}
                          options={ranks.map((x) => ({
                            value: String(x.rank),
                            label: x.name,
                            hint: `Rank ${x.rank}`,
                          }))}
                        />
                      </div>
                    )}
                    {who === "roles" && (
                      <div className="cmd-roles">
                        {(r?.roles ?? []).map((id) => (
                          <span key={id} className="chip">
                            @{ws.discord_roles.find((x) => x.id === id)?.name ?? id}
                            <button
                              type="button"
                              aria-label="Remove role"
                              onClick={() =>
                                set(c.name, { roles: (r?.roles ?? []).filter((x) => x !== id) })
                              }
                            >
                              <X size={11} />
                            </button>
                          </span>
                        ))}
                        <div className="cmd-who">
                          <Select
                            size="sm"
                            label={`Add a role to /${c.name}`}
                            value={null}
                            placeholder="Add a role…"
                            disabled={!on}
                            onChange={(v) =>
                              set(c.name, { roles: [...new Set([...(r?.roles ?? []), v])] })
                            }
                            options={roleOptions.filter((o) => !(r?.roles ?? []).includes(o.value))}
                          />
                        </div>
                      </div>
                    )}
                    {logOn && (
                      <label className="cmd-log" title="Log this command">
                        <ScrollText size={13} />
                        <Toggle
                          label={`Log /${c.name}`}
                          checked={r?.log !== false}
                          onChange={(v) => set(c.name, { log: v })}
                        />
                      </label>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      ))}

      <SaveBar
        dirty={dirty}
        saving={update.isPending}
        label="Command rules changed"
        onSave={() =>
          update.mutate({
            command_rules: rules,
            command_log_enabled: logOn,
            command_log_channel_id: logChannel,
          } as never)
        }
        onDiscard={() => {
          setRules(ws.command_rules);
          setLogOn(ws.command_log_enabled);
          setLogChannel(ws.command_log_channel_id);
        }}
      />
    </GlassCard>
  );
}

/** The latest command uses, from every server linked to this workspace. */
export function CommandLogSection({ ws }: { ws: WorkspaceSummary }) {
  const load = useServerFn(listCommandLogs);
  const [command, setCommand] = useState("all");
  const q = useQuery({
    queryKey: ["command-logs", ws.id, command],
    queryFn: () => load({ data: { id: ws.id, ...(command === "all" ? {} : { command }) } }),
    refetchInterval: 15000,
  });
  return (
    <GlassCard className="card section-card rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>Command log</h2>
          <p>Who used which command, and when. Blocked tries show why.</p>
        </div>
        <div className="setting-select">
          <Select
            size="sm"
            label="Filter by command"
            value={command}
            onChange={setCommand}
            options={[
              { value: "all", label: "All commands" },
              ...BOT_COMMANDS.map((c) => ({ value: c.name, label: `/${c.name}` })),
            ]}
          />
        </div>
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data ? (
        <Spinner />
      ) : q.data.length ? (
        <div className="list cmd-log-list">
          {q.data.map((l) => (
            <div key={l.id} className={`list-row ${l.allowed ? "" : "is-blocked"}`}>
              <span className={`cmd-log-dot ${l.allowed ? "is-ok" : "is-bad"}`}>
                {l.allowed ? <Check size={12} /> : <Slash size={12} />}
              </span>
              <div className="list-grow">
                <strong>
                  <code>/{l.command}</code> by {l.user_name ?? "someone"}
                  {l.roblox_rank != null && <span className="muted">, rank {l.roblox_rank}</span>}
                </strong>
                <small>
                  {l.options ? `${l.options}, ` : ""}
                  {l.allowed ? "" : `Blocked: ${l.note ?? "not allowed"}, `}
                  {timeAgo(l.created_at)}
                </small>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">Nothing yet. Uses show up here as soon as someone runs a command.</p>
      )}
    </GlassCard>
  );
}

/** The workspace's own slash commands with a set reply (Ultra). */
export function CustomCommandsSection({ ws }: { ws: WorkspaceSummary }) {
  const load = useServerFn(listCustomCommands);
  const save = useServerFn(saveCustomCommand);
  const remove = useServerFn(deleteCustomCommand);
  const client = useQueryClient();
  const plan = usePlanFor(ws);
  const ranks = useRanks(ws);
  const q = useQuery({
    queryKey: ["custom-commands", ws.id],
    queryFn: () => load({ data: { id: ws.id } }),
  });
  const [editing, setEditing] = useState<Partial<CustomCommand> | null>(null);
  const [rank, setRank] = useState("0");
  const done = (m: string) => {
    toast.success(m);
    setEditing(null);
    void client.invalidateQueries({ queryKey: ["custom-commands", ws.id] });
  };
  const run = useMutation({
    mutationFn: (v: Omit<CustomCommand, "id"> & { commandId?: string }) =>
      save({ data: { id: ws.id, ...v } }),
    onSuccess: () => done("Saved. Discord shows it in a minute."),
    onError: (e) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: (commandId: string) => remove({ data: { id: ws.id, commandId } }),
    onSuccess: () => done("Command removed."),
    onError: (e) => toast.error(e.message),
  });
  const allowed = !!q.data?.allowed;
  const count = q.data?.commands.length ?? 0;
  const max = q.data?.max ?? 0;
  const rankOptions = useMemo(
    () => [
      { value: "0", label: "Everyone" },
      ...ranks.map((r) => ({
        value: String(r.rank),
        label: `${r.name} and up`,
        hint: `Rank ${r.rank}`,
      })),
    ],
    [ranks],
  );
  return (
    <GlassCard className="card section-card rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>
            Custom commands{" "}
            {!allowed && (
              <span className="chip chip-plan">
                <Lock size={11} /> Ultra
              </span>
            )}
          </h2>
          <p>
            Your own slash commands with a set reply, like /rules or /apply. Use {"{user}"},{" "}
            {"{server}"} and {"{workspace}"} in the reply.
            {allowed ? ` ${count} of ${max} used.` : ""}
          </p>
        </div>
        <GlassButton material="tinted" type="submit"
          className="btn btn-light btn-sm"
          disabled={!allowed || count >= max}
          onClick={() => {
            setRank("0");
            setEditing({});
          }}
        >
          <Plus size={14} /> New command
        </GlassButton>
      </div>
      {!allowed && (
        <div className="pro-note">
          <strong>
            Custom commands come with {plan?.base_tier === "ultra" ? "your plan" : "Ultra"}.
          </strong>
          <span>Ultra also posts a weekly quota report to Discord every Monday.</span>
          <GlassButton asChild material="tinted" className="btn btn-light btn-sm"><Link to="/pricing" className="btn btn-light btn-sm">
            See Ultra
          </Link></GlassButton>
        </div>
      )}
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : (
        <div className="list">
          {q.data?.commands.map((c) => (
            <div key={c.id} className="list-row">
              <code>/{c.name}</code>
              <div className="list-grow">
                <strong>{c.description}</strong>
                <small className="clamp">
                  {c.response}
                  {c.min_rank ? `, rank ${c.min_rank}+` : ""}
                  {c.ephemeral ? ", only they see the reply" : ""}
                </small>
              </div>
              <button
                className="icon-btn"
                aria-label={`Edit /${c.name}`}
                onClick={() => {
                  setRank(String(c.min_rank));
                  setEditing(c);
                }}
              >
                <Pencil size={14} />
              </button>
              <button
                className="icon-btn bad"
                aria-label={`Delete /${c.name}`}
                onClick={() =>
                  void confirmed(`Delete /${c.name}?`, {
                    confirmLabel: "Delete",
                    danger: true,
                  }).then((ok) => ok && del.mutate(c.id))
                }
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {allowed && count === 0 && <p className="muted">No custom commands yet.</p>}
        </div>
      )}
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? `Edit /${editing.name}` : "New command"}
      >
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            run.mutate({
              ...(editing?.id ? { commandId: editing.id } : {}),
              name: String(f.get("name")).trim().toLowerCase(),
              description: String(f.get("description")).trim(),
              response: String(f.get("response")).trim(),
              ephemeral: f.get("ephemeral") === "on",
              min_rank: Number(rank),
            });
          }}
        >
          <div className="form-row">
            <Field label="Name" hint="What people type after the slash.">
              <input
                name="name"
                required
                defaultValue={editing?.name ?? ""}
                pattern="[a-z0-9_\-]{1,32}"
                maxLength={32}
                placeholder="rules"
              />
            </Field>
            <Field label="Who can use it" block>
              <Select
                label="Who can use it"
                value={rank}
                onChange={setRank}
                options={rankOptions}
              />
            </Field>
          </div>
          <Field label="Description" hint="Shown in Discord's command list.">
            <input
              name="description"
              required
              maxLength={100}
              defaultValue={editing?.description ?? ""}
              placeholder="Read the server rules"
            />
          </Field>
          <Field label="Reply">
            <textarea
              name="response"
              rows={5}
              required
              maxLength={2000}
              defaultValue={editing?.response ?? ""}
              placeholder="Hey {user}, the rules are pinned in #rules."
            />
          </Field>
          <label className="check-row">
            <input type="checkbox" name="ephemeral" defaultChecked={!!editing?.ephemeral} />
            <span>Only the person who used it sees the reply</span>
          </label>
          {run.error && <ErrorNote error={run.error} />}
          <div className="form-actions">
            <GlassButton material="tinted" type="submit" className="btn btn-light" disabled={run.isPending}>
              Save command
            </GlassButton>
          </div>
        </form>
      </Modal>
    </GlassCard>
  );
}

/** Weekly quota report to Discord (Ultra). */
export function QuotaReportSection({ ws }: { ws: WorkspaceSummary }) {
  const plan = usePlanFor(ws);
  const update = useUpdateWorkspace(ws.id);
  const allowed = !!plan?.quota_reports;
  return (
    <GlassCard className="card section-card rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>
            Weekly quota report{" "}
            {!allowed && (
              <span className="chip chip-plan">
                <Lock size={11} /> Ultra
              </span>
            )}
          </h2>
          <p>
            Every Monday the bot posts who met last week's quota, who missed it and who was on
            leave.
          </p>
        </div>
        <Toggle
          label="Weekly quota report"
          checked={ws.quota_report_enabled}
          disabled={!allowed}
          onChange={(v) => update.mutate({ quota_report_enabled: v } as never)}
        />
      </div>
      {ws.quota_report_enabled && (
        <div className="setting">
          <div>
            <strong>Post it in</strong>
          </div>
          <div className="setting-select">
            <Select
              label="Quota report channel"
              value={ws.quota_report_channel_id}
              placeholder="Pick a channel…"
              onChange={(v) => update.mutate({ quota_report_channel_id: v } as never)}
              options={ws.discord_channels.map((c) => ({ value: c.id, label: `#${c.name}` }))}
            />
          </div>
        </div>
      )}
    </GlassCard>
  );
}
