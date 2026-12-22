import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Pipette, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Checkbox, confirmed } from "@/components/mantra/blocks";
import { Select } from "@/components/mantra/controls";
import {
  CopyDiscordRoles,
  DiscordRoleEditor,
  peopleText,
  RoleDot as Dot,
} from "@/components/mantra/discord-roles";
import { fromHex, RankRoles, SWATCHES, toHex } from "@/components/mantra/rank-roles";
import {
  Avatar,
  ErrorNote,
  Field,
  PageHeader,
  Spinner,
  timeAgo,
  Toggle,
} from "@/components/mantra/ui";
import { listMembers, lookupRobloxGroup } from "@/lib/mantra/api.functions";
import { useRecords, useWorkspace } from "@/lib/mantra/hooks";
import { deleteRole, listRoles, saveRole, syncRoles } from "@/lib/mantra/roles.functions";
import {
  hasRole,
  READY_ROLES,
  ROLE_PERMS,
  sameName,
  type ReadyRole,
  type WorkspaceRole,
} from "@/lib/mantra/roles";
import type { Perm } from "@/lib/mantra/perms";
import type { BotJob, WorkspaceMember, WorkspaceSummary } from "@/lib/mantra/types";

export const Route = createFileRoute("/w/$workspaceId/roles")({
  head: () => ({ meta: [{ title: "Mantra Roles" }, { name: "robots", content: "noindex" }] }),
  validateSearch: (search: Record<string, unknown>): { view?: "ranks" } =>
    search["view"] === "ranks" ? { view: "ranks" } : {},
  component: RolesPage,
});

type Draft = {
  id: string | null;
  name: string;
  color: number;
  hoist: boolean;
  ranks: number[];
  perms: Perm[];
  people: string[];
  discord: "make" | "use" | "off";
  useRole: string | null;
};

const BLANK: Draft = {
  id: null,
  name: "",
  color: 0,
  hoist: false,
  ranks: [],
  perms: [],
  people: [],
  discord: "make",
  useRole: null,
};

const toDraft = (r: WorkspaceRole): Draft => ({
  id: r.id,
  name: r.name,
  color: r.color,
  hoist: r.hoist,
  ranks: r.ranks,
  perms: r.perms,
  people: r.people,
  discord: !r.in_discord ? "off" : r.discord_role_id && !r.created_by_mantra ? "use" : "make",
  useRole: r.created_by_mantra ? null : r.discord_role_id,
});

const sorted = (d: Draft) =>
  JSON.stringify({
    ...d,
    ranks: [...d.ranks].sort((a, b) => a - b),
    perms: [...d.perms].sort(),
    people: [...d.people].sort(),
  });

function RolesPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const view = Route.useSearch().view ?? "team";
  const navigate = Route.useNavigate();
  if (!ws) return null;
  if (!ws.my_perms.admin)
    return (
      <div className="page">
        <PageHeader eyebrow="Admin portal" title="Roles" text="Only admins can change roles." />
      </div>
    );
  return (
    <div className="page">
      <PageHeader
        eyebrow="Admin portal"
        title="Roles"
        text="Add the roles you already have in Discord, or make new ones and the bot gives them out."
      />
      <div className="segmented wrap" role="tablist">
        {(
          [
            ["team", "Team roles"],
            ["ranks", "One role per Roblox rank"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={view === k}
            className={view === k ? "is-active" : ""}
            onClick={() =>
              void navigate({ search: k === "ranks" ? { view: k } : {}, replace: true })
            }
          >
            {label}
          </button>
        ))}
      </div>
      {view === "ranks" ? (
        <section className="card section-card">
          <div className="card-head">
            <div>
              <h2>One role per Roblox rank</h2>
              <p>
                A quick way to copy your group's ranks into Discord. Pick names and colours, and the
                bot makes the roles and gives everyone the right one.
              </p>
            </div>
          </div>
          <RankRoles ws={ws} />
        </section>
      ) : (
        <TeamRoles ws={ws} />
      )}
    </div>
  );
}

