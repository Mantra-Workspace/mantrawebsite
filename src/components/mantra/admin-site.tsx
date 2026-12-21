import { useEffect, useState } from "react";
import { Link, useBlocker } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Check,
  Crown,
  ExternalLink,
  Pencil,
  Plus,
  Trash2,
  UsersRound,
  ImageIcon,
  X,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { Avatar, Empty, ErrorNote, Field, Modal, Spinner, Toggle, timeAgo } from "./ui";
import { Select } from "./controls";
import { adminUsers, adminWorkspaces } from "@/lib/mantra/admin.functions";
import {
  adminBroadcast,
  listIconReviews,
  reviewIcon,
  adminDeleteTeamMember,
  adminSaveSitePage,
  adminSaveTeamMember,
  adminUpdateSiteConfig,
  getSiteConfig,
  getSitePage,
  listTeam,
  type LegalSlug,
  type SiteConfig,
  type TeamMember,
} from "@/lib/mantra/platform.functions";
import { Checkbox, SaveBar, confirmed } from "./blocks";
import { LEGAL_DEFAULTS } from "@/lib/mantra/legal-defaults";
import { GlassButton, GlassCard } from "@/components/liquid-glass";

// Admin portal sections for running the site itself: switches, the team page and legal pages.

function useSiteConfigAdmin() {
  const load = useServerFn(getSiteConfig);
  const save = useServerFn(adminUpdateSiteConfig);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["site-config"], queryFn: () => load() });
  const m = useMutation({
    mutationFn: (patch: Parameters<typeof save>[0]["data"]) => save({ data: patch }),
    onSuccess: () => {
      toast.success("Saved.");
      void client.invalidateQueries();
    },
    onError: (e) => toast.error(e.message),
  });
  return { q, m };
}

/** Maintenance mode, sign-up and workspace switches, and plan prices. */
export function SiteTab() {
  const { q, m } = useSiteConfigAdmin();
  const [patch, setPatch] = useState<Partial<SiteConfig>>({});
  const [shake, setShake] = useState(0);
  const base = q.data;
  const changed = base
    ? (Object.fromEntries(
        Object.entries(patch).filter(
          ([k, v]) => v !== (base as unknown as Record<string, unknown>)[k],
        ),
      ) as Partial<SiteConfig>)
    : {};
  const dirty = Object.keys(changed).length > 0;
  useBlocker({
    shouldBlockFn: () => {
      // Leaving this page (or switching portal page) would lose the draft.
      if (!dirty) return false;
      setShake((n) => n + 1);
      return true;
    },
    enableBeforeUnload: dirty,
  });
  if (q.error) return <ErrorNote error={q.error} />;
  if (!base) return <Spinner />;
  const c = { ...base, ...patch };
  const set = (p: Partial<SiteConfig>) => setPatch((cur) => ({ ...cur, ...p }));
  const valid = c.maintenance_message.trim().length >= 3;

  return (
    <div className="portal-stack">
      <GlassCard className={`card section-card ${c.maintenance_mode ? "is-warn" : ""} rounded-[20px]`}>
        <div className="card-head">
          <div>
            <h2>Maintenance mode</h2>
            <p>
              Everyone except site admins sees a maintenance page. Admins can still use the whole
              site and this portal.
            </p>
          </div>
          <Toggle
            label="Maintenance mode"
            checked={c.maintenance_mode}
            onChange={(v) => set({ maintenance_mode: v })}
          />
        </div>
        <Field label="Message on the maintenance page">
          <textarea
            rows={2}
            value={c.maintenance_message}
            maxLength={300}
            onChange={(e) => set({ maintenance_message: e.target.value })}
          />
        </Field>
      </GlassCard>

      <GlassCard className="card section-card rounded-[20px]">
        <div className="card-head">
          <div>
            <h2>Global switches</h2>
            <p>Pause parts of Mantra without taking the whole site down.</p>
          </div>
        </div>
        <div className="settings-list">
          <div className="setting">
            <div>
              <strong>New accounts</strong>
              <p>People who have never signed in before can create an account.</p>
            </div>
            <Toggle
              label="New accounts"
              checked={c.signups_enabled}
              onChange={(v) => set({ signups_enabled: v })}
            />
          </div>
          <div className="setting">
            <div>
              <strong>New workspaces</strong>
              <p>Anyone can create a workspace. Admins always can.</p>
            </div>
            <Toggle
              label="New workspaces"
              checked={c.workspace_creation_enabled}
              onChange={(v) => set({ workspace_creation_enabled: v })}
            />
          </div>
        </div>
      </GlassCard>

      <div className="note note-info">
        <strong>Looking for prices?</strong>
        <span>
          Prices, limits and features for every plan are on the{" "}
          <Link to="/admin" search={{ tab: "plans" } as never} className="link">
            Plans
          </Link>{" "}
          page.
        </span>
      </div>

      <SaveBar
        dirty={dirty}
        saving={m.isPending}
        shake={shake}
        onSave={() => {
          if (!valid) {
            toast.error("Write a maintenance message first.");
            return;
          }
          m.mutate(
            Object.fromEntries(
              Object.entries(changed).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]),
            ),
            { onSuccess: () => setPatch({}) },
          );
        }}
        onDiscard={() => setPatch({})}
      />
    </div>
  );
}

