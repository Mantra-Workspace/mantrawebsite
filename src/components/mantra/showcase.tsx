import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { MantraMark } from "./brand";

// The product, drawn in code for the marketing pages. Visitors can press the buttons:
// nothing here talks to the server, and the names are made up.

type Tone = "blue" | "green" | "orange" | "red" | "grey";

/** True once the element has scrolled into view, and stays true. */
function useSeen<T extends HTMLElement>(): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, seen];
}

/** Counts 0, 1, 2… up to `steps` after the element is seen. Jumps to the end with reduced motion. */
function useSteps(seen: boolean, steps: number, every: number, wait = 400) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!seen) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setN(steps);
      return;
    }
    const timers = Array.from({ length: steps }, (_, i) =>
      window.setTimeout(() => setN(i + 1), wait + i * every),
    );
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [seen, steps, every, wait]);
  return n;
}

function Tag({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`sc-tag is-${tone}`}>{children}</span>;
}

/** Soft colour that drifts behind a section. Decoration only. */
export function Glow({ className = "" }: { className?: string }) {
  return (
    <div className={`sc-glow ${className}`} aria-hidden="true">
      <i />
      <i />
      <i />
    </div>
  );
}

/** Heading and text on one side, a panel on the other. */
export function Split({
  title,
  text,
  points,
  children,
  flip = false,
}: {
  title: string;
  text: string;
  points?: string[];
  children: ReactNode;
  flip?: boolean;
}) {
  return (
    <section className={`section sc-split ${flip ? "is-flip" : ""}`}>
      <div className="sc-copy reveal">
        <h2>{title}</h2>
        <p>{text}</p>
        {points && (
          <ul>
            {points.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="sc-stage reveal">
        <Glow />
        {children}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ sessions */

const SESSIONS: {
  kind: string;
  tone: Tone;
  title: string;
  when: string;
  slots: [string, string | null][];
}[] = [
  {
    kind: "Training",
    tone: "blue",
    title: "Staff Training",
    when: "Wednesday, 7:00 PM",
    slots: [
      ["Co-host", "Riley"],
      ["Helper", "Sam"],
      ["Helper", null],
    ],
  },
  {
    kind: "Shift",
    tone: "green",
    title: "Evening Shift",
    when: "Wednesday, 9:00 PM",
    slots: [
      ["Co-host", "Taylor"],
      ["Helper", "Casey"],
      ["Helper", null],
    ],
  },
  {
    kind: "Interview",
    tone: "orange",
    title: "Mod Interview",
    when: "Friday, 6:00 PM",
    slots: [
      ["Host", "Jordan"],
      ["Notes", null],
    ],
  },
];
const FILLED_BY_TEAM = SESSIONS.flatMap((s) => s.slots).filter(([, who]) => who).length;

/** The sessions page in its window. Names fill in, and open slots can be claimed. */
export function SessionsWindow() {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const shown = useSteps(seen, FILLED_BY_TEAM, 260, 500);
  const [mine, setMine] = useState<string[]>([]);
  let order = 0;
  return (
    <div className="sc-window" ref={ref}>
      <div className="sc-side" aria-hidden="true">
        <strong>Northwind City</strong>
        <small>Staff portal</small>
        {["Overview", "Sessions", "Activity", "Leave", "Team", "Announcements", "Documents"].map(
          (n) => (
            <span key={n} className={n === "Sessions" ? "is-on" : ""}>
              {n}
            </span>
          ),
        )}
      </div>
      <div className="sc-main">
        <h3>Shifts, trainings &amp; events</h3>
        <p className="sc-sub">Press an open slot to take it.</p>
        <div className="sc-sessions">
          {SESSIONS.map((s) => (
            <div key={s.title} className="sc-session">
              <Tag tone={s.tone}>{s.kind}</Tag>
              <h4>{s.title}</h4>
              <small>{s.when}</small>
              {s.slots.map(([role, who], i) => {
                const id = `${s.title}-${i}`;
                if (who) {
                  const on = ++order <= shown;
                  return (
                    <div key={id} className={`sc-slot ${on ? "is-taken" : ""}`}>
                      <span>{role}</span>
                      <b>{on ? who : "Open"}</b>
                    </div>
                  );
                }
                const on = mine.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    className={`sc-slot ${on ? "is-taken" : ""}`}
                    aria-pressed={on}
                    onClick={() => setMine((m) => (on ? m.filter((x) => x !== id) : [...m, id]))}
                  >
                    <span>{role}</span>
                    <b>{on ? "You" : "Open"}</b>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- review queue */

type Case = { player: string; kind: string; tone: Tone; note: string; after: [string, string] };
const CASES: Case[] = [
  {
    player: "RobloxPlayer04",
    kind: "Ban",
    tone: "red",
    note: "7 days, by Riley. Clip attached",
    after: ["The ban stays for 7 days.", "The ban is lifted in the game and they can play again."],
  },
  {
    player: "RobloxPlayer02",
    kind: "Kick",
    tone: "orange",
    note: "Spamming, by Alex. Screenshot attached",
    after: ["The kick stays on their record.", "The kick comes off their record."],
  },
  {
    player: "RobloxPlayer11",
    kind: "Warning",
    tone: "blue",
    note: "Language, by Sam. Screenshot attached",
    after: ["The warning stays on their record.", "The warning comes off their record."],
  },
];
type Verdict = "approve" | "decline";

/** The review queue. Approve and decline open the same kind of sheet as the real page. */
export function ReviewPanel() {
  const [done, setDone] = useState<Record<string, Verdict>>({});
  const [ask, setAsk] = useState<{ c: Case; v: Verdict } | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = () => {
    setAsk(null);
    // The button that opened the sheet is gone after a decision, so fall back to the panel.
    window.setTimeout(() => (back.current?.isConnected ? back.current : panel.current)?.focus(), 0);
  };
  useEffect(() => {
    if (ask) cancel.current?.focus({ preventScroll: true });
  }, [ask]);
  const open = (c: Case, v: Verdict, el: HTMLElement) => {
    back.current = el;
    setAsk({ c, v });
  };
  return (
    <div className="sc-panel sc-review" ref={panel} tabIndex={-1}>
      <div inert={!!ask}>
        <div className="sc-head">
          <h3>Review queue</h3>
          {Object.keys(done).length > 0 && (
            <button type="button" className="sc-link" onClick={() => setDone({})}>
              Start over
            </button>
          )}
        </div>
        <p className="sc-sub">Approve to keep it. Decline to undo it in the game.</p>
        {CASES.map((c) => (
          <div key={c.player} className="sc-row">
            <div>
              <strong>
                {c.player} <Tag tone={c.tone}>{c.kind}</Tag>
              </strong>
              <small>{c.note}</small>
            </div>
            {done[c.player] ? (
              <Tag tone={done[c.player] === "approve" ? "green" : "red"}>
                {done[c.player] === "approve" ? "Approved" : "Declined"}
              </Tag>
            ) : (
              <div className="sc-btns">
                <button
                  type="button"
                  aria-label={`Decline ${c.kind} for ${c.player}`}
                  onClick={(e) => open(c, "decline", e.currentTarget)}
                >
                  Decline
                </button>
                <button
                  type="button"
                  className="is-main"
                  aria-label={`Approve ${c.kind} for ${c.player}`}
                  onClick={(e) => open(c, "approve", e.currentTarget)}
                >
                  Approve
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
      {ask && (
        <div
          className="sc-sheet-wrap"
          onClick={(e) => e.target === e.currentTarget && close()}
          onKeyDown={(e) => e.key === "Escape" && close()}
        >
          <div className="sc-sheet" role="dialog" aria-labelledby="sc-sheet-title">
            <h4 id="sc-sheet-title">
              {ask.v === "approve" ? "Approve" : "Decline"} this {ask.c.kind.toLowerCase()}?
            </h4>
            <p>{ask.c.after[ask.v === "approve" ? 0 : 1]} Your name is saved in the log.</p>
            <div>
              <button type="button" ref={cancel} onClick={close}>
                Cancel
              </button>
              <button
                type="button"
                className={ask.v === "approve" ? "is-main" : "is-red"}
                onClick={() => {
                  setDone((d) => ({ ...d, [ask.c.player]: ask.v }));
                  close();
                }}
              >
                {ask.v === "approve" ? "Approve" : "Decline"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* --------------------------------------------------------------------- quota */

/** Points counting up to the weekly goal. */
export function QuotaPanel() {
  const goal = 360;
  const [ref, seen] = useSeen<HTMLDivElement>();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!seen) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setN(goal);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min((now - start) / 1900, 1);
      setN(Math.round((goal * (1 - (1 - t) ** 3)) / 3) * 3);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [seen]);
  return (
    <div className="sc-quota" ref={ref}>
      <span className="sr-only">Example: 360 of 360 points this week</span>
      <strong aria-hidden="true">{n}</strong>
      <div className="sc-bar" aria-hidden="true">
        <i style={{ transform: `scaleX(${n / goal})` }} />
      </div>
      <small aria-hidden="true">of {goal} points this week</small>
      <dl>
        <div>
          <dt>1 minute in game</dt>
          <dd>3 points</dd>
        </div>
        <div>
          <dt>1 Discord message</dt>
          <dd>3 points</dd>
        </div>
      </dl>
    </div>
  );
}

/* --------------------------------------------------------------------- ranks */

const RANKS: { name: string; from: [string, Tone]; to: [string, Tone] }[] = [
  { name: "Riley", from: ["Helper", "green"], to: ["Moderator", "blue"] },
  { name: "Sam", from: ["Moderator", "blue"], to: ["Supervisor", "orange"] },
  { name: "Jordan", from: ["Trainee", "grey"], to: ["Helper", "green"] },
  { name: "Casey", from: ["Supervisor", "orange"], to: ["Manager", "red"] },
];

/** Ranks changing by themselves, one after the other. */
export function RanksPanel() {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const n = useSteps(seen, RANKS.length, 520, 700);
  return (
    <div className="sc-ranks" ref={ref}>
      {RANKS.map((r, i) => {
        const [label, tone] = i < n ? r.to : r.from;
        return (
          <div key={r.name} className="sc-row">
            <div>
              <strong>{r.name}</strong>
              <small>{i < n ? "Synced from Roblox" : "Ranked in the group"}</small>
            </div>
            <span key={label} className="sc-swap">
              <Tag tone={tone}>{label}</Tag>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/* ----------------------------------------------------------- questions strip */

const ANSWERS: [question: string, title: string, text: string, time: string][] = [
  ["Who approved this?", "Alex approved the ban", "The clip is attached.", "6:41 PM"],
  ["Who's hosting tonight?", "Riley is co-hosting", "Staff Training at 7:00 PM.", "6:48 PM"],
  ["Did they hit quota?", "Sam hit quota", "360 of 360 points this week.", "6:52 PM"],
  ["Who ranked them?", "Casey is a Manager now", "Rank synced from Roblox.", "6:55 PM"],
];

/** The questions staff chats are full of, each one answered by a notification. */
export function Answers() {
  return (
    <section className="section sc-answers">
      <Glow />
      <h2 className="reveal">Stop asking in staff chat</h2>
      <ul>
        {ANSWERS.map(([q, title, text, time]) => (
          <li key={q} className="reveal">
            <span>{q}</span>
            <div className="sc-note">
              <MantraMark size={34} />
              <div>
                <strong>{title}</strong>
                <small>{text}</small>
              </div>
              <time>{time}</time>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------- discord */

/** A session posted by the bot, with staff replying under it. */
export function DiscordPanel() {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const n = useSteps(seen, 3, 800, 300);
  const show = (i: number) => `sc-msg ${n >= i ? "is-in" : ""}`;
  return (
    <div className="sc-panel sc-discord" ref={ref}>
      <h3># sessions</h3>
      <div className={show(1)}>
        <MantraMark size={34} />
        <div>
          <strong>
            Mantra <small>Today at 6:30 PM</small>
          </strong>
          <div className="sc-embed">
            <h4>Staff Training</h4>
            <small>Wednesday at 7:00 PM, 60 min</small>
            <dl>
              <div>
                <dt>Co-host</dt>
                <dd>Riley</dd>
              </div>
              <div>
                <dt>Helper</dt>
                <dd>Sam</dd>
              </div>
              <div>
                <dt>Helper</dt>
                <dd>Jordan</dd>
              </div>
            </dl>
          </div>
        </div>
      </div>
      <p className={show(2)}>
        <strong>Riley</strong> I'll be there
      </p>
      <p className={show(3)}>
        <strong>Casey</strong> See you at 7!
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------- access */

const LEVELS = ["No access", "Staff", "Manager", "Admin"];
const START: Record<string, string> = {
  Guest: "No access",
  Moderator: "Staff",
  Supervisor: "Manager",
  Owner: "Admin",
};

/** One invite link, and what each Roblox rank gets from it. The levels can be changed. */
export function AccessPanel() {
  const [levels, setLevels] = useState(START);
  return (
    <div className="sc-panel">
      <h3>Invite your staff</h3>
      <div className="sc-field">mantra.bydeer.dev/join/NW4K2</div>
      <p className="sc-sub">What each rank gets</p>
      {Object.entries(levels).map(([rank, level]) => (
        <div key={rank} className="sc-row sc-access" role="group" aria-label={`Access for ${rank}`}>
          <strong>{rank}</strong>
          <div className="sc-seg">
            {LEVELS.map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={l === level}
                onClick={() => setLevels((s) => ({ ...s, [rank]: l }))}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------- appeal */

/** Everything about one appeal, in order. */
export function AppealPanel() {
  return (
    <div className="sc-panel">
      <h3>Appeal from RobloxPlayer02</h3>
      <ol className="sc-story">
        {[
          ["Kicked by Alex", "Spamming in chat"],
          ["Evidence attached", "1 clip, 2 screenshots"],
          ["Appeal sent", "“It won't happen again, sorry!”"],
          ["Ready for a decision", "Everything is on one page"],
        ].map(([t, s]) => (
          <li key={t}>
            <strong>{t}</strong>
            <small>{s}</small>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* -------------------------------------------------------------------- verify */

/** A new member verifying, and the roles they get for their rank. */
export function VerifyPanel() {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const n = useSteps(seen, 3, 900, 300);
  const show = (i: number) => `sc-msg ${n >= i ? "is-in" : ""}`;
  return (
    <div className="sc-panel sc-discord" ref={ref}>
      <h3># verify</h3>
      <p className={show(1)}>
        <strong>Jordan</strong> /verify
      </p>
      <div className={show(2)}>
        <MantraMark size={34} />
        <div>
          <strong>
            Mantra <small>Today at 5:02 PM</small>
          </strong>
          <div className="sc-embed">
            <h4>You're verified, Jordan</h4>
            <small>Your roles match your Roblox rank.</small>
            <div className="sc-tags">
              <Tag tone="green">Helper</Tag>
              <Tag tone="blue">Staff</Tag>
              <Tag tone="grey">Verified</Tag>
            </div>
          </div>
        </div>
      </div>
      <p className={show(3)}>
        <strong>Sam</strong> Welcome to the team!
      </p>
    </div>
  );
}
