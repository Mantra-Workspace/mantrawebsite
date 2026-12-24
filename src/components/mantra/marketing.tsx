import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { ComponentType, ReactNode } from "react";
import {
  Activity,
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  Check,
  FileText,
  Gauge,
  Gavel,
  KeyRound,
  Lock,
  LogIn,
  MessagesSquare,
  Plane,
  TrendingUp,
  UsersRound,
} from "lucide-react";
import { WordRise } from "./motion";
import { DiscordIcon, MantraMark, RobloxIcon } from "./brand";
import { getSiteConfig } from "@/lib/mantra/platform.functions";
import {
  getPlanLimits,
  PLAN_FEATURES,
  TIER_EXTRAS,
  planLabel,
  type PlanLimits,
} from "@/lib/mantra/site.functions";

// Marketing sections shared by the home page and the Features, Pricing and Mantra pages.

export const useCases = [
  "Cafés",
  "Hotels",
  "Airlines",
  "Retail stores",
  "Roleplay cities",
  "Restaurants",
  "Theme parks",
  "Schools",
  "Hospitals",
  "Fan groups",
  "Studios",
];

export const featureGroups = [
  {
    title: "Staff",
    items: [
      {
        icon: CalendarDays,
        title: "Sessions",
        text: "Put trainings and shifts on the calendar and the bot posts them in Discord for you.",
      },
      {
        icon: TrendingUp,
        title: "Promotions & infractions",
        text: "Every promotion, warning and strike gets written down, along with who did it.",
      },
      {
        icon: Plane,
        title: "Leave of absence",
        text: "Going on holiday? Staff fill in a request and a manager signs off on it.",
      },
    ],
  },
  {
    title: "Track activity",
    items: [
      {
        icon: Activity,
        title: "Activity",
        text: "Add our script to your game and it logs how long each staff member is in the server.",
      },
      {
        icon: Gauge,
        title: "Quota",
        text: "Set a weekly goal for your staff and see who has reached it.",
      },
      {
        icon: UsersRound,
        title: "Staff roster",
        text: "Hit sync and it pulls everyone from your group ranks. No more copying names by hand.",
      },
    ],
  },
  {
    title: "Your team",
    items: [
      {
        icon: MessagesSquare,
        title: "Team wall",
        text: "Post updates for your staff without digging through Discord channels.",
      },
      {
        icon: FileText,
        title: "Documents",
        text: "Keep the handbook and training guides somewhere staff can actually find them.",
      },
      {
        icon: KeyRound,
        title: "Team access",
        text: "Send someone an invite code. You decide if they're an admin, manager or regular staff.",
      },
    ],
  },
];

export const botFeatures = [
  {
    icon: BadgeCheck,
    title: "Verification",
    text: "Members link their Roblox account once. Your group ranks turn into Discord roles and nicknames, and /update keeps them current after a promotion.",
  },
  {
    icon: Lock,
    title: "Alt locks (Pro)",
    text: "Stop throwaway accounts at the door. Set a minimum Discord and Roblox account age, require verification, then kick or hold anyone who doesn't pass.",
  },
  {
    icon: Gavel,
    title: "Moderation",
    text: "Warn, time out, kick and ban from Discord or the dashboard. Every action gets a case number, so you can pull up someone's history in seconds.",
  },
  {
    icon: CalendarDays,
    title: "Sessions & leave",
    text: "Sessions you plan on the dashboard get posted with a role ping, and staff can request leave with /loa without leaving Discord.",
  },
  {
    icon: KeyRound,
    title: "Command rules",
    text: "Decide who can use each command, by Roblox rank or Discord role, and log every use to a channel and your dashboard.",
  },
  {
    icon: TrendingUp,
    title: "Pro and Ultra extras",
    text: "Pro adds session reminders, team insights, /quota team, /profile, /inactive and /leaderboard. Ultra adds /recap, your own custom commands and a weekly quota report.",
  },
];

/** Top of a marketing sub-page. */
export function PageIntro({
  eyebrow,
  title,
  text,
  children,
}: {
  eyebrow: string;
  title: ReactNode;
  text: string;
  children?: ReactNode;
}) {
  return (
    <section className="page-intro">
      <span className="eyebrow intro-1">{eyebrow}</span>
      <h1 className="hero-title">
        {typeof title === "string" ? <WordRise text={title} /> : title}
      </h1>
      <p className="hero-sub intro-2">{text}</p>
      {children && <div className="hero-actions intro-3">{children}</div>}
    </section>
  );
}

