import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  MonitorSmartphone,
  Pause,
  Play,
  Power,
  RotateCw,
  Search,
  Wand2,
  Wrench,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { confirmed } from "@/components/mantra/blocks";
import { Empty, ErrorNote, formatMinutes, Modal, timeAgo } from "@/components/mantra/ui";
import { useOrder } from "@/hooks/use-freshway-order";
import { hasProblem, type Device, type OrderAction } from "@/lib/mantra/freshway";
import {
  freshwayHistory,
  freshwayServer,
  type FreshwayEvent,
} from "@/lib/mantra/freshway.functions";

// The parts of the private FreshWay Network page that open on a click: the history, one server,
// and one device.

const TONES = { good: "chip-active", bad: "chip-bad", wait: "chip-warning", plain: "" };

const exact = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

function EventRow({ event: e, where }: { event: FreshwayEvent; where?: boolean }) {
  return (
    <div className="list-row">
      <span className="list-grow">
        <strong>{e.text}</strong>
        <small title={exact(e.at)}>
          {e.by}, {timeAgo(e.at)}
          {where ? `, ${exact(e.at)}` : ""}
          {where && e.server ? `, server ${e.server}` : ""}
        </small>
      </span>
      <span className={`chip ${TONES[e.tone]}`}>{e.status}</span>
    </div>
  );
}

const SHOW = [
  ["all", "Everything"],
  ["network", "All servers"],
  ["servers", "One server"],
  ["devices", "Devices"],
] as const;

