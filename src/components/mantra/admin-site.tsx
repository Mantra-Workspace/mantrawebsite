import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Crown, ExternalLink, Pencil, Plus, Trash2, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { Avatar, Empty, ErrorNote, Field, Modal, Spinner, Toggle, timeAgo } from "./ui";
import { Select } from "./controls";
import { adminWorkspaces } from "@/lib/mantra/admin.functions";
import {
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
import { confirmed } from "./blocks";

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
      client.invalidateQueries({ queryKey: ["site-config"] });
    },
    onError: (e) => toast.error(e.message),
  });
  return { q, m };
}

/** Maintenance mode, sign-up and workspace switches, and plan prices. */
export function SiteTab() {
  const { q, m } = useSiteConfigAdmin();
  const [message, setMessage] = useState("");
  const [pro, setPro] = useState("");
  const [ultra, setUltra] = useState("");
  useEffect(() => {
    if (!q.data) return;
    setMessage(q.data.maintenance_message);
    setPro(q.data.pro_price);
    setUltra(q.data.ultra_price);
  }, [q.data]);
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <Spinner />;
  const c = q.data;
  const set = (patch: Partial<SiteConfig>) => m.mutate(patch);

  return (
    <div className="portal-stack">
      <section className={`card section-card ${c.maintenance_mode ? "is-warn" : ""}`}>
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
            value={message}
            maxLength={300}
            onChange={(e) => setMessage(e.target.value)}
            onBlur={() =>
              message.trim().length >= 3 &&
              message !== c.maintenance_message &&
              set({ maintenance_message: message.trim() })
            }
          />
        </Field>
      </section>

      <section className="card section-card">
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
      </section>

      <section className="card section-card">
        <div className="card-head">
          <div>
            <h2>Plan prices</h2>
            <p>Shown on the pricing page and the home page. Payments aren't connected yet.</p>
          </div>
        </div>
        <div className="form-row">
          <Field label="Pro, per month">
            <input
              value={pro}
              maxLength={20}
              onChange={(e) => setPro(e.target.value)}
              onBlur={() => pro.trim() && pro !== c.pro_price && set({ pro_price: pro.trim() })}
            />
          </Field>
          <Field label="Ultra, per month">
            <input
              value={ultra}
              maxLength={20}
              onChange={(e) => setUltra(e.target.value)}
              onBlur={() =>
                ultra.trim() && ultra !== c.ultra_price && set({ ultra_price: ultra.trim() })
              }
            />
          </Field>
        </div>
      </section>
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
      <section className="card section-card">
        <div className="card-head">
          <div>
            <h2>Mantra's own workspace</h2>
            <p>
              Run Mantra's Discord server and Roblox group with Mantra itself: the bot, rank roles,
              sessions and staff, all in a normal workspace. Pick it here and it shows on the Mantra
              page as the official community.
            </p>
          </div>
        </div>
        <Field label="Official workspace" block>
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
            {c.official.roblox_group_icon ? (
              <img src={c.official.roblox_group_icon} alt="" />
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
                  .join(" · ")}
              </small>
            </div>
            <Link
              to="/w/$workspaceId/bot"
              params={{ workspaceId: c.official.id }}
              className="btn btn-outline btn-sm"
            >
              Server config
            </Link>
            <Link
              to="/w/$workspaceId/settings"
              params={{ workspaceId: c.official.id }}
              className="btn btn-light btn-sm"
            >
              Roblox group
            </Link>
          </div>
        ) : (
          <p className="muted">
            No workspace picked. Create one for Mantra's Roblox group from the dashboard, then pick
            it here.
          </p>
        )}
      </section>
    </div>
  );
}

const emptyMember = {
  name: "",
  role: "",
  bio: "",
  avatar_url: "",
  roblox_username: "",
  link: "",
  is_founder: false,
  position: 0,
};

