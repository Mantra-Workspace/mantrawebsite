import { useEffect, useState } from "react";
import { Activity, CalendarDays, Gauge, TrendingUp } from "lucide-react";
import { DiscordIcon, MantraMark, RobloxIcon } from "./brand";

/**
 * Hero diagram.
 *
 * When someone opens the site: the three founding logos slide together in the centre and become the
 * Mantra mark, then the data lines draw out to Roblox, Discord and the outputs.
 * Refreshing (or coming back to the home page in the same tab) skips the merge and the
 * diagram just appears. Opening the site again in a new tab or window plays it again.
 * This uses sessionStorage, which survives reloads but not a new tab.
 *
 * The moving "data" dots are a tiny dash sliding along each line (a stroke-dashoffset
 * animation), which is far cheaper than SVG motion paths. Coordinates live in a
 * 1000x360 box; nodes are positioned in percentages so they stay on the lines.
 */
const SEEN_KEY = "mantra-intro-played";
const MERGE_SECONDS = 1.9;

const IN = [
  { id: "in-roblox", d: "M150 110 C290 110 320 180 425 180" },
  { id: "in-discord", d: "M150 250 C290 250 320 180 425 180" },
];
const outputs = [
  { label: "Sessions", sub: "Trainings and shifts", icon: CalendarDays, y: 45 },
  { label: "Promotions", sub: "Ranks and records", icon: TrendingUp, y: 135 },
  { label: "Activity", sub: "Time in game", icon: Activity, y: 225 },
  { label: "Quota", sub: "Weekly targets", icon: Gauge, y: 315 },
];
const OUT = outputs.map((o, i) => ({
  id: `out-${i}`,
  d: `M575 180 C690 180 720 ${o.y} 840 ${o.y}`,
}));
const founders = [
  { src: "/brand/founder-1.png", ratio: "142 / 200", h: 96 },
  { src: "/brand/founder-2.png", ratio: "205 / 140", h: 72 },
  { src: "/brand/founder-3.png", ratio: "125 / 166", h: 90 },
];

const pct = (x: number, y: number) => ({ left: `${x / 10}%`, top: `${(y / 360) * 100}%` });

type Phase = "pending" | "merge" | "done";

export function FlowAnimation({ compact = false }: { compact?: boolean }) {
  // Decide on the client whether to play the merge, before anything animates.
  const [phase, setPhase] = useState<Phase>("pending");
  useEffect(() => {
    let seen = compact;
    try {
      seen = seen || sessionStorage.getItem(SEEN_KEY) === "1";
    } catch {
      /* storage blocked: play it */
    }
    setPhase(seen ? "done" : "merge");
    if (seen) return;
    // Only remember it once the merge has actually played, so a quick reload (or React
    // running effects twice in development) doesn't skip it.
    const timer = setTimeout(() => {
      try {
        sessionStorage.setItem(SEEN_KEY, "1");
      } catch {
        /* ignore */
      }
    }, MERGE_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [compact]);

  const t = phase === "merge" ? MERGE_SECONDS : 0; // everything else waits for the merge
  const d = (s: number) => ({ animationDelay: `${t + s}s` });

  return (
    <div
      className={`flow ${compact ? "flow-compact" : ""} flow-phase-${phase}`}
      role="img"
      aria-label="Roblox and Discord sync with Mantra, which runs sessions, promotions, activity and quota"
    >
      {phase !== "pending" && (
        <>
          <svg
            className="flow-lines"
            viewBox="0 0 1000 360"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <marker
                id="flow-head"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M0 1 L9 5 L0 9 Z" className="flow-arrow" />
              </marker>
            </defs>
            {IN.map((p, i) => (
              <g key={p.id}>
                <path
                  id={p.id}
                  d={p.d}
                  className="flow-track"
                  markerStart="url(#flow-head)"
                  markerEnd="url(#flow-head)"
                  style={d(0.05 + i * 0.05)}
                />
                <path d={p.d} pathLength={100} className="flow-dot" style={d(0.8 + i * 0.5)} />
                <path
                  d={p.d}
                  pathLength={100}
                  className="flow-dot flow-dot-back"
                  style={d(1.8 + i * 0.5)}
                />
              </g>
            ))}
            {OUT.map((p, i) => (
              <g key={p.id}>
                <path
                  id={p.id}
                  d={p.d}
                  className="flow-track"
                  markerEnd="url(#flow-head)"
                  style={d(0.2 + i * 0.06)}
                />
                <path d={p.d} pathLength={100} className="flow-dot" style={d(1.1 + i * 0.3)} />
              </g>
            ))}
          </svg>

          <div className="flow-node flow-source" style={{ ...pct(95, 110), ...d(0.35) }}>
            <RobloxIcon size={34} />
            <span>Roblox</span>
          </div>
          <div
            className="flow-node flow-source flow-discord"
            style={{ ...pct(95, 250), ...d(0.45) }}
          >
            <DiscordIcon size={38} />
            <span>Discord</span>
          </div>

          {phase === "merge" && (
            <div className="flow-merge" style={pct(500, 180)} aria-hidden="true">
              <span className="merge-pulse" />
              {founders.map((f, i) => (
                <span
                  key={f.src}
                  className={`merge-logo merge-logo-${i + 1}`}
                  style={{
                    height: f.h,
                    aspectRatio: f.ratio,
                    maskImage: `url(${f.src})`,
                    WebkitMaskImage: `url(${f.src})`,
                  }}
                />
              ))}
            </div>
          )}

          <div
            className={`flow-node flow-core ${phase === "merge" ? "is-merging" : ""}`}
            style={pct(500, 180)}
          >
            <MantraMark size={compact ? 76 : 104} />
            <strong>Mantra</strong>
          </div>

          {outputs.map((o, i) => (
            <div
              key={o.label}
              className="flow-node flow-output"
              style={{ ...pct(852, o.y), ...d(0.5 + i * 0.07) }}
            >
              <o.icon size={22} strokeWidth={1.75} />
              <span className="flow-output-text">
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
