import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Ban, Check, Pipette, RefreshCw, ShieldCheck } from "lucide-react";
import { toast } from "@/lib/toast";
import { ErrorNote, Spinner, Toggle } from "@/components/mantra/ui";
import { getRankRoles, saveRankRoles, type RankRoleRow } from "@/lib/mantra/workspace.functions";
import type { WorkspaceSummary } from "@/lib/mantra/types";
import { SaveBar } from "./blocks";
import { GlassButton } from "@/components/liquid-glass";

const SWATCHES = [
  0x000000, 0xe74c3c, 0xe67e22, 0xf1c40f, 0x2ecc71, 0x1abc9c, 0x3498db, 0x5865f2, 0x9b59b6,
  0xe91e63, 0x95a5a6, 0x607d8b,
];

const toHex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
const fromHex = (h: string) => parseInt(h.replace("#", ""), 16) || 0;

/**
 * One Discord role per Roblox rank. Names and colours are edited here; the bot creates the roles,
 * rewrites ones that already exist with the same name, binds them to their rank and orders them.
 */
export function RankRoles({ ws }: { ws: WorkspaceSummary }) {
  const load = useServerFn(getRankRoles);
  const save = useServerFn(saveRankRoles);
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["rank-roles", ws.id, ws.roblox_group_id],
    queryFn: () => load({ data: { id: ws.id } }),
    staleTime: 60000,
  });
  const [rows, setRows] = useState<RankRoleRow[]>([]);
  const [reuse, setReuse] = useState(true);
  useEffect(() => {
    if (q.data) setRows(q.data.ranks);
  }, [q.data]);

  const roleNames = useMemo(
    () => new Map(ws.discord_roles.map((r) => [r.id, r.name] as const)),
    [ws.discord_roles],
  );
  const dirty = JSON.stringify(rows) !== JSON.stringify(q.data?.ranks ?? []);
  const enabled = rows.filter((r) => r.enabled).length;

  const run = useMutation({
    mutationFn: () =>
      save({
        data: {
          id: ws.id,
          reuse,
          rows: rows.map((r) => ({
            roblox_rank: r.roblox_rank,
            roblox_role_name: r.roblox_role_name,
            name: r.name.trim() || r.roblox_role_name || `Rank ${r.roblox_rank}`,
            color: r.color,
            hoist: r.hoist,
            enabled: r.enabled,
          })),
        },
      }),
    onSuccess: () => {
      toast.success("Saved. The bot is building your rank roles now.");
      client.invalidateQueries({ queryKey: ["rank-roles", ws.id] });
      client.invalidateQueries({ queryKey: ["records", "bot_jobs", ws.id] });
      client.invalidateQueries({ queryKey: ["records", "role_binds", ws.id] });
    },
    onError: (e) => toast.error(e.message),
  });

  const patch = (rank: number, p: Partial<RankRoleRow>) =>
    setRows((rs) => rs.map((r) => (r.roblox_rank === rank ? { ...r, ...p } : r)));

  if (q.error) return <ErrorNote error={q.error} />;
  if (q.isPending) return <Spinner />;
  if (!q.data.linked) return <p className="muted">Link a Roblox group in settings first.</p>;

  return (
    <div className="rank-roles">
      <div className="rank-roles-bar">
        <label className="rank-reuse">
          <Toggle label="Reuse existing roles" checked={reuse} onChange={setReuse} />
          <span>
            <strong>Rewrite roles that already exist</strong>
            <small>
              A role with the same name gets renamed and recoloured instead of a copy being made.
            </small>
          </span>
        </label>
        <div className="rank-roles-actions">
          <GlassButton material="clear"
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setRows((rs) => rs.map((r) => ({ ...r, enabled: true })))}
          >
            All ranks
          </GlassButton>
          <GlassButton material="clear"
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() =>
              setRows((rs) =>
                rs.map((r) => ({ ...r, enabled: r.roblox_rank >= ws.min_staff_rank })),
              )
            }
          >
            Staff ranks only
          </GlassButton>
        </div>
      </div>

      <div className="rank-row rank-head" aria-hidden="true">
        <span>On</span>
        <span>Rank</span>
        <span>Discord role name</span>
        <span>Colour</span>
        <span title="Discord shows people with this role in their own group in the member list">
          Own group in list
        </span>
        <span>In Discord</span>
      </div>
      <div className="rank-list">
        {rows.map((r) => {
          const linked = r.discord_role_id ? roleNames.get(r.discord_role_id) : null;
          return (
            <div key={r.roblox_rank} className={`rank-row ${r.enabled ? "" : "is-off"}`}>
              <Toggle
                label={`Role for ${r.roblox_role_name ?? r.roblox_rank}`}
                checked={r.enabled}
                onChange={(v) => patch(r.roblox_rank, { enabled: v })}
              />
              <span className="rank-num">{r.roblox_rank}</span>
              <div className="rank-name">
                <input
                  style={r.color ? { boxShadow: `inset 3px 0 0 ${toHex(r.color)}` } : undefined}
                  value={r.name}
                  maxLength={100}
                  disabled={!r.enabled}
                  aria-label={`Discord role name for rank ${r.roblox_rank}`}
                  onChange={(e) => patch(r.roblox_rank, { name: e.target.value })}
                />
              </div>
              <div className="rank-colors">
                {SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    disabled={!r.enabled}
                    className={`swatch ${c ? "" : "swatch-none"} ${r.color === c ? "is-picked" : ""}`}
                    style={c ? { background: toHex(c) } : undefined}
                    title={c ? toHex(c) : "No colour (Discord's default)"}
                    aria-label={c ? `Colour ${toHex(c)}` : "No colour"}
                    onClick={() => patch(r.roblox_rank, { color: c })}
                  >
                    {c ? r.color === c && <Check size={11} /> : <Ban size={11} />}
                  </button>
                ))}
                {(() => {
                  const custom = !!r.color && !SWATCHES.includes(r.color);
                  return (
                    <label
                      className={`swatch swatch-custom ${custom ? "is-picked" : ""}`}
                      style={custom ? { background: toHex(r.color) } : undefined}
                      title="Pick any colour"
                    >
                      {custom ? <Check size={11} /> : <Pipette size={11} />}
                      <input
                        type="color"
                        disabled={!r.enabled}
                        value={toHex(r.color)}
                        aria-label="Pick any colour"
                        onChange={(e) => patch(r.roblox_rank, { color: fromHex(e.target.value) })}
                      />
                    </label>
                  );
                })()}
              </div>
              <span className="rank-hoist">
                <Toggle
                  label={`Give ${r.name || "this role"} its own group in Discord's member list`}
                  checked={r.hoist}
                  disabled={!r.enabled}
                  onChange={(v) => patch(r.roblox_rank, { hoist: v })}
                />
                <small>{r.hoist ? "Own group" : "Mixed in"}</small>
              </span>
              <small className="rank-state muted">
                {r.enabled ? (linked ? `In Discord as @${linked}` : "Not created yet") : "No role"}
              </small>
            </div>
          );
        })}
      </div>

      <SaveBar
        dirty={dirty && !run.isPending}
        saving={run.isPending}
        label="Rank roles changed"
        onSave={() => run.mutate()}
        onDiscard={() => setRows(q.data.ranks)}
      />
      <div className="form-actions">
        <GlassButton material="tinted"
          type="button"
          className="btn btn-light"
          disabled={run.isPending || !ws.bot_connected_at || !enabled}
          title={ws.bot_connected_at ? undefined : "Connect the bot first"}
          onClick={() => run.mutate()}
        >
          {run.isPending ? <RefreshCw size={15} className="spin" /> : <ShieldCheck size={15} />}{" "}
          {rows.some((r) => r.discord_role_id)
            ? "Save and update roles"
            : "Create roles in Discord"}
        </GlassButton>
      </div>
    </div>
  );
}