function TeamRoles({ ws }: { ws: WorkspaceSummary }) {
  const load = useServerFn(listRoles);
  const loadMembers = useServerFn(listMembers);
  const lookup = useServerFn(lookupRobloxGroup);
  const roles = useQuery({
    queryKey: ["roles", ws.id],
    queryFn: () => load({ data: { id: ws.id } }),
    // The bot fills in the Discord side a few seconds after a change.
    refetchInterval: 10000,
  });
  const members = useQuery({
    queryKey: ["members", ws.id],
    queryFn: () => loadMembers({ data: { id: ws.id } }),
  });
  const group = useQuery({
    queryKey: ["group", ws.roblox_group_id],
    queryFn: () => lookup({ data: { groupId: ws.roblox_group_id! } }),
    enabled: !!ws.roblox_group_id,
    staleTime: 600000,
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [copying, setCopying] = useState(false);

  if (roles.error) return <ErrorNote error={roles.error} />;
  if (!roles.data) return <Spinner label="Loading roles" />;
  if (!roles.data.ready)
    return (
      <div className="note note-info">
        <strong>Roles need a database update</strong>
        <span>
          The person who runs this Mantra site has to run the newest part of docs/database.sql. Then
          this page works.
        </span>
      </div>
    );

  const list = roles.data.roles;
  const people = members.data ?? [];
  const groupRanks = (group.data?.roles ?? [])
    .filter((r) => r.rank > 0)
    .sort((a, b) => b.rank - a.rank);
  const holders = (r: Pick<WorkspaceRole, "ranks" | "people">) =>
    people.filter((m) => hasRole(r, { userId: m.user_id, rank: m.roblox_rank }));
  const countText = (r: WorkspaceRole) =>
    !r.from_discord
      ? peopleText(holders(r).length)
      : r.discord_count === null
        ? "Reading Discord"
        : `${peopleText(r.discord_count)} in Discord`;
  const saved = draft?.id ? list.find((r) => r.id === draft.id) : null;
  // Discord can change everything about a copied role except what it allows here.
  const dirty =
    !!draft &&
    (saved?.from_discord
      ? [...draft.perms].sort().join() !== [...saved.perms].sort().join()
      : sorted(draft) !== sorted(saved ? toDraft(saved) : BLANK));

  const open = async (next: Draft | null) => {
    if (
      dirty &&
      !(await confirmed("Leave without saving?", {
        body: "Your changes to this role are lost.",
        confirmLabel: "Leave",
        danger: true,
      }))
    )
      return;
    setCopying(false);
    setDraft(next);
  };
  const openCopy = async () => {
    await open(null);
    setCopying(true);
  };

  return (
    <>
      <DiscordStatus ws={ws} />
      {!list.length && !draft && !copying ? (
        <>
          <section className="card roles-status">
            <div className="list-grow">
              <strong>Already have roles in Discord?</strong>
              <small>Add all of them at once, together with the people who have them.</small>
            </div>
            <button type="button" className="btn btn-light btn-sm" onClick={() => void openCopy()}>
              Add from Discord
            </button>
          </section>
          <ReadyRoles ws={ws} list={list} ranks={groupRanks} onPick={setDraft} first />
        </>
      ) : (
        <div className="roles-grid">
          <aside className="card roles-list" aria-label="Your roles">
            <button
              type="button"
              className="btn btn-light btn-sm"
              onClick={() => void open({ ...BLANK })}
            >
              <Plus size={15} /> New role
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              aria-pressed={copying}
              onClick={() => !copying && void openCopy()}
            >
              Add from Discord
            </button>
            {list.map((r) => {
              return (
                <button
                  key={r.id}
                  type="button"
                  className={`roles-item ${draft?.id === r.id ? "is-active" : ""}`}
                  aria-pressed={draft?.id === r.id}
                  onClick={() => draft?.id !== r.id && void open(toDraft(r))}
                >
                  <Dot color={r.color} />
                  <span>
                    <strong>{r.name}</strong>
                    <small>
                      {countText(r)}
                      {r.sync_note ? ", needs a look" : ""}
                    </small>
                  </span>
                </button>
              );
            })}
          </aside>
          {copying ? (
            <CopyDiscordRoles
              ws={ws}
              list={list}
              canCopy={roles.data.canCopy}
              onClose={() => setCopying(false)}
            />
          ) : draft && saved?.from_discord ? (
            <DiscordRoleEditor
              key={saved.id}
              ws={ws}
              role={saved}
              perms={draft.perms}
              setPerms={(perms) => setDraft((d) => (d ? { ...d, perms } : d))}
              dirty={dirty}
              onClose={() => void open(null)}
              onDeleted={() => setDraft(null)}
            />
          ) : draft ? (
            <RoleEditor
              key={draft.id ?? "new"}
              ws={ws}
              draft={draft}
              set={(p) => setDraft((d) => (d ? { ...d, ...p } : d))}
              saved={saved ?? null}
              dirty={dirty}
              members={people}
              ranks={groupRanks}
              holders={holders(draft).length}
              onSaved={(id) => setDraft((d) => (d ? { ...d, id } : d))}
              onClose={() => void open(null)}
              onDeleted={() => setDraft(null)}
            />
          ) : (
            <ReadyRoles ws={ws} list={list} ranks={groupRanks} onPick={setDraft} />
          )}
        </div>
      )}
    </>
  );
}

type GroupRank = { id: number; name: string; rank: number };

/** Roles made in one click: whole teams at once, or one at a time to look at first. */
function ReadyRoles({
  ws,
  list,
  ranks,
  onPick,
  first = false,
}: {
  ws: WorkspaceSummary;
  list: WorkspaceRole[];
  ranks: GroupRank[];
  onPick: (d: Draft) => void;
  first?: boolean;
}) {
  const save = useServerFn(saveRole);
  const client = useQueryClient();
  const has = (name: string) => list.some((r) => sameName(r.name, name));
  // A server role with the same name may already be in use, so we never take it over by ourselves.
  const inServer = (name: string) => ws.discord_roles.some((r) => sameName(r.name, name));
  const ranksFor = (name: string) => ranks.filter((r) => sameName(r.name, name)).map((r) => r.rank);
  const add = useMutation({
    mutationFn: async (roles: ReadyRole[]) => {
      // Highest first, so Discord and the list show the lead on top.
      for (const r of [...roles].reverse())
        await save({
          data: {
            id: ws.id,
            name: r.name,
            color: r.color,
            hoist: false,
            ranks: ranksFor(r.name),
            perms: r.perms,
            people: [],
            inDiscord: !inServer(r.name),
            useDiscordRole: null,
          },
        });
    },
    onSuccess: () => toast.success("Roles added. Open each one to pick who gets it."),
    onError: (e) => toast.error(e.message),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["records", "bot_jobs", ws.id] });
      return client.invalidateQueries({ queryKey: ["roles", ws.id] });
    },
  });
  const addAll = async (roles: ReadyRole[]) => {
    const matched = roles.filter((r) => ranksFor(r.name).length).map((r) => r.name);
    const clash = roles.filter((r) => inServer(r.name)).map((r) => r.name);
    const body = [
      `This makes ${roles.map((r) => r.name).join(", ")}.`,
      matched.length
        ? `People with a Roblox rank of the same name get theirs right away (${matched.join(", ")}). For the rest, you pick who gets it.`
        : "Nobody gets them until you pick who.",
      ...(clash.length
        ? [
            `Your Discord server already has ${clash.join(", ")}, so the bot leaves those alone. Open the role to connect them.`,
          ]
        : []),
    ].join(" ");
    if (
      await confirmed(roles.length === 1 ? "Add this role?" : `Add ${roles.length} roles?`, {
        body,
        confirmLabel: "Add",
      })
    )
      add.mutate(roles);
  };
  return (
    <section className="card roles-ready">
      <div>
        <h2>{first ? "Make your first roles" : "Ready-made roles"}</h2>
        <p className="muted">
          Add a whole team at once, or pick one to change it first.
          {!first && " To change a role you have, pick it from the list."}
        </p>
      </div>
      {READY_ROLES.map((g) => {
        const left = g.roles.filter((r) => !has(r.name));
        return (
          <div key={g.group} className="roles-team">
            <div className="roles-team-head">
              <h3>{g.group}</h3>
              {left.length > 0 && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={add.isPending}
                  aria-label={`Add ${left.length} ${g.group} ${left.length === 1 ? "role" : "roles"}`}
                  onClick={() => void addAll(left)}
                >
                  {add.isPending
                    ? "Adding…"
                    : left.length === g.roles.length
                      ? `Add all ${left.length}`
                      : `Add the other ${left.length}`}
                </button>
              )}
            </div>
            <div className="roles-ideas">
              {g.roles.map((r) => (
                <button
                  key={r.name}
                  type="button"
                  disabled={add.isPending || has(r.name)}
                  onClick={() =>
                    onPick({
                      ...BLANK,
                      name: r.name,
                      color: r.color,
                      perms: r.perms,
                      ranks: ranksFor(r.name),
                      discord: inServer(r.name) ? "off" : "make",
                    })
                  }
                >
                  <strong>
                    <Dot color={r.color} /> {r.name}
                  </strong>
                  <small>{has(r.name) ? "Added" : r.text}</small>
                </button>
              ))}
            </div>
          </div>
        );
      })}
      {first && (
        <button type="button" className="btn btn-ghost" onClick={() => onPick({ ...BLANK })}>
          <Plus size={15} /> Make my own
        </button>
      )}
    </section>
  );
}

