import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Activity, CalendarDays, Gauge, TrendingUp } from "lucide-react";
import {
  DiscordIcon,
  FOUNDER_1_PATH,
  FOUNDER_2_PATH,
  FOUNDER_3_PATH,
  MANTRA_PATH,
  MantraMark,
  RobloxIcon,
} from "./brand";

/**
 * Hero flow diagram.
 *
 * On every page load (including a refresh) the three founding logos are shown
 * as clean vector artwork and hold for a moment, then they melt, pull together like droplets,
 * fuse into one blob through a crisp gooey filter and settle into the exact
 * Mantra mark at the centre. Then the connector lines draw out to Roblox,
 * Discord and the four outputs, and blue data dots flow along them.
 *
 * The merge runs on one requestAnimationFrame clock with smooth easing curves,
 * so every property (position, stretch, fade, scale, filter) stays in step: no
 * holds, no bounce, no jumps. The gooey filter outputs pure black with a steep
 * alpha edge, so the shapes stay sharp on desktop and mobile.
 *
 * Dots are continuous streams: every line carries 2 evenly spaced dots moving
 * at the same speed (4800ms per loop). The six lines are staggered by 800ms,
 * so one dot passes every 800ms across the diagram with no blink or pause.
 *
 * Coordinates live in a 1000 x 360 box; nodes are placed in percentages of
 * that box so they stay on the lines at any width.
 */
/** Clean holding time: the three founder logos hold still long enough to read. */
const HOLD_MS = 1600;
/** Melt duration: the clean artwork eases into liquid; the pull starts after. */
const MELT_MS = 300;
/** Total merge time: hold, then the original 3200ms pull and landing. */
const MERGE_MS = HOLD_MS + 3200;
/** Dots start after the connector lines have finished drawing. */
const DOT_BASE_MS = 1500;

const IN = [
  { id: "in-roblox", d: "M158 100 C272 100 312 180 428 180" },
  { id: "in-discord", d: "M158 260 C272 260 312 180 428 180" },
];
const outputs = [
  { label: "Sessions", sub: "Trainings and shifts", icon: CalendarDays, y: 45 },
  { label: "Promotions", sub: "Ranks and records", icon: TrendingUp, y: 135 },
  { label: "Activity", sub: "Time in game", icon: Activity, y: 225 },
  { label: "Quota", sub: "Weekly targets", icon: Gauge, y: 315 },
];
const OUT = outputs.map((o, i) => ({
  id: `out-${i}`,
  d: `M568 180 C682 180 708 ${o.y} 834 ${o.y}`,
}));

/** Founder artwork: clean vector paths scaled to the same display sizes. */
const FOUNDERS = [
  { d: FOUNDER_1_PATH, vbW: 142, vbH: 200, h: 62, side: -1 },
  { d: FOUNDER_2_PATH, vbW: 205, vbH: 140, h: 45, side: 0 },
  { d: FOUNDER_3_PATH, vbW: 125, vbH: 166, h: 58, side: 1 },
].map((f) => ({ ...f, w: (f.vbW * f.h) / f.vbH, scale: f.h / f.vbH }));

const pct = (x: number, y: number) => ({ left: `${x / 10}%`, top: `${(y / 360) * 100}%` });

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeInOutSine = (t: number) => -(Math.cos(Math.PI * t) - 1) / 2;
/** Eases past the target a little, then settles back: a soft bounce. */
const easeOutBack = (t: number, s = 1.7) => {
  const c = s + 1;
  return 1 + c * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);
};

type Phase = "pending" | "merge" | "done";

/**
 * Merge stage: a single SVG scene driven by one rAF clock.
 * First the three founder logos show as clean artwork and hold still. Then the
 * gooey filter eases in (shapes melt while staying pure black), they pull
 * toward the centre with trailing droplets, fuse, then the Mantra mark emerges
 * from the blob and settles to the exact size and position of the real logo.
 */
