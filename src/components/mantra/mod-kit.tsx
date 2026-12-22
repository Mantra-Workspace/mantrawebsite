import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { robloxHeadshots } from "@/lib/mantra/api.functions";
import {
  ArrowDownUp,
  ArrowRight,
  Check,
  ChevronRight,
  CircleCheck,
  Search,
  type LucideIcon,
} from "lucide-react";
import type { ReviewStatus } from "@/lib/mantra/types";

// Building blocks for the moderation portal pages. Every page follows the same shape:
// a header that says what the page is for, a row of numbers you can tap to filter,
// then one panel with search, sort and filter chips above the list.

export type Tone = "green" | "amber" | "red" | "blue" | "grey";

export function ModHero({
  icon: Icon,
  eyebrow,
  title,
  text,
  actions,
  aside,
  lead,
}: {
  icon: LucideIcon;
  eyebrow: string;
  /** Replaces the eyebrow, e.g. with the signed-in person's handle pill. */
  lead?: ReactNode;
  title: ReactNode;
  text: ReactNode;
  actions?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <header className={`mp-hero ${aside ? "has-aside" : ""}`}>
      <div className="mp-hero-main">
        {lead ?? (
          <span className="mp-eyebrow">
            <Icon size={13} /> {eyebrow}
          </span>
        )}
        <h1>{title}</h1>
        <p>{text}</p>
        {actions && <div className="mp-hero-actions">{actions}</div>}
      </div>
      {aside && <div className="mp-hero-aside">{aside}</div>}
    </header>
  );
}

export interface StatItem {
  key: string;
  icon: LucideIcon;
  tone: Tone;
  value: number | string | null | undefined;
  label: string;
  sub: string;
}

/** Four numbers in one strip. Pass onPick to make them filter the list below. */
export function StatRow({
  items,
  active,
  onPick,
}: {
  items: StatItem[];
  active?: string | null;
  onPick?: (key: string) => void;
}) {
  return (
    <div className="mp-stats">
      {items.map((s) => {
        const body = (
          <>
            <span className={`mp-icon tone-${s.tone}`}>
              <s.icon size={16} />
            </span>
            <strong>
              {typeof s.value === "number" ? <CountUp value={s.value} /> : (s.value ?? "...")}
            </strong>
            <span className="mp-stat-label">{s.label}</span>
            <small>{s.sub}</small>
            {onPick && active === s.key && (
              <span className="mp-stat-tick" aria-hidden>
                <Check size={13} strokeWidth={3} />
              </span>
            )}
          </>
        );
        return onPick ? (
          <button
            key={s.key}
            type="button"
            className={`mp-stat ${active === s.key ? "is-active" : ""}`}
            aria-pressed={active === s.key}
            onClick={() => onPick(s.key)}
          >
            {body}
          </button>
        ) : (
          <div key={s.key} className="mp-stat">
            {body}
          </div>
        );
      })}
    </div>
  );
}