/** The official Mantra workspace: Mantra's own Discord server and Roblox group, run like any workspace. */
export function MantraWorkspaceTab() {
  const { q, m } = useSiteConfigAdmin();
  const loadWs = useServerFn(adminWorkspaces);
  const ws = useQuery({
    queryKey: ["admin-workspaces", ""],
    queryFn: () => loadWs({ data: { search: "" } }),
  });
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <Spinner />;
  const c = q.data;
  return (
    <div className="portal-stack">
      <GlassCard className="card section-card rounded-[20px]">
        <div className="card-head">
          <div>
            <h2>Mantra server and group</h2>
            <p>
              The workspace used to moderate the Mantra Discord server, and the Mantra Roblox group
              once it's ready. It also shows on the Mantra page as the official community.
            </p>
          </div>
        </div>
        <Field label="Workspace" block>
          <Select
            value={c.official_workspace_id ?? "none"}
            onChange={(v) => m.mutate({ official_workspace_id: v === "none" ? null : v })}
            searchable
            options={[
              { value: "none", label: "None" },
              ...(ws.data ?? []).map((w) => ({
                value: w.id,
                label: w.name,
                ...(w.roblox_group_name ? { hint: w.roblox_group_name } : {}),
              })),
            ]}
          />
        </Field>
        {c.official ? (
          <div className="official-admin">
            {(c.official.icon_url ?? c.official.roblox_group_icon) ? (
              <img src={c.official.icon_url ?? c.official.roblox_group_icon ?? ""} alt="" />
            ) : (
              <span />
            )}
            <div className="list-grow">
              <strong>{c.official.name}</strong>
              <small>
                {[
                  c.official.roblox_group_name,
                  c.official.discord_guild_name,
                  `${c.official.member_count} on the team`,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </small>
            </div>
            <GlassButton asChild material="clear" className="btn btn-outline btn-sm"><Link
              to="/w/$workspaceId/bot"
              params={{ workspaceId: c.official.id }}
              className="btn btn-outline btn-sm"
            >
              Server config
            </Link></GlassButton>
            <GlassButton asChild material="tinted" className="btn btn-light btn-sm"><Link
              to="/w/$workspaceId/settings"
              params={{ workspaceId: c.official.id }}
              className="btn btn-light btn-sm"
            >
              Roblox group
            </Link></GlassButton>
          </div>
        ) : (
          <p className="muted">
            No workspace picked. Create one for Mantra's Roblox group from the dashboard, then pick
            it here.
          </p>
        )}
      </GlassCard>
    </div>
  );
}

type TeamDraft = {
  id?: string;
  user_id: string;
  name: string;
  avatar_url: string | null;
  role: string;
  bio: string;
  link: string;
  is_founder: boolean;
  position: number;
};

/**
 * The people on the Mantra page. Each one is a real Mantra account: pick who, then set
 * their role, bio and badge. Name and picture always come from their account.
 */
export function TeamTab() {
  const load = useServerFn(listTeam);
  const save = useServerFn(adminSaveTeamMember);
  const remove = useServerFn(adminDeleteTeamMember);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["site-team"], queryFn: () => load() });
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState<TeamDraft | null>(null);
  const done = () => void client.invalidateQueries();
  const saveM = useMutation({
    mutationFn: (v: TeamDraft) =>
      save({
        data: {
          ...(v.id ? { id: v.id } : {}),
          user_id: v.user_id,
          role: v.role,
          bio: v.bio.trim() || null,
          link: v.link.trim() || null,
          is_founder: v.is_founder,
          position: v.position,
        },
      }),
    onSuccess: () => {
      toast.success("Saved.");
      setEditing(null);
      done();
    },
    onError: (e) => toast.error(e.message),
  });
  const delM = useMutation({
    mutationFn: (id: string) => remove({ data: { id } }),
    onSuccess: done,
    onError: (e) => toast.error(e.message),
  });
  const onTeam = new Set((q.data ?? []).map((p) => p.user_id).filter(Boolean));

  return (
    <div className="portal-stack">
      <div className="section-row">
        <p className="muted">
          Shown on the Mantra page under "Meet the team behind Mantra". Founders come first.
        </p>
        <div className="page-actions">
          <GlassButton asChild material="clear" className="btn btn-ghost btn-sm"><Link to="/mantra" hash="team" className="btn btn-ghost btn-sm" target="_blank">
            <ExternalLink size={14} /> View page
          </Link></GlassButton>
          <GlassButton material="tinted" type="submit" className="btn btn-light btn-sm" onClick={() => setPicking(true)}>
            <Plus size={14} /> Add to team
          </GlassButton>
        </div>
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data ? (
        <Spinner />
      ) : !q.data.length ? (
        <Empty
          icon={<UsersRound size={22} />}
          title="No one on the team page yet"
          text="Add the founders first, then everyone who runs the site."
        />
      ) : (
        <div className="team-admin">
          {q.data.map((p) => (
            <div key={p.id} className="team-admin-row">
              <Avatar name={p.name} src={p.avatar_url} size={44} />
              <div className="list-grow">
                <strong>
                  {p.name}{" "}
                  {p.is_founder && (
                    <span className="team-founder">
                      <Crown size={11} /> Founder
                    </span>
                  )}
                </strong>
                <small>
                  {p.role}
                  {!p.user_id && ", not linked to an account, edit to pick one"}
                </small>
              </div>
              <GlassButton material="clear" type="submit"
                className="btn btn-ghost btn-sm"
                aria-label="Edit"
                onClick={() =>
                  p.user_id
                    ? setEditing({
                        id: p.id,
                        user_id: p.user_id,
                        name: p.name,
                        avatar_url: p.avatar_url,
                        role: p.role,
                        bio: p.bio ?? "",
                        link: p.link ?? "",
                        is_founder: p.is_founder,
                        position: p.position,
                      })
                    : setPicking(true)
                }
              >
                <Pencil size={14} />
              </GlassButton>
              <GlassButton material="clear" type="submit"
                className="btn btn-ghost btn-sm"
                aria-label="Remove"
                onClick={() =>
                  void confirmed(`Remove ${p.name}?`, {
                    body: "They come off the team page straight away. Their account isn't touched.",
                    confirmLabel: "Remove",
                    danger: true,
                  }).then((ok) => ok && delM.mutate(p.id))
                }
              >
                <Trash2 size={14} />
              </GlassButton>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={picking}
        onClose={() => setPicking(false)}
        title="Add to team"
        description="Pick someone who has signed in to Mantra. Their name and picture come from their account."
      >
        <AccountPicker
          exclude={onTeam}
          onPick={(u) => {
            setPicking(false);
            setEditing({
              user_id: u.id,
              name: u.display_name ?? u.roblox_username ?? "Account",
              avatar_url: u.avatar_url,
              role: "",
              bio: "",
              link: "",
              is_founder: false,
              position: (q.data?.length ?? 0) * 10,
            });
          }}
        />
      </Modal>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? "Edit team member" : "Their role"}
        description="What people see on the Mantra page."
      >
        {editing && (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              saveM.mutate(editing);
            }}
          >
            <span className="terms-pill">
              <Avatar name={editing.name} src={editing.avatar_url} size={32} />
              {editing.name}
            </span>
            <Field label="Role" hint="For example Founder, Developer, Head of support">
              <input
                required
                autoFocus
                maxLength={60}
                value={editing.role}
                onChange={(e) => setEditing({ ...editing, role: e.target.value })}
              />
            </Field>
            <Field label="Short bio">
              <textarea
                rows={2}
                maxLength={300}
                value={editing.bio}
                onChange={(e) => setEditing({ ...editing, bio: e.target.value })}
              />
            </Field>
            <div className="form-row">
              <Field label="Profile link">
                <input
                  type="url"
                  value={editing.link}
                  onChange={(e) => setEditing({ ...editing, link: e.target.value })}
                />
              </Field>
              <Field label="Order" hint="Lower numbers show first">
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={editing.position}
                  onChange={(e) => setEditing({ ...editing, position: Number(e.target.value) })}
                />
              </Field>
            </div>
            <Checkbox
              checked={editing.is_founder}
              onChange={(v) => setEditing({ ...editing, is_founder: v })}
              label="Founder"
              hint="Shown first, with a founder badge."
            />
            <div className="form-actions">
              <GlassButton material="clear" type="button" className="btn btn-outline" onClick={() => setEditing(null)}>
                Cancel
              </GlassButton>
              <GlassButton material="tinted" type="submit" className="btn btn-light" disabled={saveM.isPending || !editing.role.trim()}>
                {editing.id ? "Save" : "Add to team"}
              </GlassButton>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

type Account = {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  roblox_username: string | null;
};

/** Search accounts that have signed in to Mantra. */
function AccountPicker({
  onPick,
  exclude,
}: {
  onPick: (a: Account) => void;
  exclude: Set<string | null>;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setQuery(search.trim()), 250);
    return () => window.clearTimeout(t);
  }, [search]);
  const load = useServerFn(adminUsers);
  const q = useQuery({
    queryKey: ["admin-users", query],
    queryFn: () => load({ data: { search: query } }),
  });
  const people = (q.data ?? []).filter((u) => !exclude.has(u.id)).slice(0, 30);
  return (
    <div className="form">
      <input
        autoFocus
        placeholder="Search by name or Roblox username"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : q.isPending ? (
        <Spinner />
      ) : people.length ? (
        <div className="account-list">
          {people.map((u, i) => (
            <button
              key={u.id}
              type="button"
              className="account-option"
              style={{ animationDelay: `${Math.min(i, 10) * 30}ms` }}
              onClick={() => onPick(u)}
            >
              <Avatar name={u.display_name ?? "?"} src={u.avatar_url} size={38} />
              <span className="list-grow">
                <strong>{u.display_name ?? "No name"}</strong>
                <small>
                  {[u.roblox_username && `@${u.roblox_username}`, `joined ${timeAgo(u.created_at)}`]
                    .filter(Boolean)
                    .join(", ")}
                </small>
              </span>
              <Plus size={16} />
            </button>
          ))}
        </div>
      ) : (
        <p className="muted">
          {query || !(q.data ?? []).length
            ? "No accounts match. They need to sign in to Mantra once first."
            : "Everyone who has signed in is already on the team page."}
        </p>
      )}
    </div>
  );
}

/** Edit the Privacy Policy and Terms of Service. Empty text means the built-in version shows. */
export function LegalTab() {
  const [slug, setSlug] = useState<LegalSlug>("privacy");
  const load = useServerFn(getSitePage);
  const save = useServerFn(adminSaveSitePage);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["site-page", slug], queryFn: () => load({ data: { slug } }) });
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  useEffect(() => {
    if (q.isPending) return;
    // Nothing published yet: start from the text the site already shows.
    const saved = q.data?.body?.trim() ? q.data : null;
    setTitle(saved?.title ?? LEGAL_DEFAULTS[slug].title);
    setBody(saved?.body ?? LEGAL_DEFAULTS[slug].body);
  }, [q.data, q.isPending, slug]);
  const m = useMutation({
    mutationFn: () => save({ data: { slug, title, body } }),
    onSuccess: () => {
      toast.success("Published.");
      void client.invalidateQueries();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="portal-stack">
      <div className="section-row">
        <div className="segmented" role="tablist">
          {(["privacy", "terms"] as const).map((s) => (
            <button
              key={s}
              role="tab"
              aria-selected={slug === s}
              className={slug === s ? "is-active" : ""}
              onClick={() => setSlug(s)}
            >
              {s === "privacy" ? "Privacy Policy" : "Terms of Service"}
            </button>
          ))}
        </div>
        <GlassButton asChild material="clear" className="btn btn-ghost btn-sm"><Link
          to={slug === "privacy" ? "/privacy" : "/terms"}
          target="_blank"
          className="btn btn-ghost btn-sm"
        >
          <ExternalLink size={14} /> View page
        </Link></GlassButton>
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : q.isPending ? (
        <Spinner />
      ) : (
        <GlassCard className="card section-card rounded-[20px]">
          <Field label="Title">
            <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field
            label="Text"
            hint="Plain text. Start a line with # for a heading, ## for a smaller heading and - for a list item. Leave a blank line between paragraphs."
          >
            <textarea
              className="legal-editor"
              rows={22}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </Field>
          <div className="form-actions">
            <span className="muted">
              {q.data?.updated_at
                ? `Last published ${timeAgo(q.data.updated_at)}`
                : "Using the built-in text"}
            </span>
            <GlassButton material="tinted" type="submit"
              className="btn btn-light"
              disabled={m.isPending || title.trim().length < 2}
              onClick={() => m.mutate()}
            >
              Publish
            </GlassButton>
          </div>
        </GlassCard>
      )}
    </div>
  );
}

/** Workspace pictures waiting for a look. Approving puts the picture live; declining tells the owner why. */
export function PicturesTab() {
  const load = useServerFn(listIconReviews);
  const review = useServerFn(reviewIcon);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["icon-reviews"], queryFn: () => load(), refetchInterval: 30000 });
  const [declining, setDeclining] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const m = useMutation({
    mutationFn: (v: { workspaceId: string; approve: boolean; note?: string }) =>
      review({ data: v }),
    onSuccess: (_r, v) => {
      toast.success(
        v.approve ? "Approved. It's live now." : "Declined. The owner has been told why.",
      );
      setDeclining(null);
      setNote("");
      void client.invalidateQueries();
    },
    onError: (e) => toast.error(e.message),
  });
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <Spinner />;
  if (!q.data.length)
    return (
      <Empty
        icon={<ImageIcon size={22} />}
        title="Nothing to review"
        text="New workspace pictures show up here before they go live."
      />
    );
  return (
    <div className="pic-grid">
      {q.data.map((r) => (
        <article key={r.id} className="pic-card">
          <div className="pic-compare">
            <figure>
              {r.icon_url ? <img src={r.icon_url} alt="" /> : <span />}
              <figcaption>Now</figcaption>
            </figure>
            <figure className="is-new">
              <img src={r.pending_icon_url} alt={`New picture for ${r.name}`} />
              <figcaption>New</figcaption>
            </figure>
          </div>
          <strong>{r.name}</strong>
          <small>
            {[
              r.roblox_group_name,
              r.owner_name && `by ${r.owner_name}`,
              r.icon_submitted_at && timeAgo(r.icon_submitted_at),
            ]
              .filter(Boolean)
              .join(", ")}
          </small>
          {declining === r.id ? (
            <div className="pic-decline">
              <input
                autoFocus
                placeholder="Why? The owner sees this."
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <div className="blk-actions">
                <button
                  className="blk-btn blk-btn-soft blk-btn-sm"
                  onClick={() => setDeclining(null)}
                >
                  Cancel
                </button>
                <button
                  className="blk-btn blk-btn-danger blk-btn-sm"
                  disabled={m.isPending}
                  onClick={() => m.mutate({ workspaceId: r.id, approve: false, note })}
                >
                  Decline
                </button>
              </div>
            </div>
          ) : (
            <div className="blk-actions">
              <button
                className="blk-btn blk-btn-soft blk-btn-sm"
                onClick={() => setDeclining(r.id)}
              >
                <X size={15} /> Decline
              </button>
              <button
                className="blk-btn blk-btn-sm"
                disabled={m.isPending}
                onClick={() => m.mutate({ workspaceId: r.id, approve: true })}
              >
                <Check size={15} /> Approve
              </button>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}

const STYLES: { value: "info" | "update" | "warning" | "success"; label: string; text: string }[] =
  [
    { value: "update", label: "Update", text: "Something new on Mantra" },
    { value: "info", label: "Info", text: "Good to know" },
    { value: "warning", label: "Heads up", text: "Downtime or a change to plan for" },
    { value: "success", label: "Good news", text: "Something to celebrate" },
  ];

/** Send a message from the Mantra team to people's inboxes (and phones, if they turned push on). */
export function MessagesTab() {
  const send = useServerFn(adminBroadcast);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");
  const [style, setStyle] = useState<(typeof STYLES)[number]["value"]>("update");
  const [audience, setAudience] = useState<"everyone" | "owners" | "team">("everyone");
  const m = useMutation({
    mutationFn: () =>
      send({
        data: { title, style, audience, ...(body ? { body } : {}), ...(link ? { link } : {}) },
      }),
    onSuccess: (r) => {
      toast.success(
        `Sent to ${r.sent.toLocaleString("en-US")} ${r.sent === 1 ? "person" : "people"}.`,
      );
      setTitle("");
      setBody("");
      setLink("");
    },
    onError: (e) => toast.error(e.message),
  });
  const audienceLabel = {
    everyone: "everyone",
    owners: "every workspace owner",
    team: "the Mantra team",
  }[audience];
  return (
    <div className="portal-stack msg-compose">
      <GlassCard className="card section-card rounded-[20px]">
        <div className="card-head">
          <div>
            <h2>New message</h2>
            <p>
              Lands in their inbox, and on their phone or computer if they turned notifications on.
              For a banner on the dashboard, use Announcements instead.
            </p>
          </div>
        </div>
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void confirmed(`Send to ${audienceLabel}?`, {
              body: "You can't take it back once it's sent.",
              confirmLabel: "Send",
            }).then((ok) => ok && m.mutate());
          }}
        >
          <Field label="Style" block>
            <div className="style-picker">
              {STYLES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  className={`style-option style-${s.value} ${style === s.value ? "is-on" : ""}`}
                  onClick={() => setStyle(s.value)}
                >
                  <span className="style-dot" />
                  <strong>{s.label}</strong>
                  <small>{s.text}</small>
                </button>
              ))}
            </div>
          </Field>
          <Field label="Title">
            <input
              required
              minLength={2}
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <Field
            label="Message"
            hint="Optional. Keep it short; a couple of lines reads best on a phone."
          >
            <textarea
              rows={3}
              maxLength={600}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </Field>
          <div className="form-row">
            <Field label="Opens" hint="A page on Mantra, like /pricing. Optional.">
              <input
                value={link}
                maxLength={300}
                placeholder="/dashboard"
                onChange={(e) => setLink(e.target.value)}
              />
            </Field>
            <Field label="Send to" block>
              <Select
                value={audience}
                onChange={setAudience}
                options={[
                  { value: "everyone", label: "Everyone" },
                  { value: "owners", label: "Workspace owners" },
                  { value: "team", label: "The Mantra team" },
                ]}
              />
            </Field>
          </div>
          <div className="msg-preview">
            <span className="muted">Preview</span>
            <div className={`inbox-row is-unread is-broadcast style-${style}`}>
              <span className="list-grow">
                <span className="broadcast-tag">
                  <span className="style-dot" /> {STYLES.find((s) => s.value === style)?.label},
                  Mantra
                </span>
                <strong>{title || "Your title"}</strong>
                {body && <small>{body}</small>}
              </span>
            </div>
          </div>
          <div className="form-actions">
            <GlassButton material="tinted" type="submit" className="btn btn-light" disabled={m.isPending || title.trim().length < 2}>
              {m.isPending ? "Sending…" : "Send message"}
            </GlassButton>
          </div>
        </form>
      </GlassCard>
    </div>
  );
}