/** Is the bot there, and has it caught up? */
function DiscordStatus({ ws }: { ws: WorkspaceSummary }) {
  const sync = useServerFn(syncRoles);
  const client = useQueryClient();
  const jobs = useRecords<BotJob>("bot_jobs", ws.id, { refetchInterval: 6000 });
  const run = useMutation({
    mutationFn: () => sync({ data: { id: ws.id } }),
    onSuccess: () => {
      toast.success("The bot is updating your Discord server.");
      void client.invalidateQueries({ queryKey: ["records", "bot_jobs", ws.id] });
    },
    onError: (e) => toast.error(e.message),
  });
  if (!ws.bot_connected_at)
    return (
      <div className="card roles-status">
        <div className="list-grow">
          <strong>Discord isn't connected</strong>
          <small>
            Roles already work on the website. Connect the bot and people get them in Discord too.
          </small>
        </div>
        <Link
          to="/w/$workspaceId/bot"
          params={{ workspaceId: ws.id }}
          className="btn btn-outline btn-sm"
        >
          Connect the bot
        </Link>
      </div>
    );
  const last = jobs.data?.find((j) => ["workspace_roles", "import_roles"].includes(j.kind));
  const busy = last?.status === "pending" || last?.status === "running";
  return (
    <div className="card roles-status">
      <div className="list-grow" role="status">
        <strong>Connected to {ws.discord_guild_name ?? "your Discord server"}</strong>
        <small>
          {busy
            ? "Updating roles in Discord. A big server can take a few minutes."
            : last?.status === "failed"
              ? `The last update didn't work: ${last.result ?? "unknown problem"}`
              : last
                ? `Last updated ${timeAgo(last.created_at)}. ${last.result ?? ""}`
                : "Saving a role updates Discord by itself."}
        </small>
      </div>
      <button
        type="button"
        className="btn btn-outline btn-sm"
        disabled={run.isPending || busy}
        onClick={() => run.mutate()}
      >
        <RefreshCw size={14} className={busy ? "spin" : ""} />{" "}
        {busy ? "Updating…" : "Update Discord now"}
      </button>
    </div>
  );
}

