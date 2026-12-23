import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, ArrowUpRight, LayoutGrid, Tag, UsersRound } from "lucide-react";
import { SiteFooter, SiteNav } from "@/components/mantra/site-chrome";
import { FlowAnimation } from "@/components/mantra/flow";
import { CtaSection, useCases, usePlanList } from "@/components/mantra/marketing";
import { HomeReviews } from "@/components/mantra/reviews";
import { useReveal } from "@/components/mantra/ui";
import { canonicalLink, SITE_URL, socialMeta } from "@/lib/seo";

export const Route = createFileRoute("/")({
  head: () => ({
    links: [canonicalLink("/")],
    // Structured data: lets Google show Mantra as a named app with its price.
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "SoftwareApplication",
          name: "Mantra",
          url: SITE_URL,
          applicationCategory: "BusinessApplication",
          operatingSystem: "Web",
          description:
            "Staff management for Roblox groups. Sessions, promotions, activity and quota, plus a Discord bot for verification and roles.",
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        }),
      },
    ],
    meta: [
      { title: "Mantra Home" },
      {
        name: "description",
        content:
          "Staff management for Roblox groups. Sessions, promotions, activity and quota, plus a Discord bot for verification and roles.",
      },
      ...socialMeta(
        "Mantra Home, Discord and Roblox, in one workspace",
        "Staff management for Roblox groups. Sessions, promotions, activity and quota, plus a Discord bot for verification and roles.",
        "/",
      ),
    ],
  }),
  component: Landing,
});

function Landing() {
  const ref = useReveal<HTMLDivElement>();
  const plans = usePlanList().data ?? [];
  const price = (tier: string, fallback: string) =>
    plans.find((p) => p.plan === tier)?.price ?? fallback;
  const tiles = [
    {
      to: "/features" as const,
      icon: LayoutGrid,
      title: "Everything your staff team needs",
      text: "Sessions, promotions, leave, activity points, rank roles and a bot that ties it to Discord.",
      cta: "See features",
    },
    {
      to: "/mantra" as const,
      icon: UsersRound,
      title: "Made by three Roblox groups",
      text: "byDeer, Milo and Freshway built the tool they wanted for their own staff. Meet the team.",
      cta: "About Mantra",
    },
    {
      to: "/pricing" as const,
      icon: Tag,
      title: "Free to start",
      text: `Most groups never pay. Pro is ${price("pro", "$4.99")} and Ultra is ${price("ultra", "$8.99")} a month when you need more room, or ask for a custom plan.`,
      cta: "See pricing",
    },
  ];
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
              Sign Up <ArrowRight size={16} />
            </Link>
            <Link to="/features" className="btn btn-outline btn-lg">
              See features
            </Link>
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

      <section className="section">
        <div className="home-tiles">
          {tiles.map((t) => (
            <Link key={t.to} to={t.to} className="home-tile reveal">
              <span className="home-tile-icon">
                <t.icon size={18} />
              </span>
              <h3>{t.title}</h3>
              <p>{t.text}</p>
              <span className="home-tile-link">
                {t.cta} <ArrowUpRight size={14} />
              </span>
            </Link>
          ))}
        </div>
      </section>

      <HomeReviews />

      <CtaSection />
      <SiteFooter />
    </div>
  );
}