export function History({ open, onClose }: { open: boolean; onClose: () => void }) {
  const load = useServerFn(freshwayHistory);
  const [show, setShow] = useState<(typeof SHOW)[number][0]>("all");
  const [older, setOlder] = useState<{ events: FreshwayEvent[]; more: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const first = useQuery({
    queryKey: ["freshway", "history", show],
    queryFn: () => load({ data: { show } }),
    enabled: open,
    refetchInterval: 5000,
    retry: false,
  });
  useEffect(() => setOlder(null), [show, open]);
  const events = useMemo(() => {
    const all = [...(first.data?.events ?? []), ...(older?.events ?? [])];
    return [...new Map(all.map((e) => [e.id, e])).values()];
  }, [first.data, older]);
  const more = older ? older.more : first.data?.more;
  const next = async () => {
    const last = events.at(-1);
    if (!last) return;
    setBusy(true);
    try {
      const page = await load({ data: { show, before: last.at } });
      setOlder((o) => ({ events: [...(o?.events ?? []), ...page.events], more: page.more }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="History"
      description="Everything done from this page, who did it and how it went."
      wide
    >
      <div className="segmented wrap" role="tablist">
        {SHOW.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={show === id}
            className={show === id ? "is-active" : ""}
            onClick={() => setShow(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {first.error && <ErrorNote error={first.error} />}
      <div className="list fw-history">
        {events.map((e) => (
          <EventRow key={e.id} event={e} where />
        ))}
        {first.data && !events.length && <p className="muted">Nothing here yet.</p>}
      </div>
      {more && (
        <button className="btn btn-outline btn-block" disabled={busy} onClick={() => void next()}>
          Show older
        </button>
      )}
    </Modal>
  );
}

function deviceState(d: Device): [string, string] {
  if (d.hold === "Maintenance") return ["Maintenance", "chip-warning"];
  if (d.hold) return ["On hold", "chip-warning"];
  if (d.state === "Offline") return ["Off", "chip-bad"];
  if (d.state !== "Online") return [d.state || "Starting", "chip-warning"];
  return d.backup ? ["Backup", "chip-warning"] : ["Online", "chip-active"];
}

const FILTERS = [
  ["all", "All"],
  ["problems", "Problems"],
  ["off", "Off"],
  ["hold", "On hold"],
] as const;
type Filter = (typeof FILTERS)[number][0];
const passes = (d: Device, f: Filter) =>
  f === "all" ||
  (f === "problems" && hasProblem(d)) ||
  (f === "off" && d.state === "Offline") ||
  (f === "hold" && !!d.hold);

export function ServerView({
  serverKey,
  canControl,
  onBack,
}: {
  serverKey: string;
  canControl: boolean;
  onBack: () => void;
}) {
  const load = useServerFn(freshwayServer);
  const q = useQuery({
    queryKey: ["freshway", "server", serverKey],
    queryFn: () => load({ data: { key: serverKey } }),
    refetchInterval: 4000,
    retry: false,
  });
  const run = useOrder("Sent to the server.");
  const [picked, setPicked] = useState<string | null>(null);
  const back = (
    <button className="btn btn-outline btn-sm fw-back" onClick={onBack}>
      <ArrowLeft size={14} /> All servers
    </button>
  );
  if (q.isPending) return <div className="page-wide">{back}</div>;
  if (!q.data)
    return (
      <div className="page-wide">
        {back}
        {q.error ? (
          <ErrorNote error={q.error} />
        ) : (
          <section className="card">
            <Empty title="This server has closed" text="Go back and pick another one." />
          </section>
        )}
      </div>
    );
  const { server: s, devices, events } = q.data;
  const order = async (action: OrderAction) => {
    const ok =
      action === "on" ||
      action === "fix" ||
      (await confirmed(
        action === "off" ? `Shut off server ${s.id}?` : `Restart server ${s.id}?`,
        action === "off"
          ? {
              body: "Every screen on this server goes offline until you turn it back on. Other servers keep working.",
              confirmLabel: "Shut off",
              danger: true,
            }
          : {
              body: "Every screen on this server starts up again. Players stay in the game.",
              confirmLabel: "Restart",
            },
      ));
    if (ok) run.mutate({ action, server: s.key });
  };
  const stats = [
    ["Players", `${s.players} of ${s.maxPlayers}`],
    ["Devices online", `${s.online} of ${s.devices}`],
    ["Running for", formatMinutes(Math.floor(s.uptime / 60))],
    ["Version", s.version],
  ];
  const device = devices?.find((d) => d.id === picked);
  return (
    <div className="page-wide">
      {back}
      {q.error && <ErrorNote error={q.error} />}
      <section className="card">
        <div className="card-head">
          <div>
            <h2>
              Server {s.id}{" "}
              <span className={`chip ${s.off ? "chip-bad" : "chip-active"}`}>
                {s.off ? "Off" : "On"}
              </span>
            </h2>
            <p>These buttons only change this server.</p>
          </div>
          {canControl && (
            <div className="page-actions">
              {s.off ? (
                <button
                  className="btn btn-light"
                  disabled={run.isPending}
                  onClick={() => void order("on")}
                >
                  <Power size={15} /> Turn on
                </button>
              ) : (
                <>
                  <button
                    className="btn btn-outline"
                    disabled={run.isPending || !devices?.length}
                    onClick={() => void order("fix")}
                  >
                    <Wand2 size={15} /> Fix problems
                  </button>
                  <button
                    className="btn btn-light"
                    disabled={run.isPending || !devices?.length}
                    onClick={() => void order("restart")}
                  >
                    <RotateCw size={15} /> Restart
                  </button>
                  <button
                    className="btn btn-danger"
                    disabled={run.isPending || !devices?.length}
                    onClick={() => void order("off")}
                  >
                    <Power size={15} /> Shut off
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        <div className="stat-grid">
          {stats.map(([label, value]) => (
            <div key={label} className="stat fw-stat">
              <span className="stat-label">{label}</span>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
      </section>
      {devices?.length ? (
        <Devices
          serverKey={s.key}
          devices={devices}
          events={events}
          canControl={canControl && !s.off}
          pick={setPicked}
        />
      ) : (
        <section className="card">
          <Empty
            icon={<MonitorSmartphone size={22} />}
            title="No devices to show yet"
            text="This server may run an older version of the game. Publish the newest one and restart the servers."
          />
        </section>
      )}
      {events.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h2>Latest on this server</h2>
          </div>
          <div className="list fw-events">
            {events.slice(0, 5).map((e) => (
              <EventRow key={e.id} event={e} />
            ))}
          </div>
        </section>
      )}
      <Modal
        open={!!device}
        onClose={() => setPicked(null)}
        title={device?.name ?? ""}
        description={device ? `${device.group}, address ${device.id}` : undefined}
      >
        {device && (
          <DeviceControls
            serverKey={s.key}
            device={device}
            events={events.filter((e) => e.target === device.id)}
            canControl={canControl}
            networkOff={s.off}
          />
        )}
      </Modal>
    </div>
  );
}

function Devices({
  serverKey,
  devices,
  events,
  canControl,
  pick,
}: {
  serverKey: string;
  devices: Device[];
  events: FreshwayEvent[];
  canControl: boolean;
  pick: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const run = useOrder("Sent to the server.");
  const words = search.trim().toLowerCase();
  const groups = useMemo(() => {
    const map = new Map<string, Device[]>();
    for (const d of devices) {
      if (!passes(d, filter)) continue;
      if (words && !`${d.name} ${d.group} ${d.id}`.toLowerCase().includes(words)) continue;
      map.set(d.group, [...(map.get(d.group) ?? []), d]);
    }
    return [...map];
  }, [devices, filter, words]);
  const sending = new Set(events.filter((e) => e.tone === "wait").map((e) => e.target));
  const narrowed = !!words || filter !== "all";
  const flip = (name: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (!n.delete(name)) n.add(name);
      return n;
    });
  const all = async (action: OrderAction, group: string) => {
    const name = group.toLowerCase();
    if (
      action === "off" &&
      !(await confirmed(`Switch off all ${name}?`, {
        body: "They stay off on this server until you switch them on again.",
        confirmLabel: "Switch off",
        danger: true,
      }))
    )
      return;
    run.mutate({ action, server: serverKey, target: { kind: "group", id: group } });
  };
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Devices</h2>
          <p>Click a device for all its controls.</p>
        </div>
      </div>
      <div className="toolbar fw-tools">
        <label className="search">
          <Search size={15} />
          <input
            value={search}
            maxLength={60}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search devices"
            aria-label="Search devices"
          />
        </label>
        <div className="segmented wrap" role="tablist">
          {FILTERS.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={filter === id}
              className={filter === id ? "is-active" : ""}
              onClick={() => setFilter(id)}
            >
              {label} {devices.filter((d) => passes(d, id)).length}
            </button>
          ))}
        </div>
      </div>
      {!groups.length && <p className="muted">No devices match.</p>}
      {groups.map(([name, items]) => {
        const shown = narrowed || open.has(name);
        const bad = items.filter(hasProblem).length;
        const fixed = items.every((d) => d.keep);
        const off = items.every((d) => d.keep || d.state === "Offline");
        const held = items.some((d) => d.hold);
        return (
          <div key={name} className="fw-group">
            <div className="fw-group-head">
              <button
                className="fw-group-name"
                aria-expanded={shown}
                disabled={narrowed}
                onClick={() => flip(name)}
              >
                {shown ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <strong>{name}</strong>
                <small>
                  {items.length}
                  {bad > 0 ? `, ${bad} with a problem` : ""}
                </small>
              </button>
              {canControl && !narrowed && !fixed && name !== "Servers" && (
                <span className="fw-buttons">
                  <Small label={`Restart all ${name}`} onClick={() => void all("restart", name)}>
                    <RotateCw size={15} />
                  </Small>
                  <Small
                    label={`${held ? "Back to normal for" : "Put on hold"} all ${name}`}
                    onClick={() => void all(held ? "release" : "hold", name)}
                  >
                    {held ? <Play size={15} /> : <Pause size={15} />}
                  </Small>
                  <Small
                    label={`Switch ${off ? "on" : "off"} all ${name}`}
                    onClick={() => void all(off ? "on" : "off", name)}
                  >
                    <Power size={15} />
                  </Small>
                </span>
              )}
            </div>
            {shown && (
              <div className="fw-devices">
                {items.map((d) => {
                  const [text, tone] = deviceState(d);
                  const wait = sending.has(d.id) || sending.has(d.group);
                  return (
                    <button key={d.id} className="fw-device" onClick={() => pick(d.id)}>
                      <span className="list-grow">
                        <strong>{d.name}</strong>
                        <small>{d.id}</small>
                      </span>
                      <span className={`chip ${wait ? "chip-warning" : tone}`}>
                        {wait ? "Sending" : text}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

function Small({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button className="icon-btn" title={label} aria-label={label} onClick={onClick}>
      {children}
    </button>
  );
}

function DeviceControls({
  serverKey,
  device: d,
  events,
  canControl,
  networkOff,
}: {
  serverKey: string;
  device: Device;
  events: FreshwayEvent[];
  canControl: boolean;
  networkOff: boolean;
}) {
  const run = useOrder("Sent to the device.");
  const [text, tone] = deviceState(d);
  const off = d.state === "Offline";
  const press = (action: OrderAction) =>
    run.mutate({ action, server: serverKey, target: { kind: "device", id: d.id } });
  const buttons: [OrderAction, string, ReactNode, boolean][] = [
    ["restart", "Restart", <RotateCw key="i" size={16} />, true],
    off
      ? ["on", "Switch on", <Power key="i" size={16} />, true]
      : ["off", "Switch off", <Power key="i" size={16} />, !d.keep],
    ["test", "Test connection", <Activity key="i" size={16} />, !off],
    ...(d.hold
      ? ([["release", "Back to normal", <Play key="i" size={16} />, true]] as [
          OrderAction,
          string,
          ReactNode,
          boolean,
        ][])
      : ([
          ["hold", "Put on hold", <Pause key="i" size={16} />, !d.noHold],
          ["maintenance", "Maintenance", <Wrench key="i" size={16} />, !d.noHold],
        ] as [OrderAction, string, ReactNode, boolean][])),
  ];
  return (
    <>
      <div className="fw-now">
        <span>Right now</span>
        <span className={`chip ${tone}`}>{text}</span>
      </div>
      {canControl && !networkOff && (
        <div className="fw-controls">
          {buttons
            .filter((b) => b[3])
            .map(([action, label, icon]) => (
              <button
                key={action}
                className="btn btn-outline"
                disabled={run.isPending}
                onClick={() => press(action)}
              >
                {icon} {label}
              </button>
            ))}
        </div>
      )}
      {canControl && networkOff && (
        <p className="muted">Turn this server on first to control its devices.</p>
      )}
      {canControl && d.keep && !networkOff && (
        <p className="muted">This one always stays on, so it has no off button.</p>
      )}
      {events.length > 0 && (
        <div className="list fw-history">
          {events.slice(0, 6).map((e) => (
            <EventRow key={e.id} event={e} />
          ))}
        </div>
      )}
    </>
  );
}