/** The people on the Mantra page. */
export function TeamTab() {
  const load = useServerFn(listTeam);
  const save = useServerFn(adminSaveTeamMember);
  const remove = useServerFn(adminDeleteTeamMember);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["site-team"], queryFn: () => load() });
  const [editing, setEditing] = useState<(typeof emptyMember & { id?: string }) | null>(null);
  const done = () => client.invalidateQueries({ queryKey: ["site-team"] });
  const saveM = useMutation({
    mutationFn: (v: typeof emptyMember & { id?: string }) =>
      save({
        data: {
          ...(v.id ? { id: v.id } : {}),
          name: v.name,
          role: v.role,
          bio: v.bio.trim() || null,
          avatar_url: v.avatar_url.trim() || null,
          roblox_username: v.roblox_username.trim() || null,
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
  const open = (p?: TeamMember) =>
    setEditing(
      p
        ? {
            id: p.id,
            name: p.name,
            role: p.role,
            bio: p.bio ?? "",
            avatar_url: p.avatar_url ?? "",
            roblox_username: p.roblox_username ?? "",
            link: p.link ?? "",
            is_founder: p.is_founder,
            position: p.position,
          }
        : { ...emptyMember, position: (q.data?.length ?? 0) * 10 },
    );

  return (
    <div className="portal-stack">
      <div className="section-row">
        <p className="muted">
          Shown on the Mantra page under "Meet the team behind Mantra". Founders come first.
        </p>
        <div className="page-actions">
          <Link to="/mantra" hash="team" className="btn btn-ghost btn-sm" target="_blank">
            <ExternalLink size={14} /> View page
          </Link>
          <button className="btn btn-light btn-sm" onClick={() => open()}>
            <Plus size={14} /> Add person
          </button>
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
                <small>{p.role}</small>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => open(p)} aria-label="Edit">
                <Pencil size={14} />
              </button>
              <button
                className="btn btn-ghost btn-sm"
                aria-label="Remove"
                onClick={() =>
                  void confirmed(`Remove ${p.name}?`, {
                    body: "They come off the team page straight away.",
                    confirmLabel: "Remove",
                    danger: true,
                  }).then((ok) => ok && delM.mutate(p.id))
                }
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? "Edit team member" : "Add to the team"}
        description="Leave the picture empty to use their Roblox headshot."
      >
        {editing && (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              saveM.mutate(editing);
            }}
          >
            <div className="form-row">
              <Field label="Name">
                <input
                  required
                  maxLength={60}
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                />
              </Field>
              <Field label="Role" hint="For example Founder, Developer, Head of support">
                <input
                  required
                  maxLength={60}
                  value={editing.role}
                  onChange={(e) => setEditing({ ...editing, role: e.target.value })}
                />
              </Field>
            </div>
            <Field label="Short bio">
              <textarea
                rows={2}
                maxLength={300}
                value={editing.bio}
                onChange={(e) => setEditing({ ...editing, bio: e.target.value })}
              />
            </Field>
            <div className="form-row">
              <Field label="Roblox username">
                <input
                  maxLength={20}
                  value={editing.roblox_username}
                  onChange={(e) => setEditing({ ...editing, roblox_username: e.target.value })}
                />
              </Field>
              <Field label="Picture link (https)">
                <input
                  type="url"
                  value={editing.avatar_url}
                  onChange={(e) => setEditing({ ...editing, avatar_url: e.target.value })}
                />
              </Field>
            </div>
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
            <div className="setting">
              <div>
                <strong>Founder</strong>
                <p>Shown first with a founder badge.</p>
              </div>
              <Toggle
                label="Founder"
                checked={editing.is_founder}
                onChange={(v) => setEditing({ ...editing, is_founder: v })}
              />
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-outline" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button className="btn btn-light" disabled={saveM.isPending}>
                Save
              </button>
            </div>
          </form>
        )}
      </Modal>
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
    setTitle(q.data?.title ?? (slug === "privacy" ? "Privacy Policy" : "Terms of Service"));
    setBody(q.data?.body ?? "");
  }, [q.data, q.isPending, slug]);
  const m = useMutation({
    mutationFn: () => save({ data: { slug, title, body } }),
    onSuccess: () => {
      toast.success("Published.");
      client.invalidateQueries({ queryKey: ["site-page", slug] });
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
        <Link
          to={slug === "privacy" ? "/privacy" : "/terms"}
          target="_blank"
          className="btn btn-ghost btn-sm"
        >
          <ExternalLink size={14} /> View page
        </Link>
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : q.isPending ? (
        <Spinner />
      ) : (
        <section className="card section-card">
          <Field label="Title">
            <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field
            label="Text"
            hint="Plain text. Start a line with # for a heading and - for a list item. Leave it empty to show the built-in text."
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
            <button
              className="btn btn-light"
              disabled={m.isPending || title.trim().length < 2}
              onClick={() => m.mutate()}
            >
              Publish
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
