import { Power, RotateCw, Wand2 } from "lucide-react";
import { useState } from "react";
import { confirmed } from "@/components/mantra/blocks";
import { deviceState, EventRow, Small } from "@/components/mantra/freshway-bits";
import { Modal, timeAgo } from "@/components/mantra/ui";
import { useOrder } from "@/hooks/use-freshway-order";
import {
  behindUnit,
  unitActions,
  unitTone,
  type Device,
  type OrderAction,
  type Unit,
} from "@/lib/mantra/freshway";
import type { FreshwayEvent } from "@/lib/mantra/freshway.functions";

// The network room of one server: the racks, the senders and the receivers, with their controls.

const CHIPS = { good: "chip-active", wait: "chip-warning", bad: "chip-bad" };

export function Racks({
  serverKey,
  units,
  devices,
  events,
  canControl,
}: {
  serverKey: string;
  units: Unit[];
  devices: Device[];
  events: FreshwayEvent[];
  canControl: boolean;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const run = useOrder("Sent to the server.");
  const sending = new Set(events.filter((e) => e.tone === "wait").map((e) => e.target));
  const of = (...kinds: Unit["kind"][]) => units.filter((u) => kinds.includes(u.kind));
  const senders = of("Sender");
  const receivers = of("Receiver");
  const waits = (u: Unit) =>
    sending.has(u.key) || ((u.kind === "Sender" || u.kind === "Receiver") && sending.has(u.kind));

  const order = async (action: OrderAction, u: Unit) => {
    if (u.kind === "Problems") return run.mutate({ action: "fix", server: serverKey });
    const count = behindUnit(u, devices).length;
    if (
      action === "off" &&
      !(await confirmed(`Switch off ${u.name}?`, {
        body:
          u.kind === "Cloud"
            ? "Devices keep working in backup mode, but this store loses its link to the other servers."
            : u.kind === "Receiver"
              ? "The other receivers take over. If it is the last one, the screens go offline."
              : `${count} ${count === 1 ? "device goes" : "devices go"} offline until you switch it on again.`,
        confirmLabel: "Switch off",
        danger: true,
      }))
    )
      return;
    run.mutate({ action, server: serverKey, target: { kind: "unit", id: u.key } });
  };
  const all = async (action: OrderAction, kind: "Sender" | "Receiver") => {
    const name = `${kind.toLowerCase()}s`;
    if (
      action !== "on" &&
      !(await confirmed(`${action === "off" ? "Switch off" : "Restart"} all ${name}?`, {
        body:
          action === "off"
            ? "The store screens on this server go offline until you switch them on again."
            : "The store screens on this server lose connection for a few seconds.",
        confirmLabel: action === "off" ? "Switch off" : "Restart",
        danger: action === "off",
      }))
    )
      return;
    run.mutate({ action, server: serverKey, target: { kind: "units", id: kind } });
  };

  const slot = (u: Unit) => {
    const wait = waits(u);
    return (
      <button key={u.key} className="fw-unit" onClick={() => setPicked(u.key)}>
        <span className={`fw-led is-${wait ? "wait" : unitTone(u)}`} />
        <span className="fw-unit-name">
          <strong>{u.name}</strong>
          <small>{wait ? "Sending" : u.state}</small>
        </span>
        <span className="fw-facts">
          {u.facts.slice(0, u.kind === "Receiver" ? 2 : 3).map(([label, value]) => (
            <span key={label}>
              <b>{value}</b>
              <small>{label}</small>
            </span>
          ))}
        </span>
      </button>
    );
  };
  const buttons = (kind: "Sender" | "Receiver", list: Unit[]) => {
    const off = list.every((u) => u.state === "Switched off");
    const name = `${kind.toLowerCase()}s`;
    return (
      canControl && (
        <span className="fw-buttons">
          {!off && (
            <Small
              label={`Restart all ${name}`}
              disabled={run.isPending}
              onClick={() => void all("restart", kind)}
            >
              <RotateCw size={15} />
            </Small>
          )}
          <Small
            label={`Switch ${off ? "on" : "off"} all ${name}`}
            disabled={run.isPending}
            onClick={() => void all(off ? "on" : "off", kind)}
          >
            <Power size={15} />
          </Small>
        </span>
      )
    );
  };
  const unit = units.find((u) => u.key === picked);
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Network room</h2>
          <p>The same racks, senders and receivers as in the store. Click one to control it.</p>
        </div>
      </div>
      <div className="fw-room">
        <div className="fw-rack">
          <div className="fw-rack-head">
            <strong>Racks</strong>
          </div>
          {of("Server", "Cloud", "Problems").map(slot)}
        </div>
        <div className="fw-rack">
          <div className="fw-rack-head">
            <strong>Senders</strong>
            {senders.length > 0 && buttons("Sender", senders)}
          </div>
          {senders.map(slot)}
        </div>
        <div className="fw-rack">
          <div className="fw-rack-head">
            <strong>Receivers</strong>
            {receivers.length > 0 && buttons("Receiver", receivers)}
          </div>
          <div className="fw-receivers">{receivers.map(slot)}</div>
        </div>
      </div>
      <Modal
        open={!!unit}
        onClose={() => setPicked(null)}
        title={unit?.name ?? ""}
        description={unit?.detail}
      >
        {unit && (
          <UnitControls
            unit={unit}
            wait={waits(unit)}
            devices={behindUnit(unit, devices)}
            events={events.filter((e) => e.target === unit.key || e.target === unit.kind)}
            canControl={canControl}
            busy={run.isPending}
            press={(action) => void order(action, unit)}
          />
        )}
      </Modal>
    </section>
  );
}

