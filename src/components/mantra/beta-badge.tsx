import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// The "Beta 1.0" badge by the logo. Click it and the words get drawn big in the middle of the
// screen, stroke by stroke, then shrink and fly back to their place at the side.

const STROKES = [
  // B
  "M40 160 V40 H82 a30 30 0 0 1 0 60 H40 M82 100 h6 a30 30 0 0 1 0 60 H40",
  // e
  "M150 124 H218 A34 34 0 1 0 208 148",
  // t
  "M264 52 V136 a24 24 0 0 0 24 24 h6",
  "M242 92 H294",
  // a
  "M388 125 a34 34 0 1 0 -68 0 a34 34 0 1 0 68 0",
  "M388 90 V160",
  // 1
  "M448 66 L476 40 V160",
  // . (a round dot)
  "M518 159.9 v0.2",
  // 0
  "M592 40 a34 34 0 0 0 -34 34 v52 a34 34 0 0 0 68 0 v-52 a34 34 0 0 0 -34 -34",
];
const STEP = 120;
const DRAW = 520;
const LINE_AT = STROKES.length * STEP + 160;
const HOLD_UNTIL = LINE_AT + 1000;
const FLY = 760;

export function BetaBadge() {
  const badge = useRef<HTMLButtonElement>(null);
  const art = useRef<SVGSVGElement>(null);
  const [stage, setStage] = useState<"off" | "draw" | "fly" | "land">("off");

  useEffect(() => {
    if (stage === "draw") {
      const t = window.setTimeout(() => setStage("fly"), HOLD_UNTIL);
      const skip = (e: KeyboardEvent) => e.key === "Escape" && setStage("fly");
      window.addEventListener("keydown", skip);
      return () => {
        window.clearTimeout(t);
        window.removeEventListener("keydown", skip);
      };
    }
    if (stage === "fly") {
      const from = art.current?.getBoundingClientRect();
      const to = badge.current?.getBoundingClientRect();
      if (!from || !to || !art.current) return setStage("land");
      const x = to.left + to.width / 2 - (from.left + from.width / 2);
      const y = to.top + to.height / 2 - (from.top + from.height / 2);
      const size = (to.width * 0.78) / from.width;
      const flight = art.current.animate(
        [
          { transform: "none", easing: "cubic-bezier(0.5, 0, 0.9, 0.5)" },
          { transform: "scale(1.06)", offset: 0.18, easing: "cubic-bezier(0.6, 0, 0.15, 1)" },
          { transform: `translate(${x}px, ${y}px) scale(${size})` },
        ],
        { duration: FLY, fill: "forwards" },
      );
      flight.onfinish = () => setStage("land");
      return () => flight.cancel();
    }
    if (stage === "land") {
      const t = window.setTimeout(() => setStage("off"), 700);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [stage]);

  const play = () => {
    if (stage !== "off") return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setStage(calm ? "land" : "draw");
  };
  const showing = stage === "draw" || stage === "fly";

  return (
    <>
      <button
        ref={badge}
        type="button"
        className={`mk-beta ${showing ? "is-away" : ""} ${stage === "land" ? "is-landing" : ""}`}
        aria-label="Beta 1.0. Play the animation"
        translate="no"
        onClick={play}
      >
        Beta 1.0
      </button>
      {showing &&
        createPortal(
          <div
            className={`beta-show ${stage === "fly" ? "is-leaving" : ""}`}
            aria-hidden="true"
            onClick={() => setStage("fly")}
          >
            <svg ref={art} viewBox="0 0 666 230" fill="none">
              {STROKES.map((d, i) => (
                <path
                  key={d}
                  d={d}
                  pathLength={1}
                  style={{ animationDelay: `${i * STEP}ms`, animationDuration: `${DRAW}ms` }}
                />
              ))}
              <path
                className="beta-line"
                d="M44 208 C 190 190, 330 222, 626 200"
                pathLength={1}
                style={{ animationDelay: `${LINE_AT}ms`, animationDuration: "560ms" }}
              />
            </svg>
          </div>,
          document.body,
        )}
    </>
  );
}
