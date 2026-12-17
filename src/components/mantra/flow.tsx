import { Activity, CalendarDays, Gauge, TrendingUp } from "lucide-react";
import { DiscordIcon, MantraMark, RobloxIcon } from "./brand";

/**
 * Hero diagram. The moving "data" dots are a tiny dash sliding along each line
 * (a stroke-dashoffset animation), which is far cheaper than SVG motion paths.
 * Roblox and Discord sync both ways with Mantra, which feeds
 * sessions, promotions, activity and quota. Coordinates live in a 1000x360 box;
 * nodes are positioned in percentages so they stay on the lines at any width.
 */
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
  d: o.y === 180 ? "M575 180 L840 180" : `M575 180 C690 180 720 ${o.y} 840 ${o.y}`,
}));

const pct = (x: number, y: number) => ({ left: `${x / 10}%`, top: `${(y / 360) * 100}%` });

export function FlowAnimation({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={`flow ${compact ? "flow-compact" : ""}`}
      role="img"
      aria-label="Roblox and Discord sync with Mantra, which runs sessions, promotions, activity and quota"
    >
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
              style={{ animationDelay: `${0.1 + i * 0.05}s` }}
            />
            <path
              d={p.d}
              pathLength={100}
              className="flow-dot"
              style={{ animationDelay: `${0.9 + i * 0.5}s` }}
            />
            <path
              d={p.d}
              pathLength={100}
              className="flow-dot flow-dot-back"
              style={{ animationDelay: `${1.9 + i * 0.5}s` }}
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
              style={{ animationDelay: `${0.3 + i * 0.05}s` }}
            />
            <path
              d={p.d}
              pathLength={100}
              className="flow-dot"
              style={{ animationDelay: `${1.3 + i * 0.3}s` }}
            />
          </g>
        ))}
      </svg>

      <div className="flow-node flow-source" style={pct(95, 110)}>
        <RobloxIcon size={34} />
        <span>Roblox</span>
      </div>
      <div
        className="flow-node flow-source flow-discord"
        style={{ ...pct(95, 250), animationDelay: "0.05s" }}
      >
        <DiscordIcon size={38} />
        <span>Discord</span>
      </div>

      <div className="flow-node flow-core" style={pct(500, 180)}>
        <MantraMark size={compact ? 76 : 104} />
        <strong>Mantra</strong>
      </div>

      {outputs.map((o, i) => (
        <div
          key={o.label}
          className="flow-node flow-output"
          style={{ ...pct(852, o.y), animationDelay: `${0.25 + i * 0.05}s` }}
        >
          <o.icon size={22} strokeWidth={1.75} />
          <span className="flow-output-text">
            <strong>{o.label}</strong>
            <small>{o.sub}</small>
          </span>
        </div>
      ))}
    </div>
  );
}
