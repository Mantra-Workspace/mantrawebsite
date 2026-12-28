import type { ReactNode } from "react";
import { timeAgo } from "@/components/mantra/ui";
import type { Device } from "@/lib/mantra/freshway";
import type { FreshwayEvent } from "@/lib/mantra/freshway.functions";

// Small pieces the FreshWay Network views share.

const TONES = { good: "chip-active", bad: "chip-bad", wait: "chip-warning", plain: "" };

const exact = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

export function EventRow({ event: e, where }: { event: FreshwayEvent; where?: boolean }) {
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

export function deviceState(d: Device): [string, string] {
  if (d.hold === "Maintenance") return ["Maintenance", "chip-warning"];
  if (d.hold) return ["On hold", "chip-warning"];
  if (d.state === "Offline") return ["Off", "chip-bad"];
  if (d.state !== "Online") return [d.state || "Starting", "chip-warning"];
  return d.backup ? ["Backup", "chip-warning"] : ["Online", "chip-active"];
}

export function Small({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      className="icon-btn"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
