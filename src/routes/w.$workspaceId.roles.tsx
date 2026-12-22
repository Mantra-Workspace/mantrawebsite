import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Pipette, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Checkbox, confirmed } from "@/components/mantra/blocks";
import { Select } from "@/components/mantra/controls";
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
import { hasRole, ROLE_PERMS, type WorkspaceRole } from "@/lib/mantra/roles";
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

/** Ready-made starting points, so nobody has to begin with an empty form. */
const IDEAS: { name: string; text: string; perms: Perm[] }[] = [
  {
    name: "Trainer",
    text: "Plans trainings and signs up for slots",
    perms: ["sessions", "attend"],
  },
  {
    name: "Event Host",
    text: "Plans events and posts about them",
    perms: ["sessions", "announce"],
  },
  {
    name: "Moderation Team",
    text: "Opens cases and reviews punishments",
    perms: ["moderation", "review"],
  },
];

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
        text="Make a role, choose who gets it, and the bot gives those people the matching role in Discord."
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
  const holders = (r: Pick<WorkspaceRole, "ranks" | "people">) =>
    people.filter((m) => hasRole(r, { userId: m.user_id, rank: m.roblox_rank }));
  const saved = draft?.id ? list.find((r) => r.id === draft.id) : null;
  const dirty = !!draft && sorted(draft) !== sorted(saved ? toDraft(saved) : BLANK);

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
    setDraft(next);
  };

  return (
    <>
      <DiscordStatus ws={ws} />
      {!list.length && !draft ? (
        <section className="card section-card roles-first">
          <h2>Make your first role</h2>
          <p className="muted">Start from one of these and change anything, or make your own.</p>
          <div className="roles-ideas">
            {IDEAS.map((i) => (
              <button
                key={i.name}
                type="button"
                onClick={() => setDraft({ ...BLANK, name: i.name, perms: i.perms })}
              >
                <strong>{i.name}</strong>
                <small>{i.text}</small>
              </button>
            ))}
            <button type="button" onClick={() => setDraft(BLANK)}>
              <strong>Something else</strong>
              <small>Start with an empty role</small>
            </button>
          </div>
        </section>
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
            {list.map((r) => {
              const n = holders(r).length;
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
                      {n} {n === 1 ? "person" : "people"}
                      {r.sync_note ? ", needs a look" : ""}
                    </small>
                  </span>
                </button>
              );
            })}
          </aside>
          {draft ? (
            <RoleEditor
              key={draft.id ?? "new"}
              ws={ws}
              draft={draft}
              set={(p) => setDraft((d) => (d ? { ...d, ...p } : d))}
              saved={saved ?? null}
              dirty={dirty}
              members={people}
              ranks={(group.data?.roles ?? [])
                .filter((r) => r.rank > 0)
                .sort((a, b) => b.rank - a.rank)}
              holders={holders(draft).length}
              onSaved={(id) => setDraft((d) => (d ? { ...d, id } : d))}
              onClose={() => void open(null)}
              onDeleted={() => setDraft(null)}
            />
          ) : (
            <section className="card roles-pick">
              <strong>Pick a role to change it</strong>
              <p className="muted">Or press New role to make another one.</p>
            </section>
          )}
        </div>
      )}
    </>
  );
}

const Dot = ({ color }: { color: number }) => (
  <span
    className={`role-dot ${color ? "" : "is-none"}`}
    style={color ? { background: toHex(color) } : undefined}
  />
);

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
  const last = jobs.data?.find((j) => (j.kind as string) === "workspace_roles");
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
  ranks: { id: number; name: string; rank: number }[];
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