function MergeScene({
  rootRef,
  onDone,
}: {
  rootRef: React.RefObject<HTMLDivElement | null>;
  onDone: () => void;
}) {
  const founderRefs = useRef<(SVGGElement | null)[]>([]);
  const tailRefs = useRef<(SVGCircleElement | null)[][]>([[], [], []]);
  const gooBlurRef = useRef<SVGFEGaussianBlurElement | null>(null);
  const gooMatrixRef = useRef<SVGFEColorMatrixElement | null>(null);
  const crispMarkRef = useRef<SVGPathElement | null>(null);
  const rippleRefs = useRef<(SVGCircleElement | null)[]>([]);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    // Measure the real logo so the SVG mark lands on exactly the same spot.
    // Re-measured on resize so the merge stays centred at any width.
    const measure = () => {
      const rootRect = root.getBoundingClientRect();
      const coreSvg = root.querySelector<SVGSVGElement>(".hf-core svg");
      if (!rootRect.width || !coreSvg) return null;
      const coreRect = coreSvg.getBoundingClientRect();
      const unit = 1000 / rootRect.width;
      const narrow = rootRect.width < 720;
      return {
        cx: (coreRect.left + coreRect.width / 2 - rootRect.left) * unit,
        cy: (coreRect.top + coreRect.height / 2 - rootRect.top) * unit,
        markW: coreRect.width * unit,
        k: narrow ? 1.85 : 1.05,
        startX: narrow ? 205 : 250,
      };
    };
    let geo = measure();
    if (!geo) {
      doneRef.current();
      return;
    }
    let currentT = 0;

    const apply = (t: number) => {
      currentT = t;
      const { cx, cy, markW, k, startX } = geo!;
      // Hold stage: clean logos fade and settle in, then stay still.
      const cleanIn = easeOutCubic(seg(t, 0, 340));
      const scaleIn = 0.86 + 0.14 * easeOutCubic(seg(t, 0, 520));
      // Melt: the gooey filter eases in on the same layer, so the clean
      // artwork melts into liquid with no crossfade and no grey frame.
      const melt = easeInOutSine(seg(t, HOLD_MS, HOLD_MS + MELT_MS));
      gooBlurRef.current?.setAttribute("stdDeviation", (4.5 * melt).toFixed(3));
      gooMatrixRef.current?.setAttribute(
        "values",
        `0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 ${(1 + 29 * melt).toFixed(3)} ${(-13 * melt).toFixed(3)}`,
      );
      // Pull and landing timeline (u = 0 at the end of the hold).
      const u = t - HOLD_MS;
      const pull = easeInOutCubic(seg(u, 300, 1850));
      const fadeOut = easeInOutSine(seg(u, 1880, 2350));
      const founderOp = cleanIn * (1 - fadeOut);
      const stretch = Math.sin(Math.PI * pull);
      // Logos are shown a bit larger during the hold, then ease to normal size
      // as they move in.
      const intro = 1.32 - 0.32 * easeInOutSine(seg(u, 300, 760));
      const swell = 1 + 0.07 * easeOutBack(seg(u, 900, 1850), 2.2);

      FOUNDERS.forEach((f, i) => {
        const g = founderRefs.current[i];
        if (!g) return;
        const x = cx + f.side * startX * (1 - pull);
        let sx: number;
        let sy: number;
        if (f.side === 0) {
          sx = (1 - 0.12 * stretch) * swell;
          sy = (1 + 0.22 * stretch) * swell;
        } else {
          sx = 1 + 0.32 * stretch;
          sy = 1 - 0.14 * stretch;
        }
        const s = k * scaleIn * intro;
        g.setAttribute(
          "transform",
          `translate(${x.toFixed(2)} ${cy.toFixed(2)}) scale(${(sx * s).toFixed(4)} ${(sy * s).toFixed(4)})`,
        );
        g.setAttribute("opacity", founderOp.toFixed(3));

        if (f.side !== 0) {
          [110, 220].forEach((lag, j) => {
            const tail = tailRefs.current[i]?.[j];
            if (!tail) return;
            const pLag = easeInOutCubic(seg(u - lag, 300, 1850));
            const tx = cx + f.side * startX * (1 - pLag);
            const r = (j === 0 ? 11 : 7) * k * scaleIn * intro;
            tail.setAttribute("cx", tx.toFixed(2));
            tail.setAttribute("cy", cy.toFixed(2));
            tail.setAttribute("r", r.toFixed(2));
            tail.setAttribute("opacity", (melt * (1 - fadeOut)).toFixed(3));
          });
        }
      });

      // The crisp Mantra mark grows out of the black blob while the founders
      // fade away beneath it (black on black, so the seam is invisible). No
      // filtered copy of the mark is drawn, so its edges stay sharp and clean.
      const markScale = 0.55 + 0.45 * easeOutBack(seg(u, 1900, 3100), 1.9);
      const markTransform = `translate(${cx.toFixed(2)} ${cy.toFixed(2)}) scale(${((markW / 1170) * markScale).toFixed(5)}) translate(-585 -355)`;
      const crispIn = easeOutCubic(seg(u, 1900, 2350));
      if (crispMarkRef.current) {
        crispMarkRef.current.setAttribute("opacity", crispIn.toFixed(3));
        crispMarkRef.current.setAttribute("transform", markTransform);
      }

      // Two thin grey ink rings expand from the merge point as the mark lands.
      [1750, 1900].forEach((start, i) => {
        const ring = rippleRefs.current[i];
        if (!ring) return;
        const q = easeOutCubic(seg(u, start, start + 1100));
        const active = u >= start && u <= start + 1100;
        ring.setAttribute("cx", cx.toFixed(2));
        ring.setAttribute("cy", cy.toFixed(2));
        ring.setAttribute("r", (34 + 112 * q).toFixed(2));
        ring.setAttribute("opacity", active ? (0.7 * Math.sin(Math.PI * q)).toFixed(3) : "0");
      });
    };

    apply(0);

    const onResize = () => {
      const next = measure();
      if (!next) return;
      geo = next;
      apply(currentT);
    };
    window.addEventListener("resize", onResize);

    let raf = 0;
    let startTime = 0;
    let cancelled = false;

    const tick = (now: number) => {
      if (cancelled) return;
      if (!startTime) startTime = now;
      const t = now - startTime;
      if (t >= MERGE_MS) {
        apply(MERGE_MS);
        doneRef.current();
        return;
      }
      apply(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, [rootRef]);

  return (
    <svg
      className="hf-merge-svg"
      viewBox="0 0 1000 360"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      <defs>
        {/* Gooey filter. At the start of the scene it passes the founder
            artwork through unchanged (clean black logos, normal soft edges).
            As the melt runs, the blur and the alpha slope ease up to a steep
            threshold, so the shapes turn into crisp pure-black liquid with no
            grey haze and no colour tint. */}
        <filter
          id="hf-goo"
          filterUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="1000"
          height="360"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur ref={gooBlurRef} in="SourceAlpha" stdDeviation="0" result="blur" />
          <feColorMatrix
            ref={gooMatrixRef}
            in="blur"
            mode="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
            result="goo"
          />
          <feFlood floodColor="currentColor" result="ink" />
          <feComposite in="ink" in2="goo" operator="in" />
        </filter>
      </defs>

      <g filter="url(#hf-goo)">
        {FOUNDERS.map((f, i) => (
          <g
            key={`founder-${i}`}
            ref={(el) => {
              founderRefs.current[i] = el;
            }}
            opacity="0"
          >
            <path
              d={f.d}
              transform={`translate(${(-f.w / 2).toFixed(2)} ${(-f.h / 2).toFixed(2)}) scale(${f.scale.toFixed(5)})`}
              fill="currentColor"
            />
          </g>
        ))}
        {FOUNDERS.map((f, i) =>
          f.side === 0 ? null : (
            <g key={`tail-${i}`}>
              <circle
                ref={(el) => {
                  (tailRefs.current[i] ??= [])[0] = el;
                }}
                r="0"
                fill="currentColor"
                opacity="0"
              />
              <circle
                ref={(el) => {
                  (tailRefs.current[i] ??= [])[1] = el;
                }}
                r="0"
                fill="currentColor"
                opacity="0"
              />
            </g>
          ),
        )}
      </g>

      <path ref={crispMarkRef} d={MANTRA_PATH} fill="currentColor" opacity="0" />

      {[0, 1].map((i) => (
        <circle
          key={i}
          ref={(el) => {
            rippleRefs.current[i] = el;
          }}
          cx="500"
          cy="180"
          r="0"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.12"
          strokeWidth="1.5"
          opacity="0"
        />
      ))}
    </svg>
  );
}

export function FlowAnimation({ compact = false }: { compact?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>("pending");
  const [merging, setMerging] = useState(false);

  // Play the merge on every load (including refresh) unless motion is reduced.
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (compact || reduce) {
      setPhase("done");
      setMerging(false);
    } else {
      setPhase("merge");
      setMerging(true);
    }
  }, [compact]);

  const wait = phase === "merge" ? MERGE_MS : 0;
  const dotBase = wait + DOT_BASE_MS;
  const delay = (ms: number): CSSProperties => ({ animationDelay: `${wait + ms}ms` });

  // A click or tap jumps straight to the finished diagram.
  function skip() {
    if (phase !== "merge" && !merging) return;
    setMerging(false);
    setPhase("done");
  }

  return (
    <div className="hf-wrap">
    <div
      ref={rootRef}
      className={`hf hf-phase-${phase} ${merging ? "is-intro" : ""} ${compact ? "hf-compact" : ""}`}
      role="img"
      aria-label="Roblox and Discord sync with Mantra, which runs sessions, promotions, activity and quota"
      onClick={skip}
    >
      {phase !== "pending" && (
        <>
          <svg
            className="hf-lines"
            viewBox="0 0 1000 360"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <marker
                id="hf-head"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M0 1 L9 5 L0 9 Z" className="hf-arrow" />
              </marker>
            </defs>
            {IN.map((p, i) => (
              <g key={p.id}>
                <path
                  d={p.d}
                  pathLength={100}
                  className="hf-line"
                  markerEnd="url(#hf-head)"
                  style={{ animationDelay: `${wait + 60 + i * 70}ms` }}
                />
                <path
                  d={p.d}
                  pathLength={100}
                  className="hf-dot hf-dot-in"
                  style={{ animationDelay: `${dotBase + i * 800}ms` }}
                />
              </g>
            ))}
            {OUT.map((p, i) => (
              <g key={p.id}>
                <path
                  d={p.d}
                  pathLength={100}
                  className="hf-line"
                  markerEnd="url(#hf-head)"
                  style={{ animationDelay: `${wait + 260 + i * 90}ms` }}
                />
                <path
                  d={p.d}
                  pathLength={100}
                  className="hf-dot hf-dot-out"
                  style={{ animationDelay: `${dotBase + (i + 2) * 800}ms` }}
                />
              </g>
            ))}
          </svg>

          <div className="hf-node hf-source" style={{ ...pct(100, 100), ...delay(160) }}>
            <RobloxIcon size={34} />
            <span>Roblox</span>
          </div>
          <div className="hf-node hf-source hf-discord" style={{ ...pct(100, 260), ...delay(260) }}>
            <DiscordIcon size={38} />
            <span>Discord</span>
          </div>

          {merging && <MergeScene rootRef={rootRef} onDone={() => setMerging(false)} />}

          <div className={`hf-node hf-core ${merging ? "is-merging" : ""}`} style={pct(500, 180)}>
            <MantraMark size={compact ? 52 : 104} />
            <strong>Mantra</strong>
          </div>

          {outputs.map((o, i) => (
            <div
              key={o.label}
              className="hf-node hf-out"
              style={{ ...pct(842, o.y), ...delay(560 + i * 110) }}
            >
              <o.icon size={22} strokeWidth={1.75} />
              <span className="hf-out-text">
                <strong>{o.label}</strong>
                <small>{o.sub}</small>
              </span>
            </div>
          ))}
        </>
      )}
    </div>
    </div>
  );
}
