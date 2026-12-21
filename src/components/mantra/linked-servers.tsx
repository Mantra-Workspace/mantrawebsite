import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Copy, RefreshCw, Unlink } from "lucide-react";
import { toast } from "@/lib/toast";
import { DiscordIcon } from "./brand";
import { confirmed } from "./blocks";
import { ErrorNote, Spinner, timeAgo } from "./ui";
import {
  listServers,
  rotateDepartmentCode,
  unlinkServer,
  type LinkedServer,
} from "@/lib/mantra/workspace.functions";
import type { WorkspaceSummary } from "@/lib/mantra/types";
import { GlassButton } from "@/components/liquid-glass";

/**
 * Every Discord server linked to the workspace. One main server (linked with the link code),
 * plus department servers linked with the separate department code.
 */
export function LinkedServers({ ws, admin }: { ws: WorkspaceSummary; admin: boolean }) {
  const load = useServerFn(listServers);
  const unlink = useServerFn(unlinkServer);
  const rotate = useServerFn(rotateDepartmentCode);
  const client = useQueryClient();
  const [copied, setCopied] = useState(false);
  const q = useQuery({
    queryKey: ["servers", ws.id],
    queryFn: () => load({ data: { id: ws.id } }),
  });
  const refresh = () => {
    client.invalidateQueries({ queryKey: ["servers", ws.id] });
    client.invalidateQueries({ queryKey: ["workspace", ws.id] });
  };
  const drop = useMutation({
    mutationFn: (guildId: string) => unlink({ data: { id: ws.id, guildId } }),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });
  const newCode = useMutation({
    mutationFn: () => rotate({ data: { id: ws.id } }),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });

  if (q.error) return <ErrorNote error={q.error} />;
  if (q.isPending) return <Spinner />;
  const servers = q.data.servers;
  const command = `/setup code:${q.data.departmentCode ?? "…"}`;

  return (
    <div className="servers">
      {servers.length ? (
        <div className="server-list">
          {servers.map((s) => (
            <ServerRow
              key={s.guild_id}
              s={s}
              admin={admin}
              onUnlink={() =>
                void confirmed(`Unlink ${s.name ?? "this server"}?`, {
                  body:
                    s.kind === "main"
                      ? "The bot stops working there until you run /setup again. Department servers stay linked."
                      : "The bot stops working in this department server.",
                  confirmLabel: "Unlink",
                  danger: true,
                }).then((ok) => ok && drop.mutate(s.guild_id))
              }
            />
          ))}
        </div>
      ) : (
        <p className="muted">No Discord servers linked yet.</p>
      )}

      {admin && ws.bot_connected_at && (
        <div className="dept-code">
          <div className="list-grow">
            <strong>Add a department server</strong>
            <p>
              A workspace has one main server. For departments (for example a training or security
              server), invite the bot there and run this command. Up to 10.
            </p>
          </div>
          <div className="dept-code-actions">
            <button
              type="button"
              className="code-copy"
              onClick={async () => {
                await navigator.clipboard.writeText(command);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              <code>{command}</code> {copied ? <Check size={14} /> : <Copy size={14} />}
            </button>
            <GlassButton material="clear"
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={newCode.isPending}
              onClick={() =>
                void confirmed("Generate a new department code?", {
                  body: "The old code stops working. Server admins will need the new code to run /setup.",
                  confirmLabel: "New code",
                }).then((ok) => ok && newCode.mutate())
              }
            >
              <RefreshCw size={13} /> New code
            </GlassButton>
          </div>
        </div>
      )}
    </div>
  );
}

function ServerRow({
  s,
  admin,
  onUnlink,
}: {
  s: LinkedServer;
  admin: boolean;
  onUnlink: () => void;
}) {
  return (
    <div className="server-row">
      {s.icon_url ? (
        <img src={s.icon_url} alt="" />
      ) : (
        <span className="server-fallback">
          <DiscordIcon size={18} />
        </span>
      )}
      <div className="list-grow">
        <strong>{s.name ?? "Discord server"}</strong>
        <small>
          {[
            s.member_count ? `${s.member_count.toLocaleString("en-US")} members` : null,
            `linked ${timeAgo(s.linked_at)}`,
          ]
            .filter(Boolean)
            .join(", ")}
        </small>
      </div>
      <span className={`chip ${s.kind === "main" ? "chip-active" : ""}`}>
        {s.kind === "main" ? "Main server" : "Department"}
      </span>
      {admin && (
        <GlassButton material="clear" type="button" className="btn btn-ghost btn-sm" onClick={onUnlink}>
          <Unlink size={14} /> Unlink
        </GlassButton>
      )}
    </div>
  );
}
