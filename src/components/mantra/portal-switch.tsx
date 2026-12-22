import { useState } from "react";
import { ChevronsUpDown, type LucideIcon } from "lucide-react";

// The top of every portal's menu: which portal you're in, and the others one click away.
// It opens in place, so the menu below only ever holds the open portal's own pages.

export interface PortalChoice<K extends string> {
  id: K;
  label: string;
  text: string;
  icon: LucideIcon;
  /** How many things wait in there. */
  waiting?: number;
}

export function PortalSwitch<K extends string>({
  portals,
  current,
  onPick,
}: {
  portals: PortalChoice<K>[];
  current: K;
  onPick: (id: K) => void;
}) {
  const [open, setOpen] = useState(false);
  const now = portals.find((p) => p.id === current);
  if (!now) return null;
  const others = portals.filter((p) => p.id !== current);
  const elsewhere = others.reduce((n, p) => n + (p.waiting ?? 0), 0);
  const head = (
    <>
      <span className="pswitch-icon">
        <now.icon size={17} />
      </span>
      <strong>{now.label}</strong>
    </>
  );
  if (!others.length) return <div className="pswitch-now is-only">{head}</div>;
  return (
    <div className={`pswitch ${open ? "is-open" : ""}`}>
      <button
        type="button"
        className="pswitch-now"
        aria-expanded={open}
        title="Switch portal"
        onClick={() => setOpen((v) => !v)}
      >
        {head}
        {!open && elsewhere > 0 && (
          <span className="side-badge" title="Waiting in your other portals">
            {elsewhere}
          </span>
        )}
        <ChevronsUpDown size={14} className="pswitch-chev" />
      </button>
      {open && (
        <div className="pswitch-list" role="group" aria-label="Switch portal">
          {others.map((p) => (
            <button
              key={p.id}
              type="button"
              className="pswitch-item"
              onClick={() => {
                setOpen(false);
                onPick(p.id);
              }}
            >
              <p.icon size={16} />
              <span>
                <strong>{p.label}</strong>
                <small>{p.text}</small>
              </span>
              {!!p.waiting && <span className="side-badge">{p.waiting}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
