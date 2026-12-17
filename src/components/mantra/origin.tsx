import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { MantraMark } from "./brand";

const SEEN_KEY = "mantra-origin-seen";
const founders = [
  { src: "/brand/founder-1.png", w: 142, h: 200 },
  { src: "/brand/founder-2.png", w: 205, h: 140 },
  { src: "/brand/founder-3.png", w: 125, h: 166 },
];

type Phase = "idle" | "playing" | "done";

/**
 * The three founding logos slide together and become the Mantra mark.
 * Plays once, the first time it scrolls into view; after that (including on refresh)
 * it shows the finished state straight away.
 */
export function OriginStory() {
  const ref = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>("idle");

  useEffect(() => {
    let seen = false;
    try {
      seen = localStorage.getItem(SEEN_KEY) === "1";
    } catch {
      /* storage blocked: just play it */
    }
    if (seen) {
      setPhase("done");
      return;
    }
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setPhase("done");
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          io.disconnect();
          play();
        }
      },
      { threshold: 0.55 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (phase !== "playing") return;
    const t = setTimeout(() => {
      setPhase("done");
      try {
        localStorage.setItem(SEEN_KEY, "1");
      } catch {
        /* ignore */
      }
    }, 2700);
    return () => clearTimeout(t);
  }, [phase]);

  function play() {
    setPhase("idle");
    requestAnimationFrame(() => requestAnimationFrame(() => setPhase("playing")));
  }

  return (
    <section className="origin-section">
      <div className="section-head">
        <span className="eyebrow">Who's behind it</span>
        <h2>Three teams, one Mantra</h2>
        <p>
          We run Roblox groups ourselves. Mantra is what we built when we got tired of the
          spreadsheets.
        </p>
      </div>
      <div
        ref={ref}
        className={`origin is-${phase}`}
        aria-label="Three founding logos merge into the Mantra logo"
        role="img"
      >
        <span className="origin-pulse" />
        {founders.map((f, i) => (
          <span
            key={f.src}
            className={`origin-logo origin-logo-${i + 1}`}
            style={{
              maskImage: `url(${f.src})`,
              WebkitMaskImage: `url(${f.src})`,
              aspectRatio: `${f.w} / ${f.h}`,
            }}
          />
        ))}
        <span className="origin-mark">
          <MantraMark size={150} />
        </span>
      </div>
      <div className={`origin-credits is-${phase}`}>
        {founders.map((f) => (
          <span
            key={f.src}
            className="origin-credit"
            style={{
              maskImage: `url(${f.src})`,
              WebkitMaskImage: `url(${f.src})`,
              aspectRatio: `${f.w} / ${f.h}`,
            }}
          />
        ))}
        {phase === "done" && (
          <button className="text-link origin-replay" onClick={play}>
            <RotateCcw size={13} /> Play again
          </button>
        )}
      </div>
    </section>
  );
}