export function FeaturesSection() {
  return (
    <section id="features" className="section">
      <div className="section-head section-head-left reveal">
        <span className="eyebrow">Features</span>
        <h2>What you get</h2>
        <p>The stuff most groups end up juggling across five different bots and a spreadsheet.</p>
      </div>
      <div className="feature-groups">
        {featureGroups.map((g) => (
          <div key={g.title} className="feature-group reveal">
            <h3 className="feature-group-title">{g.title}</h3>
            <div className="feature-list">
              {g.items.map((f) => (
                <div key={f.title} className="feature">
                  <f.icon size={20} strokeWidth={1.75} />
                  <div>
                    <h4>{f.title}</h4>
                    <p>{f.text}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function BotSection() {
  return (
    <section id="bot" className="section bot-section">
      <div className="bot-grid">
        <div className="bot-copy reveal">
          <span className="eyebrow">The bot</span>
          <h2>One bot for your whole server</h2>
          <p>
            Verification, alt protection, moderation and session posts, all tied to your Mantra
            workspace. Fewer bots to set up, and everything your staff do ends up in one log.
          </p>
          <ul className="command-list">
            {[
              ["/verify", "Link your Roblox account"],
              ["/update", "Refresh your roles and nickname"],
              ["/verifychannel", "Post a verify panel with buttons"],
              ["/warn", "Give someone a warning"],
              ["/ban", "Ban someone and log the case"],
              ["/history", "See everything on someone's record"],
              ["/loa", "Ask for time off"],
              ["/leaderboard", "This week's most active staff (Pro)"],
            ].map(([c, d]) => (
              <li key={c}>
                <code>{c}</code>
                <span>{d}</span>
              </li>
            ))}
          </ul>
          <Link to="/auth" className="btn btn-light">
            Add the bot <ArrowRight size={15} />
          </Link>
        </div>
        <div className="bot-explain reveal">
          {botFeatures.map((f) => (
            <div key={f.title}>
              <f.icon size={20} strokeWidth={1.75} />
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function HowSection() {
  return (
    <section id="how" className="section">
      <div className="section-head reveal">
        <span className="eyebrow">Setup</span>
        <h2>Takes about five minutes</h2>
      </div>
      <ol className="steps">
        {(
          [
            {
              icon: LogIn,
              title: "Sign in",
              text: "Use your Roblox or Discord account. No new password.",
              to: "/auth",
              cta: "Log in",
            },
            {
              icon: RobloxIcon,
              title: "Link your group",
              text: "Paste in your group ID and we load your ranks.",
              to: "/dashboard",
              cta: "Open dashboard",
            },
            {
              icon: DiscordIcon,
              title: "Add the bot",
              text: "Invite the bot, then run /setup with the code from your dashboard.",
              to: "/help",
              hash: "bot",
              cta: "Bot setup guide",
            },
          ] as {
            icon: ComponentType<{ size?: number }>;
            title: string;
            text: string;
            to: "/auth" | "/dashboard" | "/help";
            hash?: string;
            cta: string;
          }[]
        ).map((s, i) => (
          <li key={s.title} className="step reveal">
            <span className="step-num">{i + 1}</span>
            <span className="step-icon">
              <s.icon size={20} />
            </span>
            <h3>{s.title}</h3>
            <p>{s.text}</p>
            <Link to={s.to} {...(s.hash ? { hash: s.hash } : {})} className="step-link">
              {s.cta} <ArrowRight size={14} />
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Site settings (maintenance, switches). Plans and prices come from usePlanList. */
export function useSiteConfig() {
  const load = useServerFn(getSiteConfig);
  return useQuery({ queryKey: ["site-config"], queryFn: () => load(), staleTime: 30000 });
}

/** Every plan from the admin portal, cheapest first. */
export function usePlanList() {
  const load = useServerFn(getPlanLimits);
  return useQuery({ queryKey: ["plan-limits"], queryFn: () => load(), staleTime: 30000 });
}

const count = (n: number) => n.toLocaleString();

/** What a plan includes, written from its limits so the admin portal is the only source. */
export function planBullets(p: PlanLimits, prev: PlanLimits | null): string[] {
  const out: string[] = [];
  if (prev) out.push(`Everything in ${planLabel(prev)}`);
  out.push(
    p.max_workspaces === null
      ? "Unlimited workspaces"
      : `Up to ${count(p.max_workspaces)} workspace${p.max_workspaces === 1 ? "" : "s"}`,
  );
  out.push(
    p.max_members === null
      ? "Unlimited people in each workspace"
      : `Up to ${count(p.max_members)} people in each workspace`,
  );
  if (!prev) {
    out.push(
      "Sessions with co-host and helper slots",
      "Leave, staff records and announcements",
      "Activity tracking and a points quota",
      "Verification, rank roles and moderation",
      "Command rules and a command log",
    );
  }
  for (const f of PLAN_FEATURES) {
    if (p[f.key] && !(prev && prev[f.key])) {
      out.push(
        f.key === "custom_commands" && p.max_custom_commands
          ? `Up to ${p.max_custom_commands} custom commands`
          : f.label,
      );
    }
  }
  if (p.base_tier !== prev?.base_tier) out.push(...TIER_EXTRAS[p.base_tier].map((x) => x.label));
  out.push(`${count(p.api_requests_per_day)} API requests a day`);
  return [...out, ...p.highlights];
}

export function PricingSection({ head = true }: { head?: boolean }) {
  const q = usePlanList();
  const plans = (q.data ?? []).filter((p) => p.is_public);
  const featured = plans.find((p) => p.base_tier === "pro")?.plan;
  return (
    <section id="pricing" className="section">
      {head && (
        <div className="section-head reveal">
          <span className="eyebrow">Pricing</span>
          <h2>Start free, upgrade when your team grows</h2>
          <p>
            Free covers most groups. Pick a paid plan for a bigger team, or ask for a custom plan if
            none of these fit.
          </p>
        </div>
      )}
      <div className={`pricing pricing-${Math.min(plans.length + 1, 4)}`}>
        {plans.map((p, i) => {
          const paid = p.base_tier !== "free";
          const numeric = /^\$?\d/.test(p.price ?? "");
          return (
            <article
              key={p.plan}
              className={`price-card reveal ${p.plan === featured ? "price-featured" : ""}`}
            >
              {p.plan === featured && <span className="price-badge">Most popular</span>}
              <h3>{planLabel(p)}</h3>
              <div className="price">
                <strong>{p.price ?? "Ask us"}</strong>
                {paid && numeric && <span className="price-per">/ month</span>}
              </div>
              {paid && p.robux_price && (
                <span className="price-robux">or {count(p.robux_price)} Robux on Roblox</span>
              )}
              <p>{p.tagline ?? ""}</p>
              <ul>
                {planBullets(p, i > 0 ? (plans[i - 1] ?? null) : null).map((f) => (
                  <li key={f}>
                    <Check size={15} /> {f}
                  </li>
                ))}
              </ul>
              {paid && p.robux_price && p.robux_link && (
                <a
                  href={p.robux_link}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-outline btn-block"
                >
                  Pay with Robux
                </a>
              )}
              {paid ? (
                // Opens the pricing page's "Ask about" form, which needs no account.
                <button
                  type="button"
                  className="btn btn-outline btn-block"
                  onClick={() =>
                    window.dispatchEvent(
                      new CustomEvent("mantra:plan-inquiry", { detail: { plan: p.base_tier } }),
                    )
                  }
                >
                  Ask about {planLabel(p)}
                </button>
              ) : (
                <Link to="/auth" className="btn btn-light btn-block">
                  Start for free
                </Link>
              )}
            </article>
          );
        })}
        {plans.length > 0 && (
          <article className="price-card price-custom reveal">
            <h3>Custom</h3>
            <div className="price">
              <strong>Your call</strong>
            </div>
            <p>Need more room, a mix of features, or something built just for your group?</p>
            <ul>
              <li>
                <Check size={15} /> Pick your own limits
              </li>
              <li>
                <Check size={15} /> Mix any Pro and Ultra features
              </li>
              <li>
                <Check size={15} /> Custom bot and website work
              </li>
              <li>
                <Check size={15} /> One price for several groups
              </li>
            </ul>
            <Link to="/support" search={{ topic: "billing" }} className="btn btn-outline btn-block">
              Build a custom plan
            </Link>
          </article>
        )}
      </div>
      <p className="pricing-note reveal">
        Prices are per workspace owner, billed monthly. Paid plans are set up by the Mantra team:
        open a ticket and we'll switch you over.
        {plans.some((p) => p.robux_price) &&
          " Paid with Robux? Put your Roblox username in the ticket."}
      </p>
    </section>
  );
}

export function FaqSection() {
  return (
    <section id="faq" className="section faq-section">
      <div className="section-head reveal">
        <span className="eyebrow">FAQ</span>
        <h2>Questions</h2>
      </div>
      <div className="faq reveal">
        {[
          [
            "Who can use Mantra?",
            "Any group. We built it with cafés and hotels in mind but it works fine for airlines, roleplay groups or anything else with a staff team.",
          ],
          [
            "How does activity tracking work?",
            "You drop a script into ServerScriptService and paste in your game key. When a staff member leaves the game, it sends us how long they were on.",
          ],
          [
            "Do you see my password?",
            "No. You log in on Roblox's and Discord's own pages and they just tell us who you are. Every account uses both, so each one belongs to a real person.",
          ],
          [
            "Do I still need other bots?",
            "For most groups, no. Mantra covers verification, rank roles, alt protection and moderation. If you like another bot for something, it's fine to keep it.",
          ],
          [
            "I run more than one group. Is that ok?",
            "Yep, make a workspace for each one and switch between them from the menu.",
          ],
        ].map(([q, a]) => (
          <details key={q}>
            <summary>
              {q}
              <span className="faq-plus" />
            </summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function CtaSection() {
  return (
    <section className="cta reveal">
      <MantraMark size={56} />
      <h2>Give it a go</h2>
      <p>Free to start. Upgrade when your team grows.</p>
      <div className="hero-actions">
        <Link to="/auth" className="btn btn-light btn-lg">
          Sign Up <ArrowRight size={16} />
        </Link>
        <Link to="/features" className="btn btn-ghost btn-lg">
          See features
        </Link>
      </div>
    </section>
  );
}
