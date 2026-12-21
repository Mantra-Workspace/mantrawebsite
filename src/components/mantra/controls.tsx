import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Clock,
  Search,
} from "lucide-react";
import { GlassCard, GlassLayer } from "@/components/liquid-glass";

/** Closes a popover when clicking outside it or pressing Escape. */
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) =>
      ref.current && !ref.current.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

export interface SelectOption<V extends string> {
  value: V;
  label: string;
  hint?: string | undefined;
  icon?: ReactNode;
}

/**
 * Custom dropdown. Works with forms through `name` (renders a hidden input).
 * Keyboard: arrows to move, Enter to pick, Escape to close, type to search long lists.
 */
export function Select<V extends string>({
  value,
  onChange,
  options,
  placeholder = "Choose…",
  label,
  name,
  disabled,
  size = "md",
  searchable,
}: {
  value: V | null | undefined;
  onChange: (v: V) => void;
  options: SelectOption<V>[];
  placeholder?: string;
  label?: string;
  name?: string;
  disabled?: boolean;
  size?: "sm" | "md";
  searchable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const ref = useDismiss(open, () => setOpen(false));
  const current = options.find((o) => o.value === value);
  // Every longer list gets a search box, so all dropdowns look and work the same way.
  const canSearch = searchable ?? options.length >= 4;
  const shown = useMemo(
    () =>
      query ? options.filter((o) => o.label.toLowerCase().includes(query.toLowerCase())) : options,
    [options, query],
  );

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(
        Math.max(
          0,
          options.findIndex((o) => o.value === value),
        ),
      );
    }
  }, [open, options, value]);

  function pick(o: SelectOption<V>) {
    onChange(o.value);
    setOpen(false);
  }

  return (
    <div className={`sel sel-${size} ${open ? "is-open" : ""}`} ref={ref}>
      {name && <input type="hidden" name={name} value={value ?? ""} />}
      <button
        type="button"
        data-glass-host=""
        className="sel-trigger glass-trigger"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={label}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <GlassLayer material="clear" tint={0.7} blur={4} swell={false} pull={false} />
        {current?.icon}
        <span className={current ? "" : "sel-placeholder"}>{current?.label ?? placeholder}</span>
        <ChevronDown size={15} className="sel-chevron" />
      </button>
      {open && (
        <GlassCard
          material="clear"
          tint={0.8}
          blur={10}
          className="sel-pop sel-pop-glass rounded-[16px]"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(shown.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              const o = shown[active];
              if (o) pick(o);
            }
          }}
        >
          {canSearch && (
            <label className="sel-search">
              <Search size={14} />
              <input
                autoFocus
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                placeholder="Search…"
                aria-label="Search options"
              />
            </label>
          )}
          <ul
            id={listId}
            role="listbox"
            tabIndex={-1}
            ref={(el) => {
              if (!canSearch) el?.focus();
            }}
          >
            {shown.map((o, i) => (
              <li
                key={o.value}
                role="option"
                aria-selected={o.value === value}
                className={`sel-opt ${i === active ? "is-active" : ""}`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
              >
                {o.icon}
                <span className="sel-opt-text">
                  {o.label}
                  {o.hint && <small>{o.hint}</small>}
                </span>
                {o.value === value && <Check size={15} className="sel-check" />}
              </li>
            ))}
            {!shown.length && <li className="sel-empty">Nothing matches</li>}
          </ul>
        </GlassCard>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------- dates
const pad = (n: number) => String(n).padStart(2, "0");
const toKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (k: string) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
};
const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

/** Month grid. Weeks start on Monday. */
export function Calendar({
  value,
  onChange,
  min,
  marks,
}: {
  value: string | null;
  onChange: (key: string) => void;
  min?: string;
  marks?: Set<string>;
}) {
  const [view, setView] = useState(() => {
    const d = value ? fromKey(value) : new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const today = toKey(new Date());
  const first = (view.getDay() + 6) % 7; // Monday = 0
  const days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  const cells: (string | null)[] = [
    ...Array<null>(first).fill(null),
    ...Array.from({ length: days }, (_, i) =>
      toKey(new Date(view.getFullYear(), view.getMonth(), i + 1)),
    ),
  ];
  return (
    <div className="cal">
      <div className="cal-head">
        <button
          type="button"
          className="icon-btn"
          aria-label="Previous month"
          onClick={() => setView(new Date(view.getFullYear(), view.getMonth() - 1, 1))}
        >
          <ChevronLeft size={16} />
        </button>
        <strong>{view.toLocaleDateString([], { month: "long", year: "numeric" })}</strong>
        <button
          type="button"
          className="icon-btn"
          aria-label="Next month"
          onClick={() => setView(new Date(view.getFullYear(), view.getMonth() + 1, 1))}
        >
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="cal-grid" role="grid">
        {WEEKDAYS.map((w) => (
          <span key={w} className="cal-dow">
            {w}
          </span>
        ))}
        {cells.map((k, i) =>
          k ? (
            <button
              type="button"
              key={k}
              className={`cal-day ${k === value ? "is-selected" : ""} ${k === today ? "is-today" : ""} ${marks?.has(k) ? "has-mark" : ""}`}
              disabled={!!min && k < min}
              onClick={() => onChange(k)}
            >
              {Number(k.slice(-2))}
            </button>
          ) : (
            <span key={`e${i}`} />
          ),
        )}
      </div>
    </div>
  );
}

/** Date field with a popover calendar. Value is YYYY-MM-DD. */
export function DatePicker({
  value,
  onChange,
  name,
  min,
  label = "Date",
}: {
  value: string;
  onChange: (key: string) => void;
  name?: string;
  min?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const shown = value
    ? fromKey(value).toLocaleDateString([], {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "Pick a date";
  return (
    <div className={`sel ${open ? "is-open" : ""}`} ref={ref}>
      {name && <input type="hidden" name={name} value={value} />}
      <button
        type="button"
        data-glass-host=""
        className="sel-trigger glass-trigger"
        aria-label={label}
        onClick={() => setOpen(!open)}
      >
        <GlassLayer material="clear" tint={0.7} blur={4} swell={false} pull={false} />
        <CalendarDays size={15} />
        <span>{shown}</span>
        <ChevronDown size={15} className="sel-chevron" />
      </button>
      {open && (
        <GlassCard
          material="clear"
          tint={0.8}
          blur={10}
          className="sel-pop sel-pop-glass sel-pop-cal rounded-[16px]"
        >
          <Calendar
            value={value}
            {...(min ? { min } : {})}
            onChange={(k) => {
              onChange(k);
              setOpen(false);
            }}
          />
        </GlassCard>
      )}
    </div>
  );
}

const TIMES = Array.from(
  { length: 96 },
  (_, i) => `${pad(Math.floor(i / 4))}:${pad((i % 4) * 15)}`,
);
/** Time in 15-minute steps (24h values, shown in the viewer's locale). */
export function TimeSelect({
  value,
  onChange,
  name,
}: {
  value: string;
  onChange: (v: string) => void;
  name?: string;
}) {
  const options = useMemo(
    () =>
      TIMES.map((t) => ({
        value: t,
        label: new Date(`2000-01-01T${t}`).toLocaleTimeString([], {
          hour: "numeric",
          minute: "2-digit",
        }),
        icon: <Clock size={14} />,
      })),
    [],
  );
  return (
    <Select
      value={value}
      onChange={onChange}
      options={options}
      label="Time"
      searchable={false}
      {...(name ? { name } : {})}
    />
  );
}

export { toKey as dateKey, fromKey as parseDateKey };
