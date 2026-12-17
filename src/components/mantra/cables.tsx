import { useEffect, useRef, useState } from "react";
import { FOUNDER_1_PATH, FOUNDER_2_PATH, FOUNDER_3_PATH, MantraMark } from "./brand";

/**
 * byDeer, Milo and Freshway, each wired into the Mantra mark.
 * Same motion as the hero: the blocks settle in, the cables draw on one ease-out curve,
 * the Mantra mark lands, then data dots run along the cables in a seamless loop.
 * Starts when it scrolls into view and plays once.
 */
const COMPANIES = [
  { name: "byDeer", d: FOUNDER_1_PATH, vb: "0 0 142 200", y: 70 },
  { name: "Milo", d: FOUNDER_2_PATH, vb: "0 0 205 140", y: 200 },
  { name: "Freshway", d: FOUNDER_3_PATH, vb: "0 0 125 166", y: 330 },
];
const pct = (x: number, y: number) => ({ left: `${x / 10}%`, top: `${(y / 400) * 100}%` });

export function CompanyCables() {
  const ref = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);
  useEffect(() => {
    const el = ref.current;
    // Already on screen when the page opens: start straight away.
    const r = el?.getBoundingClientRect();
    if (!el || typeof IntersectionObserver === "undefined" || (r && r.top < window.innerHeight * 0.9)) {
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
      { threshold: 0.3 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const paths = COMPANIES.map((c) => `M300 ${c.y} C500 ${c.y} 560 200 712 200`);

  return (
    <div
      ref={ref}
      className={`cables ${live ? "is-live" : ""}`}
      role="img"
      aria-label="byDeer, Milo and Freshway coming together as Mantra"
    >
      <svg
        className="cables-svg"
        viewBox="0 0 1000 400"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {paths.map((d, i) => (
          <path
            key={`l${i}`}
            d={d}
            pathLength={100}
            className="hf-line"
            style={{ animationDelay: `${350 + i * 120}ms` }}
          />
        ))}
        {paths.map((d, i) => (
          <path
            key={`d${i}`}
            d={d}
            pathLength={100}
            className="hf-dot"
            style={{ animationDelay: `${1700 + i * 1600}ms` }}
          />
        ))}
      </svg>
      {COMPANIES.map((c, i) => (
        <div
          key={c.name}
          className="cable-node cable-company"
          style={{ ...pct(220, c.y), animationDelay: `${i * 110}ms` }}
        >
          <svg viewBox={c.vb} className="cable-logo" aria-hidden="true">
            <path d={c.d} fill="currentColor" />
          </svg>
          <strong>{c.name}</strong>
        </div>
      ))}
      <div className="cable-node cable-core" style={{ ...pct(770, 200), animationDelay: "1050ms" }}>
        <MantraMark size={52} />
      </div>
    </div>
  );
}
