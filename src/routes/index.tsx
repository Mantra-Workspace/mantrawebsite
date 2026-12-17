import { createFileRoute, Link } from "@tanstack/react-router";
import type { ComponentType } from "react";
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
import { SiteFooter, SiteNav } from "@/components/mantra/site-chrome";
import { FlowAnimation } from "@/components/mantra/flow";
import { DiscordIcon, MantraMark, RobloxIcon } from "@/components/mantra/brand";
import { useReveal } from "@/components/mantra/ui";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Mantra" },
      {
        name: "description",
        content:
          "Staff management for Roblox groups. Sessions, promotions, activity and quota, plus a Discord bot for verification and roles.",
      },
      { property: "og:title", content: "Mantra" },
      {
        property: "og:description",
        content: "Staff management for Roblox groups.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

const useCases = [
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

const featureGroups = [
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
        text: "Pick how many hours a week staff should do. Anyone under it shows up in amber.",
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

const botFeatures = [
  {
    icon: BadgeCheck,
    title: "Verification",
    text: "Members link their Roblox account once. Your group ranks turn into Discord roles and nicknames, and /update keeps them current after a promotion.",
  },
  {
    icon: Lock,
    title: "Alt locks",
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
];

const plans = [
  {
    name: "Free",
    price: "$0",
    text: "Everything you need to run a group.",
    featured: false,
    features: [
      "Up to 5 workspaces",
      "5 people per workspace",
      "Sessions, promotions, leave and announcements",
      "Activity and quota",
      "Verification, role binds, alt lock and moderation",
      "500 API requests a day",
    ],
  },
  {
    name: "Pro",
    price: "Ask us",
    text: "For established groups with a bigger team.",
    featured: true,
    features: [
      "Up to 15 workspaces",
      "20 people per workspace",
      "Your own invite codes",
      "Auto flag for scams and mass bans",
      "Live documents that update themselves",
      "Run Mantra as your own bot",
      "5,000 API requests a day",
    ],
  },
  {
    name: "Ultra",
    price: "Ask us",
    text: "For the biggest communities on Roblox.",
    featured: false,
    features: [
      "Unlimited workspaces",
      "Unlimited people",
      "Everything in Pro",
      "Request custom website and bot features",
      "Full API, including cases and announcements",
      "50,000 API requests a day",
    ],
  },
];

function Landing() {
  const ref = useReveal<HTMLDivElement>();
  return (
    <div className="site" ref={ref}>
      <SiteNav />

      <section className="hero">
        <div className="hero-inner">
          <h1 className="hero-title intro-1">
            Run your Roblox group
            <br />
            <span className="hero-title-muted">without the spreadsheets.</span>
          </h1>
          <p className="hero-sub intro-2">
            Mantra links with your Roblox group and Discord server so you don't have to track
            sessions, promotions and activity of staff in a Google Sheet.
          </p>
          <div className="hero-actions intro-3">
            <Link to="/auth" className="btn btn-light btn-lg">
              Get started <ArrowRight size={16} />
            </Link>
            <a href="#how" className="btn btn-outline btn-lg">
              How it works
            </a>
          </div>
          <div className="hero-flow intro-4">
            <FlowAnimation />
          </div>
        </div>
      </section>

      <section className="marquee-section" aria-label="Works for any kind of group">
        <p className="marquee-label">Built for every kind of Roblox group</p>
        <div className="marquee">
          <div className="marquee-track">
            {[...useCases, ...useCases].map((u, i) => (
              <span key={i} className="marquee-item">
                {u}
              </span>
            ))}
          </div>
        </div>
      </section>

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
                ["/warn", "Give someone a warning"],
                ["/ban", "Ban someone and log the case"],
                ["/history", "See everything on someone's record"],
                ["/loa", "Ask for time off"],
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

      <section id="pricing" className="section">
        <div className="section-head reveal">
          <span className="eyebrow">Pricing</span>
          <h2>Start free, grow when you need to</h2>
          <p>
            Free covers most groups. Pro and Ultra add room for bigger teams and the extras below.
          </p>
        </div>
        <div className="pricing">
          {plans.map((p) => (
            <article
              key={p.name}
              className={`price-card reveal ${p.featured ? "price-featured" : ""}`}
            >
              {p.featured && <span className="price-badge">Most groups pick this</span>}
              <h3>{p.name}</h3>
              <div className="price">
                <strong className={p.price === "$0" ? "" : "price-soon"}>{p.price}</strong>
              </div>
              <p>{p.text}</p>
              <ul>
                {p.features.map((f) => (
                  <li key={f}>
                    <Check size={15} /> {f}
                  </li>
                ))}
              </ul>
              {p.name === "Free" ? (
                <Link to="/auth" className="btn btn-light btn-block">
                  Get started
                </Link>
              ) : (
                <Link to="/support" className="btn btn-outline btn-block">
                  Ask about {p.name}
                </Link>
              )}
            </article>
          ))}
        </div>
      </section>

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
              "No. You log in on Roblox's or Discord's own page and they just tell us who you are.",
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

      <section className="cta reveal">
        <MantraMark size={56} />
        <h2>Give it a go</h2>
        <p>It's free while we're in beta.</p>
        <div className="hero-actions">
          <Link to="/auth" className="btn btn-light btn-lg">
            Get started <ArrowRight size={16} />
          </Link>
          <Link to="/help" className="btn btn-ghost btn-lg">
            Docs
          </Link>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
