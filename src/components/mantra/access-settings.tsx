import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Check,
  Copy,
  Link2,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UsersRound,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { Avatar, ErrorNote, Spinner, Toggle } from "./ui";
import { Select } from "./controls";
import { SaveBar, confirmed } from "./blocks";
import { useMantraAuth } from "./auth-context";
import { InviteCodeEditor } from "./workspace-plan";
import {
  listMembers,
  lookupRobloxGroup,
  rotateCode,
  setMemberRole,
  syncMemberAccess,
} from "@/lib/mantra/api.functions";
import { useUpdateWorkspace } from "@/lib/mantra/hooks";
import {
  ACCESS_ROLES,
  PERMS,
  permsForRule,
  type AccessRole,
  type Perm,
  type RankAccess,
} from "@/lib/mantra/perms";
import type { WorkspaceSummary } from "@/lib/mantra/types";
import { GlassButton, GlassCard } from "@/components/liquid-glass";

function CopyButton({ value, label }: { value: string; label: string }) {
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

/** The invite: a code people type in, or a link they open. Both check the person's rank. */
export function InviteCard({ ws }: { ws: WorkspaceSummary }) {
  const rotate = useServerFn(rotateCode);
  const client = useQueryClient();
  const fresh = useMutation({
    mutationFn: () => rotate({ data: { id: ws.id, kind: "invite" } }),
    onSuccess: () => {
      toast.success("New invite made. The old code and link stop working.");
      void client.invalidateQueries({ queryKey: ["workspace", ws.id] });
    },
    onError: (e) => toast.error(e.message),
  });
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const link = ws.invite_code ? `${origin}/join/${ws.invite_code}` : null;
  const gated =
    !!ws.roblox_group_id && (ws.join_min_rank > 0 || Object.keys(ws.rank_access).length > 0);
  return (
    <GlassCard className="card section-card rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>Invite people</h2>
          <p>
            Share the link, or the code for people to type in on their dashboard. Both work the same
            way.
          </p>
        </div>
        <GlassButton material="clear"
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={fresh.isPending}
          onClick={() =>
            void confirmed("Make a new invite?", {
              body: "The current code and link stop working straight away.",
              confirmLabel: "New invite",
            }).then((ok) => ok && fresh.mutate())
          }
        >
          <RefreshCw size={13} /> New invite
        </GlassButton>
      </div>
      {ws.invite_code && link ? (
        <div className="invite-grid">
          <div className="invite-item">
            <span>
              <Link2 size={14} /> Invite link
            </span>
            <CopyButton value={link} label="invite link" />
          </div>
          <div className="invite-item">
            <span>Invite code</span>
            <CopyButton value={ws.invite_code} label="invite code" />
          </div>
        </div>
      ) : (
        <p className="muted">No invite yet. Press New invite to make one.</p>
      )}
      <InviteCodeEditor ws={ws} />
      <p className={`invite-gate ${gated ? "is-on" : ""}`}>
        <ShieldCheck size={15} />
        {gated
          ? "Joining checks the person's rank in your Roblox group, using the rules below. People whose rank has no access can't get in, even with the link."
          : ws.roblox_group_id
            ? "Anyone with the invite can join as Staff. Set the rules below to check ranks first."
            : "Anyone with the invite can join as Staff. Link a Roblox group in General to check ranks."}
      </p>
    </GlassCard>
  );
}

type Rank = { id: number; name: string; rank: number; memberCount: number };

/**
 * Roles & access: pick a Roblox rank on the left, then decide on the right whether it can join,
 * which workspace role it gets and which single permissions it has.
 */
export function RanksAccess({ ws }: { ws: WorkspaceSummary }) {
  const lookup = useServerFn(lookupRobloxGroup);
  const loadMembers = useServerFn(listMembers);
  const sync = useServerFn(syncMemberAccess);
  const update = useUpdateWorkspace(ws.id);
  const client = useQueryClient();
  const group = useQuery({
    queryKey: ["group", ws.roblox_group_id],
    queryFn: () => lookup({ data: { groupId: ws.roblox_group_id! } }),
    enabled: !!ws.roblox_group_id,
    staleTime: 600000,
  });
  const members = useQuery({
    queryKey: ["members", ws.id],
    queryFn: () => loadMembers({ data: { id: ws.id } }),
  });
  const [access, setAccess] = useState<RankAccess>(ws.rank_access);
  const [minRank, setMinRank] = useState(ws.join_min_rank);
  const [picked, setPicked] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  useEffect(() => {
    setAccess(ws.rank_access);
    setMinRank(ws.join_min_rank);
  }, [ws.rank_access, ws.join_min_rank]);

  const ranks: Rank[] = useMemo(
    () => (group.data?.roles ?? []).filter((r) => r.rank > 0).sort((a, b) => b.rank - a.rank),
    [group.data],
  );
  const current = ranks.find((r) => r.rank === picked) ?? ranks[0] ?? null;
  const inWorkspace = (rank: number) =>
    (members.data ?? []).filter((m) => m.roblox_rank === rank).length;
  const dirty =
    JSON.stringify(access) !== JSON.stringify(ws.rank_access) || minRank !== ws.join_min_rank;

  const recheck = useMutation({
    mutationFn: (remove: boolean) => sync({ data: { id: ws.id, remove } }),
    onSuccess: (r) => {
      toast.success(
        `Checked ${r.checked} ${r.checked === 1 ? "person" : "people"}: ${r.changed} role${r.changed === 1 ? "" : "s"} changed${r.removed ? `, ${r.removed} removed` : ""}${r.skipped ? `, ${r.skipped} without a linked Roblox account` : ""}.`,
      );
      void client.invalidateQueries({ queryKey: ["members", ws.id] });
    },
    onError: (e) => toast.error(e.message),
  });

  if (!ws.roblox_group_id) {
    return (
      <GlassCard className="card section-card rounded-[20px]">
        <div className="card-head">
          <div>
            <h2>Roles by rank</h2>
            <p>Link your Roblox group in General first. Then each rank can get its own access.</p>
          </div>
        </div>
      </GlassCard>
    );
  }

  const rule = current ? access[String(current.rank)] : undefined;
  const role: AccessRole = rule?.role ?? "staff";
  const perms = role === "none" ? null : permsForRule(role, rule ?? null);
  const setRule = (rank: number, next: { role?: AccessRole; perm?: [Perm, boolean] }) => {
    setAccess((a) => {
      const was = a[String(rank)] ?? { role: "staff" as AccessRole };
      const r = { ...was, ...(next.role ? { role: next.role, perms: {} } : {}) };
      if (next.perm) {
        const base = r.role === "none" ? null : permsForRule(r.role, { role: r.role });
        const [k, v] = next.perm;
        const p = { ...(r.perms ?? {}) };
        // Only store switches that differ from the role's defaults.
        if (base && base[k] === v) delete p[k];
        else p[k] = v;
        r.perms = p;
      }
      return { ...a, [String(rank)]: r };
    });
  };
  const shownRanks = ranks.filter((r) => r.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <GlassCard className="card section-card roles-access rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>Roles by rank</h2>
          <p>
            Pick a rank to choose whether it can join and what it can do. Ranks you don't change
            join as Staff.
          </p>
        </div>
        <GlassButton material="clear"
          type="button"
          className="btn btn-outline btn-sm"
          disabled={recheck.isPending || dirty}
          title={dirty ? "Save your changes first" : undefined}
          onClick={() =>
            void confirmed("Re-check everyone's rank?", {
              body: "Everyone's workspace role is set from their current Roblox rank. People whose rank no longer has access are taken out of the workspace.",
              confirmLabel: "Re-check and apply",
            }).then((ok) => ok && recheck.mutate(true))
          }
        >
          <RefreshCw size={13} className={recheck.isPending ? "spin" : ""} /> Re-check everyone
        </GlassButton>
      </div>

      <div className="setting join-min">
        <div>
          <strong>Lowest rank that can join</strong>
          <p>Below this rank, the invite doesn't work. "Anyone" lets guests in too.</p>
        </div>
        <div className="setting-select">
          <Select
            label="Lowest rank that can join"
            value={String(minRank)}
            onChange={(v) => setMinRank(Number(v))}
            options={[
              { value: "0", label: "Anyone with the invite" },
              ...ranks
                .slice()
                .reverse()
                .map((r) => ({
                  value: String(r.rank),
                  label: `${r.name}`,
                  hint: `Rank ${r.rank}`,
                })),
            ]}
          />
        </div>
      </div>

      {group.error ? (
        <ErrorNote error={group.error} />
      ) : group.isPending ? (
        <Spinner />
      ) : (
        <div className="ra-grid">
          <aside className="ra-ranks">
            <label className="ra-search">
              <Search size={14} />
              <input
                value={search}
                placeholder="Search ranks…"
                aria-label="Search ranks"
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <span className="side-label">{ranks.length} ranks</span>
            <div className="ra-rank-list" role="listbox" aria-label="Ranks">
              {shownRanks.map((r) => {
                const rr = access[String(r.rank)];
                const off = r.rank < minRank || rr?.role === "none";
                const roleLabel = off
                  ? "No access"
                  : (ACCESS_ROLES.find((x) => x.value === (rr?.role ?? "staff"))?.label ?? "Staff");
                return (
                  <button
                    key={r.id}
                    type="button"
                    role="option"
                    aria-selected={current?.rank === r.rank}
                    className={`ra-rank ${current?.rank === r.rank ? "is-active" : ""} ${off ? "is-off" : ""}`}
                    onClick={() => setPicked(r.rank)}
                  >
                    <span className="ra-initials">
                      {r.name
                        .split(/\s+/)
                        .map((w) => w[0])
                        .join("")
                        .slice(0, 2)
                        .toUpperCase()}
                    </span>
                    <span className="list-grow">
                      <strong>{r.name}</strong>
                      <small>
                        {roleLabel}, {inWorkspace(r.rank)} in workspace
                      </small>
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          {current && (
            <div className="ra-detail">
              <span className="eyebrow">Selected rank, {current.rank}</span>
              <h3>{current.name}</h3>
              <p className="muted">
                {current.memberCount.toLocaleString()} in the Roblox group,{" "}
                {inWorkspace(current.rank)} in this workspace
              </p>

              {current.rank < minRank ? (
                <div className="note note-info">
                  <strong>Below the lowest rank that can join</strong>
                  <span>Lower "Lowest rank that can join" above to give this rank access.</span>
                </div>
              ) : (
                <>
                  <div className="ra-role">
                    <strong>Workspace role</strong>
                    <div className="segmented ra-roles" role="radiogroup">
                      {ACCESS_ROLES.map((r) => (
                        <button
                          key={r.value}
                          type="button"
                          role="radio"
                          aria-checked={role === r.value}
                          className={role === r.value ? "is-active" : ""}
                          title={r.hint}
                          onClick={() => setRule(current.rank, { role: r.value })}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                    <small className="muted">
                      {ACCESS_ROLES.find((r) => r.value === role)?.hint}
                    </small>
                  </div>

                  {perms && (
                    <>
                      <div className="ra-perms-head">
                        <strong>Permissions</strong>
                        <small className="muted">
                          Start from the role, then switch single things on or off for this rank.
                        </small>
                      </div>
                      <div className="ra-perms">
                        {PERMS.map((p) => (
                          <div key={p.key} className={`ra-perm ${perms[p.key] ? "is-on" : ""}`}>
                            <span>
                              <strong>{p.label}</strong>
                              <small>{p.text}</small>
                            </span>
                            <Toggle
                              label={p.label}
                              checked={perms[p.key]}
                              disabled={role === "admin" && p.key !== "admin"}
                              onChange={(v) => setRule(current.rank, { perm: [p.key, v] })}
                            />
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
      <SaveBar
        dirty={dirty}
        saving={update.isPending}
        label="Rank access changed"
        onSave={() =>
          update.mutate({ rank_access: access, join_min_rank: minRank } as never, {
            onSuccess: () =>
              toast.message("Saved. New joins follow these rules.", {
                description: "Press Re-check everyone to apply them to people already in.",
              }),
          })
        }
        onDiscard={() => {
          setAccess(ws.rank_access);
          setMinRank(ws.join_min_rank);
        }}
      />
    </GlassCard>
  );
}

/** Everyone in the workspace, with their role. Admins can change a role or remove someone. */
export function MembersList({ ws }: { ws: WorkspaceSummary }) {
  const { user } = useMantraAuth();
  const load = useServerFn(listMembers);
  const setRole = useServerFn(setMemberRole);
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const members = useQuery({
    queryKey: ["members", ws.id],
    queryFn: () => load({ data: { id: ws.id } }),
  });
  const change = useMutation({
    mutationFn: (v: { userId: string; role: "admin" | "manager" | "staff" | null }) =>
      setRole({ data: { id: ws.id, ...v } }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["members", ws.id] }),
    onError: (e) => toast.error(e.message),
  });
  const shown = (members.data ?? []).filter((m) =>
    `${m.display_name ?? ""} ${m.roblox_username ?? ""}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <GlassCard className="card section-card rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>
            <UsersRound size={18} /> People in this workspace
          </h2>
          <p>
            Roles come from Roblox ranks when they join. You can still change one by hand; a
            re-check sets it back to the rank's role.
          </p>
        </div>
        <label className="ra-search">
          <Search size={14} />
          <input
            value={search}
            placeholder="Search people…"
            aria-label="Search people"
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      {members.error ? (
        <ErrorNote error={members.error} />
      ) : !members.data ? (
        <Spinner />
      ) : (
        <div className="list">
          {shown.map((m) => (
            <div key={m.user_id} className="list-row">
              <Avatar name={m.display_name ?? "?"} src={m.avatar_url} />
              <div className="list-grow">
                <strong>
                  {m.display_name ?? "Unnamed member"}
                  {m.user_id === user?.id ? " (you)" : ""}
                </strong>
                <small>
                  {m.roblox_username ? `@${m.roblox_username}` : "Roblox not linked"}
                  {m.roblox_rank != null ? `, rank ${m.roblox_rank}` : ""}
                </small>
              </div>
              {m.role === "owner" || m.user_id === user?.id ? (
                <span className="chip cap">{m.role}</span>
              ) : (
                <>
                  <div className="cell-select">
                    <Select
                      size="sm"
                      label="Role"
                      value={m.role}
                      searchable={false}
                      onChange={(v) => change.mutate({ userId: m.user_id, role: v })}
                      options={[
                        { value: "admin", label: "Admin", hint: "Everything" },
                        { value: "manager", label: "Manager", hint: "Runs the day to day" },
                        { value: "staff", label: "Staff", hint: "Sessions, leave, wall" },
                      ]}
                    />
                  </div>
                  <button
                    type="button"
                    className="icon-btn bad"
                    aria-label="Remove"
                    onClick={() =>
                      void confirmed(`Remove ${m.display_name ?? "this member"}?`, {
                        body: "They lose access to the workspace. They can rejoin with the invite if their rank allows it.",
                        confirmLabel: "Remove",
                        danger: true,
                      }).then((ok) => ok && change.mutate({ userId: m.user_id, role: null }))
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </>
              )}
            </div>
          ))}
          {!shown.length && <p className="muted">Nobody matches.</p>}
        </div>
      )}
    </GlassCard>
  );
}