function RoleEditor({
  ws,
  draft,
  set,
  saved,
  dirty,
  members,
  ranks,
  holders,
  onSaved,
  onClose,
  onDeleted,
}: {
  ws: WorkspaceSummary;
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  saved: WorkspaceRole | null;
  dirty: boolean;
  members: WorkspaceMember[];
  ranks: GroupRank[];
  holders: number;
  onSaved: (id: string) => void;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  // On a phone the editor opens under the list, so bring it into view.
  useEffect(() => {
    if (window.matchMedia("(max-width: 860px)").matches)
      form.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);
  const save = useServerFn(saveRole);
  const remove = useServerFn(deleteRole);
  const client = useQueryClient();
  const refresh = async () => {
    void client.invalidateQueries({ queryKey: ["records", "bot_jobs", ws.id] });
    await client.invalidateQueries({ queryKey: ["roles", ws.id] });
  };
  const run = useMutation({
    mutationFn: () =>
      save({
        data: {
          id: ws.id,
          ...(draft.id ? { roleId: draft.id } : {}),
          name: draft.name,
          color: draft.color,
          hoist: draft.hoist,
          ranks: draft.ranks,
          perms: draft.perms,
          people: draft.people,
          inDiscord: draft.discord !== "off",
          useDiscordRole: draft.discord === "use" ? draft.useRole : null,
        },
      }),
    onSuccess: async (r) => {
      toast.success(r.syncing ? "Saved. The bot is updating Discord now." : "Saved.");
      await refresh();
      onSaved(r.roleId);
    },
  });
  const del = useMutation({
    mutationFn: () => remove({ data: { id: ws.id, roleId: draft.id! } }),
    onSuccess: async () => {
      toast.success("Role deleted.");
      onDeleted();
      await refresh();
    },
    onError: (e) => toast.error(e.message),
  });

  const nameOf = (m: WorkspaceMember) => m.display_name ?? m.roblox_username ?? "Unnamed member";
  const byHand = useMemo(
    () => members.filter((m) => draft.people.includes(m.user_id)),
    [members, draft.people],
  );
  const toggle = <T,>(list: T[], v: T) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
  const custom = !!draft.color && !SWATCHES.includes(draft.color);
  const discordRoles = ws.discord_roles.filter((r) => r.name !== "@everyone");
  const incomplete = !draft.name.trim() || (draft.discord === "use" && !draft.useRole);

  return (
    <form
      ref={form}
      className="card role-edit"
      onSubmit={(e) => {
        e.preventDefault();
        if (!incomplete) run.mutate();
      }}
    >
      <div className="role-edit-head">
        <h2>{saved ? saved.name : "New role"}</h2>
        <button type="button" className="icon-btn" aria-label="Close this role" onClick={onClose}>
          <X size={17} />
        </button>
      </div>

      {saved?.sync_note && (
        <div className="note note-info">
          <strong>Discord needs something from you</strong>
          <span>{saved.sync_note}</span>
        </div>
      )}

      <section>
        <h3>1. Name and colour</h3>
        <Field label="Role name">
          <input
            value={draft.name}
            maxLength={60}
            required
            placeholder="Trainer"
            autoFocus={!saved}
            onChange={(e) => {
              run.reset();
              set({ name: e.target.value });
            }}
          />
        </Field>
        <div className="rank-colors role-colors" role="group" aria-label="Role colour">
          {SWATCHES.map((c) => (
            <button
              key={c}
              type="button"
              className={`swatch ${c ? "" : "swatch-none"} ${draft.color === c ? "is-picked" : ""}`}
              style={c ? { background: toHex(c) } : undefined}
              title={c ? toHex(c) : "No colour"}
              aria-label={c ? `Colour ${toHex(c)}` : "No colour"}
              aria-pressed={draft.color === c}
              onClick={() => set({ color: c })}
            >
              {draft.color === c ? <Check size={11} /> : c ? null : <X size={11} />}
            </button>
          ))}
          <label
            className={`swatch swatch-custom ${custom ? "is-picked" : ""}`}
            style={custom ? { background: toHex(draft.color) } : undefined}
            title="Pick any colour"
          >
            {custom ? <Check size={11} /> : <Pipette size={11} />}
            <input
              type="color"
              value={toHex(draft.color)}
              aria-label="Pick any colour"
              onChange={(e) => set({ color: fromHex(e.target.value) })}
            />
          </label>
        </div>
      </section>

      <section>
        <h3>2. Who gets it</h3>
        <p className="muted">
          Pick Roblox ranks, people, or both. {holders === 1 ? "1 person" : `${holders} people`} in
          this workspace {holders === 1 ? "has" : "have"} it with these choices.
        </p>
        <span className="field-label">Everyone with these Roblox ranks</span>
        {ranks.length ? (
          <div className="role-ranks">
            {ranks.map((r) => (
              <button
                key={r.id}
                type="button"
                aria-pressed={draft.ranks.includes(r.rank)}
                className={draft.ranks.includes(r.rank) ? "is-on" : ""}
                onClick={() => set({ ranks: toggle(draft.ranks, r.rank) })}
              >
                {draft.ranks.includes(r.rank) && <Check size={13} strokeWidth={3} />} {r.name}
              </button>
            ))}
          </div>
        ) : (
          <p className="muted">
            {ws.roblox_group_id
              ? "Your group's ranks couldn't be loaded. Try again in a moment."
              : "Link your Roblox group in Workspace basics to use ranks."}
          </p>
        )}
        <span className="field-label">These people</span>
        <div className="role-people">
          {byHand.map((m) => (
            <span key={m.user_id} className="role-person">
              <Avatar name={nameOf(m)} src={m.avatar_url} size={22} />
              {nameOf(m)}
              <button
                type="button"
                aria-label={`Take the role from ${nameOf(m)}`}
                onClick={() => set({ people: draft.people.filter((x) => x !== m.user_id) })}
              >
                <X size={13} />
              </button>
            </span>
          ))}
          <div className="role-add">
            <Select
              size="sm"
              label="Add a person"
              placeholder="Add a person…"
              value={null}
              searchable
              onChange={(v: string) => set({ people: [...draft.people, v] })}
              options={members
                .filter((m) => !draft.people.includes(m.user_id))
                .map((m) => ({
                  value: m.user_id,
                  label: nameOf(m),
                  hint: m.roblox_username ? `@${m.roblox_username}` : undefined,
                }))}
            />
          </div>
        </div>
      </section>

      <section>
        <h3>3. What it lets them do on Mantra</h3>
        <p className="muted">
          This is added to what their rank already allows. Leave it all off if the role is only for
          Discord.
        </p>
        <div className="role-perms">
          {ROLE_PERMS.map((p) => (
            <Checkbox
              key={p.key}
              checked={draft.perms.includes(p.key)}
              onChange={() => set({ perms: toggle(draft.perms, p.key) })}
              label={p.label}
              hint={p.text}
            />
          ))}
        </div>
      </section>

      <section>
        <h3>4. In Discord</h3>
        <div className="role-discord" role="radiogroup" aria-label="In Discord">
          {(
            [
              ["make", "Make a new role", "The bot makes it with this name and colour"],
              ["use", "Use a role I have", "Its name and colour stay as they are"],
              ["off", "Not in Discord", "Only counts on the website"],
            ] as const
          ).map(([k, label, text]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={draft.discord === k}
              disabled={k === "use" && !discordRoles.length}
              className={draft.discord === k ? "is-on" : ""}
              onClick={() => set({ discord: k })}
            >
              <strong>{label}</strong>
              <small>{text}</small>
            </button>
          ))}
        </div>
        {draft.discord === "use" && (
          <Field label="Which Discord role?" block>
            <Select
              label="Discord role"
              placeholder="Pick a role…"
              value={draft.useRole}
              onChange={(v: string) => set({ useRole: v })}
              options={discordRoles.map((r) => ({
                value: r.id,
                label: `@${r.name}`,
                icon: <Dot color={r.color ?? 0} />,
              }))}
            />
          </Field>
        )}
        {draft.discord === "make" && (
          <div className="role-hoist">
            <span>
              <strong>Show separately</strong>
              <small>People with this role get their own section in Discord's member list.</small>
            </span>
            <Toggle
              label="Show separately in the member list"
              checked={draft.hoist}
              onChange={(v) => set({ hoist: v })}
            />
          </div>
        )}
        {draft.discord !== "off" && (
          <p className="muted">
            People get it in Discord once they've linked their Roblox account with /verify.
          </p>
        )}
      </section>

      {run.error && <ErrorNote error={run.error} />}
      <div className="role-edit-foot">
        {saved && (
          <button
            type="button"
            className="btn btn-ghost"
            disabled={del.isPending}
            onClick={() =>
              void confirmed(`Delete ${saved.name}?`, {
                body: saved.created_by_mantra
                  ? "Everyone loses this role, and the bot deletes it from Discord too."
                  : "Everyone loses this role on Mantra. The role in your Discord server stays, and so do the people who have it there.",
                confirmLabel: "Delete role",
                danger: true,
              }).then((ok) => ok && del.mutate())
            }
          >
            <Trash2 size={14} /> Delete
          </button>
        )}
        <span className="grow" />
        <button
          className="btn btn-light"
          disabled={run.isPending || incomplete || (!!saved && !dirty)}
        >
          {run.isPending ? "Saving…" : saved ? "Save changes" : "Create role"}
        </button>
      </div>
    </form>
  );
}
