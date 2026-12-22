import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Checkbox, confirmed } from "./blocks";
import { toHex } from "./rank-roles";
import { Avatar, ErrorNote, Spinner } from "./ui";
import type { Perm } from "@/lib/mantra/perms";
import { ROLE_PERMS, type WorkspaceRole } from "@/lib/mantra/roles";
import {
  copyDiscordRoles,
  deleteRole,
  listRoleHolders,
  saveRole,
} from "@/lib/mantra/roles.functions";
import type { WorkspaceSummary } from "@/lib/mantra/types";

export const RoleDot = ({ color }: { color: number }) => (
  <span
    className={`role-dot ${color ? "" : "is-none"}`}
    style={color ? { background: toHex(color) } : undefined}
  />
);

export const peopleText = (n: number) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? "person" : "people"}`;

/** On a phone the panel opens under the list, so bring it into view. */
function useScrollTo<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (window.matchMedia("(max-width: 860px)").matches)
      ref.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);
  return ref;
}

/** Pick roles from the Discord server. Everyone who has them comes along. */
export function CopyDiscordRoles({
  ws,
  list,
  canCopy,
  onClose,
}: {
  ws: WorkspaceSummary;
  list: WorkspaceRole[];
  canCopy: boolean;
  onClose: () => void;
}) {
  const copy = useServerFn(copyDiscordRoles);
  const client = useQueryClient();
  const panel = useScrollTo<HTMLElement>();
  const [picked, setPicked] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const all = ws.discord_roles.filter((r) => r.name !== "@everyone");
  const usedBy = (id: string) => list.find((r) => r.discord_role_id === id);
  const free = all.filter((r) => !usedBy(r.id)).map((r) => r.id);
  const chosen = picked.filter((id) => free.includes(id));
  const shown = all.filter((r) => r.name.toLowerCase().includes(search.trim().toLowerCase()));
  const run = useMutation({
    mutationFn: () => copy({ data: { id: ws.id, roleIds: chosen } }),
    onSuccess: async (r) => {
      toast.success(
        `${r.added} ${r.added === 1 ? "role" : "roles"} added. The bot is filling in the people now.`,
      );
      void client.invalidateQueries({ queryKey: ["records", "bot_jobs", ws.id] });
      await client.invalidateQueries({ queryKey: ["roles", ws.id] });
      onClose();
    },
  });
  return (
    <section ref={panel} className="card role-edit" aria-label="Add roles from Discord">
      <div className="role-edit-head">
        <h2>Add roles from Discord</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          <X size={17} />
        </button>
      </div>
      <p className="muted copy-intro">
        Pick the roles you want here. Everyone who has them in Discord comes along, and when someone
        gets or loses a role in Discord, it changes here too.
      </p>
      {!canCopy ? (
        <div className="note note-info">
          <strong>This needs a database update</strong>
          <span>
            The person who runs this Mantra site has to run the newest docs/setup-all.sql. Then you
            can add roles from Discord.
          </span>
        </div>
      ) : !ws.bot_connected_at ? (
        <p>Connect the Discord bot first. It reads the roles and who has them.</p>
      ) : !all.length ? (
        <p>The bot hasn't found any roles in your server yet. Give it a minute and try again.</p>
      ) : (
        <>
          <div className="copy-bar">
            <Checkbox
              checked={!!free.length && chosen.length === free.length}
              disabled={!free.length}
              onChange={(on) => setPicked(on ? free : [])}
              label={free.length ? `All roles (${free.length})` : "Every role is already here"}
            />
            {all.length > 8 && (
              <label className="copy-search">
                <Search size={15} />
                <input
                  value={search}
                  placeholder="Find a role"
                  aria-label="Find a role"
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
            )}
          </div>
          <div className="copy-list">
            {shown.map((r) => {
              const mine = usedBy(r.id);
              return (
                <Checkbox
                  key={r.id}
                  checked={!!mine || chosen.includes(r.id)}
                  disabled={!!mine}
                  onChange={(on) =>
                    setPicked((p) => (on ? [...p, r.id] : p.filter((x) => x !== r.id)))
                  }
                  label={
                    <span className="copy-name">
                      <RoleDot color={r.color ?? 0} /> {r.name}
                    </span>
                  }
                  hint={
                    mine
                      ? mine.from_discord
                        ? "Already added"
                        : `Already used by ${mine.name}`
                      : undefined
                  }
                />
              );
            })}
            {!shown.length && <p className="muted">No role with that name.</p>}
          </div>
          {run.error && <ErrorNote error={run.error} />}
          <div className="role-edit-foot">
            <span className="grow muted">
              New roles can't do anything extra on Mantra until you turn it on.
            </span>
            <button
              type="button"
              className="btn btn-light"
              disabled={!chosen.length || run.isPending}
              onClick={() => run.mutate()}
            >
              {run.isPending
                ? "Adding…"
                : chosen.length
                  ? `Add ${chosen.length} ${chosen.length === 1 ? "role" : "roles"}`
                  : "Add roles"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

/** A role copied from Discord: who has it, and what it lets them do on Mantra. */
export function DiscordRoleEditor({
  ws,
  role,
  perms,
  setPerms,
  dirty,
  onClose,
  onDeleted,
}: {
  ws: WorkspaceSummary;
  role: WorkspaceRole;
  perms: Perm[];
  setPerms: (p: Perm[]) => void;
  dirty: boolean;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const form = useScrollTo<HTMLFormElement>();
  const load = useServerFn(listRoleHolders);
  const save = useServerFn(saveRole);
  const remove = useServerFn(deleteRole);
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const [everyone, setEveryone] = useState(false);
  const holders = useQuery({
    queryKey: ["role-holders", ws.id, role.id],
    queryFn: () => load({ data: { id: ws.id, roleId: role.id } }),
    refetchInterval: 10000,
  });
  const refresh = () => client.invalidateQueries({ queryKey: ["roles", ws.id] });
  const run = useMutation({
    mutationFn: () =>
      save({
        data: {
          id: ws.id,
          roleId: role.id,
          name: role.name,
          color: role.color,
          hoist: role.hoist,
          ranks: [],
          perms,
          people: [],
          inDiscord: false,
          useDiscordRole: null,
        },
      }),
    onSuccess: async () => {
      toast.success("Saved.");
      await refresh();
    },
  });
  const del = useMutation({
    mutationFn: () => remove({ data: { id: ws.id, roleId: role.id } }),
    onSuccess: async () => {
      toast.success("Role removed from Mantra.");
      onDeleted();
      await refresh();
    },
    onError: (e) => toast.error(e.message),
  });

  const people = holders.data ?? [];
  const found = people.filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()));
  const shown = everyone || search ? found : found.slice(0, 24);
  const here = people.filter((p) => p.here).length;
  const total = role.discord_count;

  return (
    <form
      ref={form}
      className="card role-edit"
      onSubmit={(e) => {
        e.preventDefault();
        run.mutate();
      }}
    >
      <div className="role-edit-head">
        <h2 className="copy-name">
          <RoleDot color={role.color} /> {role.name}
        </h2>
        <button type="button" className="icon-btn" aria-label="Close this role" onClick={onClose}>
          <X size={17} />
        </button>
      </div>
      {role.sync_note && (
        <div className="note note-info">
          <strong>Something changed in Discord</strong>
          <span>{role.sync_note}</span>
        </div>
      )}

      <section>
        <h3>Who has it</h3>
        <p className="muted">
          {total === null
            ? "The bot is reading who has this role. It can take a minute."
            : `${peopleText(total)} in Discord, ${here} of them in this workspace. To add or remove someone, change their role in Discord.`}
        </p>
        {people.length > 24 && (
          <label className="copy-search">
            <Search size={15} />
            <input
              value={search}
              placeholder="Find someone"
              aria-label="Find someone with this role"
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        )}
        {holders.error ? (
          <ErrorNote error={holders.error} />
        ) : !holders.data ? (
          <Spinner label="Loading people" />
        ) : (
          <div className="copy-people">
            {shown.map((p) => (
              <div key={p.discordId}>
                <Avatar name={p.name} src={p.avatar} size={30} />
                <span>
                  <strong>{p.name}</strong>
                  <small>{p.here ? "In this workspace" : "Only in Discord"}</small>
                </span>
              </div>
            ))}
            {!!search && !found.length && <p className="muted">Nobody with that name.</p>}
          </div>
        )}
        {!search && !everyone && found.length > shown.length && (
          <button
            type="button"
            className="btn btn-outline btn-sm copy-more"
            onClick={() => setEveryone(true)}
          >
            Show all {found.length}
          </button>
        )}
        {(everyone || !!search) && total !== null && total > people.length && (
          <p className="muted">
            This is a big role, so the list stops at {people.length.toLocaleString("en-US")}. People
            in this workspace always count first.
          </p>
        )}
      </section>

      <section>
        <h3>What it lets them do on Mantra</h3>
        <p className="muted">
          This is added to what their rank already allows. It works for people who logged in with
          this Discord account and joined the workspace. Anyone who can give out this role in
          Discord can also give out what you turn on here.
        </p>
        <div className="role-perms">
          {ROLE_PERMS.map((p) => (
            <Checkbox
              key={p.key}
              checked={perms.includes(p.key)}
              onChange={(on) => setPerms(on ? [...perms, p.key] : perms.filter((x) => x !== p.key))}
              label={p.label}
              hint={p.text}
            />
          ))}
        </div>
      </section>

      {run.error && <ErrorNote error={run.error} />}
      <div className="role-edit-foot">
        <button
          type="button"
          className="btn btn-ghost"
          disabled={del.isPending}
          onClick={() =>
            void confirmed(`Remove ${role.name} from Mantra?`, {
              body: "What it lets people do on Mantra stops. Nothing changes in Discord: the role stays, and so do the people who have it.",
              confirmLabel: "Remove role",
              danger: true,
            }).then((ok) => ok && del.mutate())
          }
        >
          <Trash2 size={14} /> Remove
        </button>
        <span className="grow" />
        <button className="btn btn-light" disabled={run.isPending || !dirty}>
          {run.isPending ? "Saving…" : "Save changes"}
        </button>
      </div>
    </form>
  );
}
