import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import {
  Check,
  Circle,
  Gavel,
  LayoutGrid,
  LifeBuoy,
  Search,
  ShieldCheck,
  Trash2,
  UsersRound,
} from "lucide-react";
import { toast } from "sonner";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { SiteNav } from "@/components/mantra/site-chrome";
import { useDisplayName } from "@/components/mantra/user-menu";
import { Avatar, ErrorNote, Field, Spinner, timeAgo } from "@/components/mantra/ui";
import {
  adminDeleteWorkspace,
  adminOverview,
  adminSetAdmin,
  adminSetPlan,
  adminUsers,
  adminWorkspaces,
  getMe,
} from "@/lib/mantra/admin.functions";
import { adminSetupStatus, adminUpdateSettings } from "@/lib/mantra/setup.functions";
import { listSupportTickets } from "@/lib/mantra/support.functions";
import { TicketList, TicketThread } from "@/components/mantra/support";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [{ title: "Admin | Mantra" }, { name: "robots", content: "noindex" }],
  }),
  component: AdminPage,
});

type Tab = "setup" | "overview" | "support" | "users" | "workspaces";

function AdminPage() {
  const { user, ready } = useMantraAuth();
  const navigate = useNavigate();
  const me = useServerFn(getMe);
  const meQ = useQuery({ queryKey: ["me", user?.id], queryFn: () => me(), enabled: !!user });
  const [tab, setTab] = useState<Tab | null>(null);
  const loadSetup = useServerFn(adminSetupStatus);
  const setupQ = useQuery({
    queryKey: ["admin", "setup"],
    queryFn: () => loadSetup(),
    enabled: meQ.data?.isAdmin === true,
  });
  // The Setup tab exists only until everything is configured (or an admin hides it).
  const showSetup = !!setupQ.data && !setupQ.data.complete && !setupQ.data.dismissed;
  // Configure is always there; it opens first while setup isn't finished.
  const tabs: Tab[] = ["overview", "support", "users", "workspaces", "setup"];
  const current: Tab = tab && tabs.includes(tab) ? tab : showSetup ? "setup" : "overview";

  useEffect(() => {
    if (ready && !user) navigate({ to: "/auth", search: { next: "/admin" } });
  }, [ready, user, navigate]);

  return (
    <div className="dash">
      <SiteNav />
      <main className="dash-main">
        {!ready || meQ.isPending ? (
          <Spinner />
        ) : !meQ.data?.isAdmin ? (
          <div className="empty">
            <h3>Page not found</h3>
            <p>This page doesn't exist or you don't have access to it.</p>
            <Link to="/dashboard" className="btn btn-light btn-sm">
              Back to workspaces
            </Link>
          </div>
        ) : (
          <>
            <AdminHero />
            <div className="section-row admin-tabs">
              <h2>Manage</h2>
              <div className="segmented" role="tablist">
                {tabs.map((t) => (
                  <button
                    key={t}
                    role="tab"
                    aria-selected={current === t}
                    className={current === t ? "is-active" : ""}
                    onClick={() => setTab(t)}
                  >
                    {tabLabel[t]}
                  </button>
                ))}
              </div>
            </div>
            {current === "setup" && <SetupTab />}
            {current === "overview" && <Overview />}
            {current === "support" && <AdminSupport />}
            {current === "users" && <Users myId={meQ.data.userId} />}
            {current === "workspaces" && <Workspaces />}
          </>
        )}
      </main>
    </div>
  );
}

function SetupTab() {
  const load = useServerFn(adminSetupStatus);
  const update = useServerFn(adminUpdateSettings);
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["admin", "setup"],
    queryFn: () => load(),
    refetchInterval: 15000,
  });
  const [clientId, setClientId] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (v: { discordClientId: string | null; dismiss: boolean }) => update({ data: v }),
    onSuccess: (_r, v) => {
      toast.success("Saved.");
      client.invalidateQueries({ queryKey: ["admin", "setup"] });
      client.invalidateQueries({ queryKey: ["site-settings"] });
    },
    onError: (e) => toast.error(e.message),
  });
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <Spinner />;
  const done = q.data.checks.filter((c) => c.done).length;
  return (
    <div className="two-col">
      <section className="card">
        <div className="card-head">
          <div>
            <h2>{q.data.complete ? "All set" : "Finish setting up Mantra"}</h2>
            <p>
              {q.data.complete
                ? "Sign-in, the bot and the database are all working."
                : `${done} of ${q.data.checks.length} done.`}
            </p>
          </div>
        </div>
        {q.data.checks.map((c) => (
          <div key={c.id} className={`setup-check ${c.done ? "is-done" : ""}`}>
            {c.done ? <Check size={17} /> : <Circle size={17} />}
            <div>
              <strong>{c.label}</strong>
              <p>{c.help}</p>
            </div>
          </div>
        ))}
      </section>
      <section className="card">
        <div className="card-head">
          <div>
            <h2>Discord bot</h2>
            <p>Used for the "Invite bot" button in every workspace.</p>
          </div>
        </div>
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({
              discordClientId: (clientId ?? q.data.discordClientId) || null,
              dismiss: false,
            });
          }}
        >
          <Field
            label="Application ID"
            hint="Discord Developer Portal → your app → General Information. This is public, not a secret."
          >
            <input
              value={clientId ?? q.data.discordClientId}
              onChange={(e) => setClientId(e.target.value.replace(/\D/g, ""))}
              inputMode="numeric"
              placeholder="123456789012345678"
            />
          </Field>
          <p className="field-hint">
            The bot token and the Supabase service key are secrets. They go in the bot's own .env
            file on the server that runs it, never on this website.
          </p>
          <div className="form-actions">
            <button className="btn btn-light" disabled={save.isPending}>
              Save
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