/** One clean progress line for a points quota. Green when the goal is met. */
export function QuotaBar({
  value,
  quota,
  label,
  tone = "auto",
}: {
  value: number;
  quota: number;
  label?: string;
  /** auto: green only when the goal is met. green: always green (team progress). */
  tone?: "auto" | "green";
}) {
  if (quota <= 0) return null;
  const pct = Math.max(0, Math.min(100, (value / quota) * 100));
  const met = tone === "green" || value >= quota;
  return (
    <span
      className={`quota-meter ${met ? "is-met" : ""}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={quota}
      aria-valuenow={Math.min(value, quota)}
      aria-label={label ?? `${value} of ${quota} points`}
    >
      <i style={{ width: `${pct}%` }} />
    </span>
  );
}

/** "Met" or "58%" for a quota line. */
export function quotaState(value: number, quota: number) {
  if (quota <= 0) return { met: false, pct: 0, label: "" };
  const pct = Math.round((value / quota) * 100);
  return { met: value >= quota, pct, label: value >= quota ? "Met" : `${pct}%` };
}

/** Counts up to a number the first time it shows, the way the stats settle in. */
export function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    const still =
      typeof window === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || value === from.current) {
      setShown(value);
      from.current = value;
      return;
    }
    const start = performance.now();
    const begin = from.current;
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 700);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(Math.round(begin + (value - begin) * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
      else from.current = value;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{shown}</>;
}

export function Notice({
  tone,
  icon: Icon,
  title,
  text,
  action,
}: {
  tone: Tone;
  icon?: LucideIcon;
  title: ReactNode;
  text?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={`mp-notice tone-${tone}`} role={tone === "red" ? "alert" : undefined}>
      {Icon && (
        <span className={`mp-icon tone-${tone}`}>
          <Icon size={16} />
        </span>
      )}
      <div className="mp-notice-text">
        <strong>{title}</strong>
        {text && <span>{text}</span>}
      </div>
      {action}
    </div>
  );
}

export interface TodoItem {
  key: string;
  icon: LucideIcon;
  label: string;
  text: string;
  /** Undefined while it loads. */
  value: number | undefined;
  onPick: () => void;
}
/** A portal's front page in one list: what waits on you, and nothing else. */
export function Todo({ items, clear }: { items: TodoItem[]; clear: string }) {
  if (items.some((i) => i.value === undefined)) return <ListSkeleton rows={2} />;
  const open = items.filter((i) => i.value);
  if (!open.length)
    return (
      <div className="todo-clear">
        <CircleCheck size={22} />
        <div>
          <strong>You're all caught up</strong>
          <span>{clear}</span>
        </div>
      </div>
    );
  return (
    <div className="todo">
      {open.map((i) => (
        <button key={i.key} type="button" className="todo-row" onClick={i.onPick}>
          <i.icon size={20} strokeWidth={1.9} />
          <span>
            <strong>{i.label}</strong>
            <small>{i.text}</small>
          </span>
          <b>{i.value}</b>
          <ChevronRight size={17} />
        </button>
      ))}
    </div>
  );
}

export function Panel({
  title,
  sub,
  tools,
  head,
  children,
  className = "",
}: {
  title: ReactNode;
  sub?: ReactNode;
  tools?: ReactNode;
  /** Extra rows under the title, such as filter chips. */
  head?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`mp-panel ${className}`}>
      <div className="mp-panel-head">
        <div className="mp-panel-top">
          <div className="mp-panel-title">
            <h2>{title}</h2>
            {sub && <p>{sub}</p>}
          </div>
          {tools && <div className="mp-panel-tools">{tools}</div>}
        </div>
        {head}
      </div>
      {children}
    </section>
  );
}

export function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <label className="mp-search">
      <Search size={15} />
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export type SortOrder = "newest" | "oldest";

export function SortPick({
  value,
  onChange,
}: {
  value: SortOrder;
  onChange: (v: SortOrder) => void;
}) {
  return (
    <button
      type="button"
      className="mp-sort"
      title="Switch the order"
      onClick={() => onChange(value === "newest" ? "oldest" : "newest")}
    >
      <ArrowDownUp size={14} className={value === "oldest" ? "is-flipped" : ""} />
      {value === "newest" ? "Newest first" : "Oldest first"}
    </button>
  );
}

export function sortByDate<T extends { created_at: string }>(rows: T[], order: SortOrder) {
  const dir = order === "newest" ? -1 : 1;
  return [...rows].sort(
    (a, b) => dir * (new Date(a.created_at).getTime() - new Date(b.created_at).getTime()),
  );
}

/** True when every word of the search appears somewhere in the given fields. */
export function matches(query: string, fields: (string | number | null | undefined)[]) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fields
    .filter((f) => f != null)
    .join(" ")
    .toLowerCase();
  return words.every((w) => hay.includes(w));
}

export function Chips<K extends string>({
  label,
  icon: Icon,
  options,
  value,
  onChange,
}: {
  label?: string;
  icon?: LucideIcon;
  options: { key: K; label: string; count?: number | null }[];
  value: K;
  onChange: (k: K) => void;
}) {
  return (
    <div className="mp-chips-row">
      {label && (
        <span className="mp-chips-label">
          {Icon && (
            <span className="mp-icon sm tone-grey">
              <Icon size={13} />
            </span>
          )}
          {label}
        </span>
      )}
      <div className="mp-chips" role="tablist" aria-label={label ?? "Filter"}>
        {options.map((o) => (
          <button
            key={o.key}
            type="button"
            role="tab"
            aria-selected={value === o.key}
            className={`mp-chip ${value === o.key ? "is-active" : ""}`}
            onClick={() => onChange(o.key)}
          >
            {o.label}
            {o.count != null && <span className="mp-chip-count">{o.count}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

export function MatchLine({ n, noun }: { n: number; noun: [string, string] }) {
  return (
    <p className="mp-match">
      {n} {n === 1 ? noun[0] : noun[1]} in this view
    </p>
  );
}

export function QuickLink({
  workspaceId,
  to,
  icon: Icon,
  title,
  text,
  badge,
  search,
}: {
  workspaceId: string;
  to: string;
  icon: LucideIcon;
  title: string;
  text: string;
  badge?: number | undefined;
  search?: Record<string, string> | undefined;
}) {
  return (
    <Link
      to={`/w/$workspaceId/${to}` as "/w/$workspaceId"}
      params={{ workspaceId }}
      {...(search ? { search: search as never } : {})}
      className="mp-quick"
    >
      <span className="mp-icon tone-green">
        <Icon size={16} />
      </span>
      <span className="mp-quick-text">
        <strong>{title}</strong>
        <small>{text}</small>
      </span>
      {badge ? <span className="mp-count">{badge}</span> : null}
      <ArrowRight size={16} className="mp-quick-arrow" />
    </Link>
  );
}

export function ViewAll({
  workspaceId,
  to,
  label = "See all",
}: {
  workspaceId: string;
  to: string;
  label?: string;
}) {
  return (
    <Link
      to={`/w/$workspaceId/${to}` as "/w/$workspaceId"}
      params={{ workspaceId }}
      className="mp-viewall"
    >
      {label} <ChevronRight size={15} />
    </Link>
  );
}

// ------------------------------------------------------------------ pills

export const STATUS_PILL: Record<ReviewStatus, [string, Tone]> = {
  none: ["Logged", "grey"],
  needs_evidence: ["Needs evidence", "amber"],
  pending: ["Waiting for review", "blue"],
  approved: ["Approved", "green"],
  declined: ["Declined", "red"],
};

export function StatusPill({ status }: { status: ReviewStatus }) {
  const [label, tone] = STATUS_PILL[status];
  return (
    <span className={`mp-pill tone-${tone} has-dot`}>
      <i aria-hidden />
      {label}
    </span>
  );
}

const ACTION_NAMES: [RegExp, string, Tone][] = [
  [/^(p|perm)ban$|^serverban$|^ban$/, "Ban", "red"],
  [/^(temp|time)ban$/, "Temporary ban", "red"],
  [/^gameban$/, "Game ban", "red"],
  [/^(mute|silence)$/, "Mute", "blue"],
  [/^jail$/, "Jail", "blue"],
  [/^kick$/, "Kick", "amber"],
  [/^warn(ing)?$/, "Warning", "amber"],
];

/** "Temporary ban" for :tempban, with a colour for how heavy it is. */
export function actionName(command: string): [string, Tone] {
  const hit = ACTION_NAMES.find(([re]) => re.test(command.toLowerCase()));
  return hit ? [hit[1], hit[2]] : [`:${command}`, "grey"];
}

export function ActionPill({ command }: { command: string }) {
  const [label, tone] = actionName(command);
  return (
    <span className={`mp-pill tone-${tone} is-soft`} title={`:${command}`}>
      {label}
    </span>
  );
}

export function Initial({ name, size = 40 }: { name: string | null | undefined; size?: number }) {
  return (
    <span className="mp-initial" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {(name ?? "?").slice(0, 1).toUpperCase()}
    </span>
  );
}

// ------------------------------------------------------------------ profile pictures

/** A profile picture, falling back to the first letter when there is none or it fails to load. */
export function Face({
  src,
  name,
  size = 40,
}: {
  src?: string | null | undefined;
  name: string | null | undefined;
  size?: number;
}) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return <Initial name={name} size={size} />;
  return (
    <img
      className="mp-face"
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      style={{ width: size, height: size }}
      onError={() => setBroken(true)}
    />
  );
}

/** Roblox headshots for a list of user IDs, fetched in one request. */
export function useRobloxHeads(ids: (number | null | undefined)[]) {
  const load = useServerFn(robloxHeadshots);
  const unique = [...new Set(ids.filter((i): i is number => !!i && i > 0))].sort((a, b) => a - b);
  const q = useQuery({
    queryKey: ["roblox-heads", unique.join(",")],
    queryFn: () => load({ data: { userIds: unique.slice(0, 500) } }),
    enabled: unique.length > 0,
    staleTime: 3600000,
  });
  return (q.data ?? {}) as Record<number, string>;
}

/** A Discord member's picture: the one the bot saved, or Discord's default for their ID. */
export function discordAvatar(userId: string | null | undefined, saved?: string | null) {
  if (saved) return saved;
  if (!userId || !/^\d{5,25}$/.test(userId)) return null;
  const index = Number((BigInt(userId) >> 22n) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

/** Grey placeholder rows that shimmer while a list loads, shaped like the real rows. */
export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="mp-skeleton" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="mp-skel-row" style={{ animationDelay: `${i * 80}ms` }}>
          <span className="mp-skel mp-skel-face" />
          <span className="mp-skel-lines">
            <span className="mp-skel" style={{ width: `${38 + ((i * 17) % 30)}%` }} />
            <span className="mp-skel" style={{ width: `${62 + ((i * 11) % 25)}%` }} />
            <span className="mp-skel is-short" />
          </span>
        </div>
      ))}
    </div>
  );
}
