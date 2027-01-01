import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import {
  ChevronRight,
  Copy,
  Gamepad2,
  History as HistoryIcon,
  KeyRound,
  Plus,
  Power,
  RotateCw,
  Search,
  Server,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { asked, confirmed } from "@/components/mantra/blocks";
import { History, ServerView } from "@/components/mantra/freshway-parts";
import { NotFoundPage } from "@/components/mantra/not-found";
import { SiteNav } from "@/components/mantra/site-chrome";
import {
  Avatar,
  Empty,
  ErrorNote,
  formatMinutes,
  Modal,
  PageHeader,
  timeAgo,
  Toggle,
} from "@/components/mantra/ui";
import { useOrder } from "@/hooks/use-freshway-order";
import { FRESHWAY_PLACE_ID, GAMES, versionText, type OrderAction } from "@/lib/mantra/freshway";
import {
  freshwayAllow,
  freshwayAllowed,
  freshwayDisallow,
  freshwayFind,
  freshwayNetwork,
  freshwayNewKey,
  freshwayPeople,
  freshwaySetAccess,
  type FreshwayServer,
} from "@/lib/mantra/freshway.functions";

// A private page: it isn't linked anywhere, and people who aren't on its list see the normal
// "page not found". The server decides who is on the list.

export const Route = createFileRoute("/freshway-network")({
  head: () => ({
    meta: [{ title: "Mantra" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: Page,
});

function Page() {
  const { user, ready } = useMantraAuth();
  const load = useServerFn(freshwayNetwork);
  const q = useQuery({
    queryKey: ["freshway", user?.id],
    queryFn: () => load(),
    enabled: !!user,
    refetchInterval: 8000,
    retry: false,
  });
  useEffect(() => {
    if (q.data) document.title = "FreshWay Network";
  }, [q.data]);
  if (!ready || (user && q.isPending)) return <div className="site" />;
  const pending = q.error?.message.includes("database update pending");
  if (!q.data && !pending) return <NotFoundPage />;
  return (
    <div className="site">
      <SiteNav />
      <main className="dash-main">
        <PageHeader title="FreshWay Network" text="Every game server and its screens, live." />
        {q.error && <ErrorNote error={q.error} />}
        {q.data && <Network data={q.data} />}
      </main>
    </div>
  );
}

type Data = NonNullable<Awaited<ReturnType<typeof freshwayNetwork>>>;

function Network({ data }: { data: Data }) {
  const { last, access } = data;
  const [place, setPlace] = useState<number>(FRESHWAY_PLACE_ID);
  const servers = data.servers.filter((s) => s.place === place);
  const [history, setHistory] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  if (picked)
    return (
      <ServerView
        serverKey={picked}
        canControl={access !== "view"}
        onBack={() => setPicked(null)}
      />
    );
  const only = servers.length === 1 ? servers[0] : undefined;
  const off = servers.length > 0 && servers.every((s) => s.off);
  const players = servers.reduce((n, s) => n + s.players, 0);
  const problems = servers.reduce((n, s) => n + s.problems.length, 0);
  const running = servers.map((s) => s.version);
  const info = data.versions.find((v) => v.place === place);
  const newest = Math.max(info?.version ?? 0, ...running) || null;
  const stats = [
    ["Network", !servers.length ? "No servers" : off ? "Off" : "On"],
    ["Servers", servers.length],
    ["Players", players],
    ["Problems", problems],
  ] as const;
  return (
    <div className="page-wide">
      <div className="segmented wrap" role="tablist" aria-label="Game">
        {GAMES.map((g) => {
          const count = data.servers.filter((s) => s.place === g.place).length;
          return (
            <button
              key={g.place}
              role="tab"
              aria-selected={place === g.place}
              className={place === g.place ? "is-active" : ""}
              onClick={() => setPlace(g.place)}
            >
              {g.name}
              {count > 0 && ` (${count})`}
            </button>
          );
        })}
      </div>
      <div className="stat-grid">
        {stats.map(([label, value]) => (
          <div key={label} className="stat">
            <span className="stat-label">{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <section className="card">
        <div className="card-head">
          <div>
            <h2>{newest ? `Newest version ${newest}` : "Newest version"}</h2>
            <p>{versionText(newest, running)}</p>
            {info?.changed && <p>Last saved or published on Roblox {timeAgo(info.changed)}.</p>}
          </div>
        </div>
      </section>
      {access !== "view" && <Controls place={place} off={off} any={servers.length > 0} />}
      <button className="card fw-open" onClick={() => setHistory(true)}>
        <HistoryIcon size={20} />
        <span className="list-grow">
          <strong>History</strong>
          <small>
            {last
              ? `Last: ${last.text}, by ${last.by}, ${timeAgo(last.at)}`
              : "Nothing has been done yet"}
          </small>
        </span>
        <ChevronRight size={18} />
      </button>
      <History open={history} onClose={() => setHistory(false)} />
      {only ? (
        <ServerView key={only.key} serverKey={only.key} canControl={access !== "view"} />
      ) : (
        <section className="card">
          <div className="card-head">
            <div>
              <h2>Game servers</h2>
              <p>Click a server to control it and every device on it.</p>
            </div>
          </div>
          {servers.length ? (
            <div className="list">
              {servers.map((s) => (
                <ServerRow key={s.key} server={s} open={() => setPicked(s.key)} />
              ))}
            </div>
          ) : (
            <Empty
              icon={<Server size={22} />}
              title="No servers online"
              text="A server shows up here about 20 seconds after it starts."
            />
          )}
        </section>
      )}
      {access === "owner" && <People />}
      {access === "owner" && <Whitelist />}
      {access === "owner" && <GameKey madeAt={data.keyMadeAt} />}
    </div>
  );
}

function Controls({ place, off, any }: { place: number; off: boolean; any: boolean }) {
  const game = GAMES.find((g) => g.place === place)?.name;
  const run = useOrder("Sent. It can take up to 15 seconds to reach the game.");
  const press = async (action: OrderAction) => {
    const ok =
      action === "on" ||
      (await confirmed(
        action === "off" ? "Shut off the network?" : "Restart the network?",
        action === "off"
          ? {
              body: `Every screen on every ${game} server goes offline until you turn it back on.`,
              confirmLabel: "Shut off",
              danger: true,
            }
          : {
              body: `Every screen on every ${game} server starts up again.`,
              confirmLabel: "Restart",
            },
      ));
    if (ok) run.mutate({ action, place });
  };
  const disabled = !any || run.isPending;
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>All servers</h2>
          <p>These work on every {game} server at once.</p>
        </div>
        <div className="page-actions">
          {off ? (
            <button className="btn btn-light" disabled={disabled} onClick={() => void press("on")}>
              <Power size={15} /> Turn on
            </button>
          ) : (
            <>
              <button
                className="btn btn-light"
                disabled={disabled}
                onClick={() => void press("restart")}
              >
                <RotateCw size={15} /> Restart
              </button>
              <button
                className="btn btn-danger"
                disabled={disabled}
                onClick={() => void press("off")}
              >
                <Power size={15} /> Shut off
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function ServerRow({ server: s, open }: { server: FreshwayServer; open: () => void }) {
  const count = s.problems.length;
  return (
    <button className="list-row fw-server" onClick={open}>
      <span className="list-grow">
        <strong>Server {s.id}</strong>
        <small>
          {s.players} of {s.maxPlayers} players, {s.online} of {s.devices} devices online, up{" "}
          {formatMinutes(Math.floor(s.uptime / 60))}, version {s.version}
        </small>
      </span>
      {count > 0 && (
        <span className="chip chip-warning">
          {count} {count === 1 ? "problem" : "problems"}
        </span>
      )}
      <span className={`chip ${s.off ? "chip-bad" : "chip-active"}`}>{s.off ? "Off" : "On"}</span>
      <ChevronRight size={18} />
    </button>
  );
}

function People() {
  const load = useServerFn(freshwayPeople);
  const save = useServerFn(freshwaySetAccess);
  const client = useQueryClient();
  const [adding, setAdding] = useState(false);
  const people = useQuery({ queryKey: ["freshway", "people"], queryFn: () => load() });
  const run = useMutation({
    mutationFn: (v: { userId: string; access: "none" | "view" | "control" }) => save({ data: v }),
    onError: (e) => toast.error(e.message),
    onSettled: () => client.invalidateQueries({ queryKey: ["freshway", "people"] }),
  });
  const list = people.data ?? [];
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Who can see this page</h2>
          <p>Only you can change this. For everyone else the page does not exist.</p>
        </div>
        <button className="btn btn-outline btn-sm" onClick={() => setAdding(true)}>
          <Plus size={14} /> Add people
        </button>
      </div>
      {people.error && <ErrorNote error={people.error} />}
      <div className="list">
        {list.map((p) => (
          <div key={p.id} className="list-row">
            <Avatar name={p.name} src={p.avatar_url} size={34} />
            <span className="list-grow">
              <strong>{p.name}</strong>
              <small>
                {p.roblox ? `@${p.roblox}, ` : ""}
                {p.canControl ? "can see and use the buttons" : "can only look"}
              </small>
            </span>
            <Toggle
              checked={p.canControl}
              disabled={run.isPending}
              label={`${p.name} can use the buttons`}
              onChange={(on) => run.mutate({ userId: p.id, access: on ? "control" : "view" })}
            />
            <button
              className="icon-btn"
              disabled={run.isPending}
              aria-label={`Remove ${p.name}`}
              onClick={() => run.mutate({ userId: p.id, access: "none" })}
            >
              <X size={16} />
            </button>
          </div>
        ))}
        {people.data && !list.length && <p className="muted">Only you right now.</p>}
      </div>
      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        title="Add people"
        description="They can only look until you switch on the buttons for them."
      >
        <AddPeople
          has={new Set(list.map((p) => p.id))}
          busy={run.isPending}
          add={(userId) => run.mutate({ userId, access: "view" })}
        />
      </Modal>
    </section>
  );
}

function Whitelist() {
  const load = useServerFn(freshwayAllowed);
  const allow = useServerFn(freshwayAllow);
  const disallow = useServerFn(freshwayDisallow);
  const client = useQueryClient();
  const list = useQuery({ queryKey: ["freshway", "allowed"], queryFn: () => load(), retry: false });
  const settled = {
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => client.invalidateQueries({ queryKey: ["freshway", "allowed"] }),
  };
  const add = useMutation({
    mutationFn: (v: { kind: "game" | "user"; text: string }) => allow({ data: v }),
    onSuccess: (r) => toast.success(`Added ${r.name}.`),
    ...settled,
  });
  const remove = useMutation({
    mutationFn: (id: string) => disallow({ data: { id } }),
    ...settled,
  });
  const press = async (kind: "game" | "user") => {
    const text = await asked(kind === "game" ? "Add a game" : "Add a user", {
      body:
        kind === "game"
          ? "Paste the link of its Roblox page, or its place ID."
          : "Every game they own can use your systems, and every game of a group they own.",
      confirmLabel: "Add",
      input: {
        required: true,
        maxLength: 300,
        placeholder: kind === "game" ? "roblox.com/games/..." : "Roblox username",
      },
    });
    if (text) add.mutate({ kind, text });
  };
  const busy = add.isPending || remove.isPending;
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Who can use the systems</h2>
          <p>Only games and users on this list can run the FreshWay systems.</p>
        </div>
        <div className="page-actions">
          <button
            className="btn btn-outline btn-sm"
            disabled={busy}
            onClick={() => void press("game")}
          >
            <Gamepad2 size={14} /> Add game
          </button>
          <button
            className="btn btn-outline btn-sm"
            disabled={busy}
            onClick={() => void press("user")}
          >
            <UserRound size={14} /> Add user
          </button>
        </div>
      </div>
      {list.error && <ErrorNote error={list.error} />}
      <div className="list">
        {GAMES.map((g) => (
          <div key={g.place} className="list-row">
            <img
              src="/freshway-logo.png"
              alt=""
              width={32}
              height={32}
              style={{ borderRadius: 8, flex: "none" }}
            />
            <span className="list-grow">
              <strong>{g.name}</strong>
              <small>Your own game, always allowed</small>
            </span>
          </div>
        ))}
        {list.data?.map((r) => (
          <div key={r.id} className="list-row">
            <span style={{ display: "grid", placeItems: "center", width: 32, flex: "none" }}>
              {r.kind === "game" ? <Gamepad2 size={18} /> : <UserRound size={18} />}
            </span>
            <span className="list-grow">
              <strong>{r.name}</strong>
              <small>{r.kind === "game" ? "This game" : "All games they own"}</small>
            </span>
            <button
              className="icon-btn"
              disabled={busy}
              aria-label={`Remove ${r.name}`}
              onClick={() => remove.mutate(r.id)}
            >
              <X size={16} />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

function AddPeople({
  has,
  busy,
  add,
}: {
  has: Set<string>;
  busy: boolean;
  add: (id: string) => void;
}) {
  const find = useServerFn(freshwayFind);
  const [search, setSearch] = useState("");
  const [asked, setAsked] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setAsked(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);
  const found = useQuery({
    queryKey: ["freshway", "find", asked],
    queryFn: () => find({ data: { search: asked } }),
    enabled: asked.length >= 2,
  });
  return (
    <div className="rank-add">
      <label className="search">
        <Search size={15} />
        <input
          value={search}
          maxLength={40}
          autoFocus
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search a Roblox username"
          aria-label="Search people to add"
        />
      </label>
      {found.error && <ErrorNote error={found.error} />}
      {found.data && !found.data.length && (
        <Empty title="Nobody found" text="They need to log in to Mantra once first." />
      )}
      <div className="rank-found">
        {found.data?.map((p) => (
          <div key={p.id} className="rank-person">
            <Avatar name={p.name} src={p.avatar_url} size={34} />
            <span className="list-grow">
              <strong>{p.name}</strong>
              <small>{p.roblox ? `@${p.roblox}` : "No Roblox name"}</small>
            </span>
            {has.has(p.id) ? (
              <span className="chip chip-active">Added</span>
            ) : (
              <button
                className="btn btn-outline btn-sm"
                disabled={busy}
                aria-label={`Add ${p.name}`}
                onClick={() => add(p.id)}
              >
                Add
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function GameKey({ madeAt }: { madeAt: string | null }) {
  const make = useServerFn(freshwayNewKey);
  const client = useQueryClient();
  const [key, setKey] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: () => make(),
    onSuccess: (r) => {
      setKey(r.key);
      void client.invalidateQueries({ queryKey: ["freshway"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const press = async () => {
    if (
      madeAt &&
      !(await confirmed("Make a new game key?", {
        body: "The key your games use now stops working right away. You then need to put the new one in both games on Roblox.",
        confirmLabel: "Make a new key",
        danger: true,
      }))
    )
      return;
    run.mutate();
  };
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Game key</h2>
          <p>
            {madeAt
              ? `Made ${timeAgo(madeAt)}. Your games use it to talk to this page.`
              : "Your games need a key to talk to this page."}
          </p>
        </div>
        <button
          className="btn btn-outline btn-sm"
          disabled={run.isPending}
          onClick={() => void press()}
        >
          <KeyRound size={14} /> {madeAt ? "Make a new key" : "Make a key"}
        </button>
      </div>
      <Modal
        open={!!key}
        onClose={() => setKey(null)}
        title="Your game key"
        description="You only see it once. Put it in both games on Roblox as a secret named FreshWayNetwork, and never share it."
      >
        <div className="input-with-btn">
          <input className="blk-input" readOnly value={key ?? ""} aria-label="Game key" />
          <button
            className="btn btn-light"
            onClick={() =>
              void navigator.clipboard.writeText(key ?? "").then(
                () => toast.success("Copied."),
                () => toast.error("Select the key and copy it yourself."),
              )
            }
          >
            <Copy size={15} /> Copy
          </button>
        </div>
      </Modal>
    </section>
  );
}