const tabLabel: Record<Tab, string> = {
  setup: "Configure",
  overview: "Activity",
  support: "Support",
  users: "Accounts",
  workspaces: "Workspaces",
};

function AdminHero() {
  const { name, avatar } = useDisplayName();
  const load = useServerFn(adminOverview);
  const q = useQuery({ queryKey: ["admin", "overview"], queryFn: () => load() });
  const d = q.data;
  const stats = [
    { label: "Accounts", value: d?.users, icon: UsersRound },
    { label: "Workspaces", value: d?.workspaces, icon: LayoutGrid },
    { label: "Open tickets", value: d?.open_tickets, icon: LifeBuoy },
    { label: "Mod cases this week", value: d?.mod_cases_7d, icon: Gavel },
  ];
  return (
    <section className="portal-hero">
      <div className="portal-hero-top">
        <Avatar name={name} src={avatar} size={64} />
        <div>
          <span className="eyebrow">Admin portal</span>
          <h1>
            Hey, <span className="grad-name">{name.split(" ")[0]}</span>
          </h1>
          <p>Everything happening across Mantra, in one place.</p>
        </div>
      </div>
      <div className="portal-stats">
        {stats.map((s) => (
          <div key={s.label} className="portal-stat">
            <s.icon size={17} />
            <strong>{s.value === undefined ? "–" : s.value.toLocaleString()}</strong>
            <span>{s.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function AdminSupport() {
  const load = useServerFn(listSupportTickets);
  const [filter, setFilter] = useState<"open" | "answered" | "closed" | "all">("open");
  const [openId, setOpenId] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["support-tickets", "all"],
    queryFn: () => load({ data: { scope: "all" } }),
    refetchInterval: 15000,
  });
  if (openId) return <TicketThread id={openId} onBack={() => setOpenId(null)} asStaff />;
  const all = q.data ?? [];
  const shown = all.filter((t) => filter === "all" || t.status === filter);
  const count = (s: "open" | "answered" | "closed") => all.filter((t) => t.status === s).length;
  return (
    <div className="page-wide">
      <div className="segmented" role="tablist">
        {(
          [
            ["open", `Waiting on staff (${count("open")})`],
            ["answered", `Replied (${count("answered")})`],
            ["closed", `Finished (${count("closed")})`],
            ["all", "All"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={filter === k}
            className={filter === k ? "is-active" : ""}
            onClick={() => setFilter(k)}
          >
            {label}
          </button>
        ))}
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data ? (
        <Spinner />
      ) : !shown.length ? (
        <div className="empty">
          <h3>Nothing here</h3>
          <p>{filter === "open" ? "No one is waiting on a reply." : "No tickets in this list."}</p>
        </div>
      ) : (
        <TicketList tickets={shown} onOpen={setOpenId} showOpener />
      )}
    </div>
  );
}

function Overview() {
  const load = useServerFn(adminOverview);
  const q = useQuery({ queryKey: ["admin", "overview"], queryFn: () => load() });
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <Spinner />;
  const stats = [
    ["Accounts", q.data.users],
    ["Workspaces", q.data.workspaces],
    ["Verified Discord members", q.data.verified],
    ["Servers with the bot", q.data.bots],
    ["Activity this week (hours)", Math.round(q.data.activity_minutes_7d / 60)],
    ["Admins", q.data.admins],
  ] as const;
  return (
    <div className="stat-grid stat-grid-3">
      {stats.map(([label, value]) => (
        <div key={label} className="stat">
          <span className="stat-label">{label}</span>
          <strong>{value.toLocaleString()}</strong>
        </div>
      ))}
    </div>
  );
}

function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="search">
      <Search size={15} />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search by name…"
        aria-label="Search"
      />
    </label>
  );
}

function Users({ myId }: { myId: string }) {
  const [search, setSearch] = useState("");
  const load = useServerFn(adminUsers);
  const setAdmin = useServerFn(adminSetAdmin);
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["admin", "users", search],
    queryFn: () => load({ data: { search } }),
  });
  const toggle = useMutation({
    mutationFn: (v: { userId: string; admin: boolean }) => setAdmin({ data: v }),
    onSuccess: (_r, v) => {
      toast.success(v.admin ? "Admin access given." : "Admin access removed.");
      client.invalidateQueries({ queryKey: ["admin"] });
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="page-wide">
      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} />
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data ? (
        <Spinner />
      ) : (
        <div className="table-wrap card">
          <table className="table">
            <thead>
              <tr>
                <th>Account</th>
                <th>Signed in with</th>
                <th>Joined</th>
                <th>Last seen</th>
                <th>Admin</th>
              </tr>
            </thead>
            <tbody>
              {q.data.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="person">
                      <Avatar name={u.display_name ?? "?"} src={u.avatar_url} />
                      <span>
                        <strong>
                          {u.display_name ?? "Unnamed"}
                          {u.id === myId ? " (you)" : ""}
                        </strong>
                        <small>{u.id.slice(0, 8)}</small>
                      </span>
                    </div>
                  </td>
                  <td className="cap">
                    {u.providers.map((p) => p.replace("custom:", "")).join(", ") || "None"}
                  </td>
                  <td className="muted">{timeAgo(u.created_at)}</td>
                  <td className="muted">
                    {u.last_sign_in_at ? timeAgo(u.last_sign_in_at) : "Never"}
                  </td>
                  <td>
                    {u.is_admin ? (
                      <button
                        className="btn btn-outline btn-sm"
                        disabled={u.id === myId || toggle.isPending}
                        onClick={() =>
                          confirm(
                            `Remove admin access from ${u.display_name ?? "this account"}?`,
                          ) && toggle.mutate({ userId: u.id, admin: false })
                        }
                      >
                        <ShieldCheck size={14} /> Admin
                      </button>
                    ) : (
                      <button
                        className="btn btn-ghost btn-sm"
                        disabled={toggle.isPending}
                        onClick={() =>
                          confirm(
                            `Give ${u.display_name ?? "this account"} full admin access to Mantra?`,
                          ) && toggle.mutate({ userId: u.id, admin: true })
                        }
                      >
                        Make admin
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!q.data.length && <p className="muted pad">No accounts match.</p>}
        </div>
      )}
      <p className="field-hint">
        New admins need to sign up first with Roblox or Discord, then show up in this list.
      </p>
    </div>
  );
}

function Workspaces() {
  const [search, setSearch] = useState("");
  const load = useServerFn(adminWorkspaces);
  const setPlan = useServerFn(adminSetPlan);
  const remove = useServerFn(adminDeleteWorkspace);
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["admin", "workspaces", search],
    queryFn: () => load({ data: { search } }),
  });
  const done = (msg: string) => () => {
    toast.success(msg);
    client.invalidateQueries({ queryKey: ["admin"] });
  };
  const plan = useMutation({
    mutationFn: (v: { workspaceId: string; plan: "free" | "pro" | "ultra" }) =>
      setPlan({ data: v }),
    onSuccess: done("Plan updated."),
    onError: (e) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: (workspaceId: string) => remove({ data: { workspaceId } }),
    onSuccess: done("Workspace deleted."),
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="page-wide">
      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} />
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data ? (
        <Spinner />
      ) : (
        <div className="table-wrap card">
          <table className="table">
            <thead>
              <tr>
                <th>Workspace</th>
                <th>Owner</th>
                <th>Members</th>
                <th>Bot</th>
                <th>Plan</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {q.data.map((w) => (
                <tr key={w.id}>
                  <td>
                    <div className="person">
                      <span>
                        <strong>{w.name}</strong>
                        <small>{w.roblox_group_name ?? "No group"}</small>
                      </span>
                    </div>
                  </td>
                  <td>{w.owner_name ?? "Unknown"}</td>
                  <td>{w.members}</td>
                  <td className="muted">{w.bot_connected_at ? "Connected" : "Not set up"}</td>
                  <td>
                    <select
                      aria-label="Plan"
                      value={w.plan}
                      onChange={(e) =>
                        plan.mutate({ workspaceId: w.id, plan: e.target.value as "free" })
                      }
                    >
                      <option value="free">Free</option>
                      <option value="pro">Pro</option>
                      <option value="ultra">Ultra</option>
                    </select>
                  </td>
                  <td>
                    <button
                      className="icon-btn bad"
                      aria-label="Delete workspace"
                      onClick={() =>
                        prompt(`Type "${w.name}" to delete this workspace for everyone`) ===
                          w.name && del.mutate(w.id)
                      }
                    >
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!q.data.length && <p className="muted pad">No workspaces match.</p>}
        </div>
      )}
    </div>
  );
}