const LABELS = { restart: "Restart", on: "Switch on", off: "Switch off", fix: "Fix problems" };

function UnitControls({
  unit: u,
  wait,
  devices,
  events,
  canControl,
  busy,
  press,
}: {
  unit: Unit;
  wait: boolean;
  devices: Device[];
  events: FreshwayEvent[];
  canControl: boolean;
  busy: boolean;
  press: (action: OrderAction) => void;
}) {
  const actions = unitActions(u);
  return (
    <>
      <div className="fw-now">
        <span>Right now</span>
        <span className={`chip ${wait ? "chip-warning" : CHIPS[unitTone(u)]}`}>
          {wait ? "Sending" : u.state}
        </span>
      </div>
      <div className="fw-numbers">
        {u.facts.map(([label, value]) => (
          <span key={label}>
            <b>{value}</b>
            <small>{label}</small>
          </span>
        ))}
      </div>
      {u.last && (
        <p className="muted">
          Last event: {u.last}
          {u.at ? `, ${timeAgo(new Date(u.at * 1000).toISOString())}` : ""}
        </p>
      )}
      {canControl && (
        <div className="fw-controls">
          {actions.map((action) => (
            <button
              key={action}
              className="btn btn-outline"
              disabled={busy}
              onClick={() => press(action)}
            >
              {action === "fix" ? (
                <Wand2 size={16} />
              ) : action === "restart" ? (
                <RotateCw size={16} />
              ) : (
                <Power size={16} />
              )}{" "}
              {LABELS[action as keyof typeof LABELS]}
            </button>
          ))}
        </div>
      )}
      {canControl && u.kind === "Server" && !actions.includes("off") && u.state === "Online" && (
        <p className="muted">This one always stays on, so it has no off button.</p>
      )}
      {devices.length > 0 && (
        <>
          <strong>Connected devices, {devices.length}</strong>
          <div className="list fw-history">
            {devices.map((d) => {
              const [text, tone] = deviceState(d);
              return (
                <div key={d.id} className="list-row">
                  <span className="list-grow">
                    <strong>{d.name}</strong>
                    <small>{d.group}</small>
                  </span>
                  <span className={`chip ${tone}`}>{text}</span>
                </div>
              );
            })}
          </div>
        </>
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
