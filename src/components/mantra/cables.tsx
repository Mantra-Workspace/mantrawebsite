import { useEffect, useRef, useState } from "react";
import { FOUNDER_1_PATH, FOUNDER_2_PATH, FOUNDER_3_PATH, MantraMark } from "./brand";

/**
 * "Where Mantra comes from": the three founding groups on the left, cables running into the
 * Mantra mark, and Mantra feeding every group that uses it on the right.
 * Same motion as the hero: the cables draw in on one ease-out curve, then data dots run along
 * them in a seamless loop. It starts when the diagram scrolls into view and plays once.
 */
const COMPANIES = [
  { name: "byDeer", note: "Design and the website", d: FOUNDER_1_PATH, vb: "0 0 142 200", y: 70 },
  { name: "Milo", note: "The bot and the data", d: FOUNDER_2_PATH, vb: "0 0 205 140", y: 200 },
  {
    name: "Freshway",
    note: "Running real staff teams",
    d: FOUNDER_3_PATH,
    vb: "0 0 125 166",
    y: 330,
  },
];
const OUT = [
  { label: "Your staff", y: 110 },
  { label: "Your Discord", y: 200 },
  { label: "Your Roblox group", y: 290 },
];
const pct = (x: number, y: number) => ({ left: `${x / 10}%`, top: `${(y / 400) * 100}%` });

export function CompanyCables() {
  const ref = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setLive(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setLive(true);
          io.disconnect();
        }
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const inPaths = COMPANIES.map((c) => `M238 ${c.y} C420 ${c.y} 470 200 600 200`);
  const outPaths = OUT.map((o) => `M680 200 C760 200 770 ${o.y} 842 ${o.y}`);

  return (
    <div
      ref={ref}
      className={`cables ${live ? "is-live" : ""}`}
      role="img"
      aria-label="byDeer, Milo and Freshway feed into Mantra, which feeds your staff, Discord server and Roblox group"
    >
      <svg
        className="cables-svg"
        viewBox="0 0 1000 400"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {[...inPaths, ...outPaths].map((d, i) => (
          <path
            key={`l${i}`}
            d={d}
            pathLength={100}
            className="hf-line"
            style={{ animationDelay: `${(i < 3 ? 0 : 700) + (i % 3) * 120}ms` }}
          />
        ))}
        {[...inPaths, ...outPaths].map((d, i) => (
          <path
            key={`d${i}`}
            d={d}
            pathLength={100}
            className="hf-dot"
            style={{ animationDelay: `${1600 + i * 800}ms` }}
          />
        ))}
      </svg>
      {COMPANIES.map((c, i) => (
        <div
          key={c.name}
          className="cable-node cable-company"
          style={{ ...pct(150, c.y), animationDelay: `${i * 110}ms` }}
        >
          <svg viewBox={c.vb} className="cable-logo" aria-hidden="true">
            <path d={c.d} fill="currentColor" />
          </svg>
          <span>
            <strong>{c.name}</strong>
            <small>{c.note}</small>
          </span>
        </div>
      ))}
      <div className="cable-node cable-core" style={{ ...pct(640, 200), animationDelay: "520ms" }}>
        <MantraMark size={46} />
      </div>
      {OUT.map((o, i) => (
        <div
          key={o.label}
          className="cable-node cable-out"
          style={{ ...pct(900, o.y), animationDelay: `${900 + i * 110}ms` }}
        >
          {o.label}
        </div>
      ))}
    </div>
  );
}
