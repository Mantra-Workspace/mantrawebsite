import { useEffect, useState, type CSSProperties } from "react";
import { Activity, CalendarDays, Gauge, TrendingUp } from "lucide-react";
import { DiscordIcon, MantraMark, RobloxIcon } from "./brand";

/**
 * Hero flow diagram.
 *
 * Every time the page loads (including a refresh), the three founding logos are
 * pulled together like droplets, blend into one blob through a gooey filter and
 * settle into the Mantra mark at the centre. Then the connector lines draw out
 * to Roblox, Discord and the four outputs, and blue data dots flow along them.
 *
 * Dots are continuous streams: each input line carries 4 evenly spaced dots and
 * each output line carries 2, all moving at the same speed. The two input lines
 * are offset by 500ms and the four output lines are staggered by 500ms, so dots
 * arrive at Mantra and leave toward the outputs at the same rhythm (2 per
 * second each way) with no blink and no pause.
 *
 * Coordinates live in a 1000 x 360 box; nodes are placed in percentages of
 * that box so they stay on the lines at any width.
 */
const MERGE_MS = 3200;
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
const founders = ["/brand/founder-1.png", "/brand/founder-2.png", "/brand/founder-3.png"];

const pct = (x: number, y: number) => ({ left: `${x / 10}%`, top: `${(y / 360) * 100}%` });

type Phase = "pending" | "merge" | "done";

export function FlowAnimation({ compact = false }: { compact?: boolean }) {
  const [phase, setPhase] = useState<Phase>("pending");

  // Play the merge on every load (including refresh) unless motion is reduced.
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setPhase(compact || reduce ? "done" : "merge");
  }, [compact]);

  const wait = phase === "merge" ? MERGE_MS : 0;
  const dotBase = wait + DOT_BASE_MS;
  const delay = (ms: number): CSSProperties => ({ animationDelay: `${wait + ms}ms` });

  return (
    <div
      className={`hf hf-phase-${phase} ${compact ? "hf-compact" : ""}`}
      style={{ "--hf-t": `${wait}ms` } as CSSProperties}
      role="img"
      aria-label="Roblox and Discord sync with Mantra, which runs sessions, promotions, activity and quota"
    >
      {phase !== "pending" && (
        <>
          {/* Gooey metaball filter used by the merge stage */}
          <svg className="hf-defs" width="0" height="0" aria-hidden="true">
            <defs>
              <filter
                id="hf-goo"
                x="-20%"
                y="-20%"
                width="140%"
                height="140%"
                colorInterpolationFilters="sRGB"
              >
                <feGaussianBlur in="SourceGraphic" stdDeviation="8" result="blur" />
                <feColorMatrix
                  in="blur"
                  mode="matrix"
                  values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 30 -14"
                />
              </filter>
              <filter
                id="hf-goo-sm"
                x="-20%"
                y="-20%"
                width="140%"
                height="140%"
                colorInterpolationFilters="sRGB"
              >
                <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="blur" />
                <feColorMatrix
                  in="blur"
                  mode="matrix"
                  values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 30 -14"
                />
              </filter>
            </defs>
          </svg>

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
                  style={{ animationDelay: `${dotBase + i * 500}ms` }}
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
                  style={{ animationDelay: `${dotBase + i * 500}ms` }}
                />
              </g>
            ))}
          </svg>

          <div className="hf-node hf-source" style={{ ...pct(100, 100), ...delay(160) }}>
            <RobloxIcon size={34} />
            <span>Roblox</span>
          </div>
          <div
            className="hf-node hf-source hf-discord"
            style={{ ...pct(100, 260), ...delay(260) }}
          >
            <DiscordIcon size={38} />
            <span>Discord</span>
          </div>

          {phase === "merge" && (
            <>
              <div className="hf-merge" style={pct(500, 180)} aria-hidden="true">
                {founders.map((src, i) => (
                  <span
                    key={src}
                    className={`hf-founder hf-founder-${i + 1}`}
                    style={{ maskImage: `url(${src})`, WebkitMaskImage: `url(${src})` }}
                  />
                ))}
              </div>
              <div className="hf-ripples" style={pct(500, 180)} aria-hidden="true">
                <span className="hf-ripple" />
                <span className="hf-ripple hf-ripple-2" />
              </div>
            </>
          )}

          <div
            className={`hf-node hf-core ${phase === "merge" ? "is-merging" : ""}`}
            style={pct(500, 180)}
          >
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
  );
}
