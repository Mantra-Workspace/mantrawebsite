import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { SiteFooter, SiteNav } from "@/components/mantra/site-chrome";
import { FlowAnimation } from "@/components/mantra/flow";
import { CtaSection, useCases } from "@/components/mantra/marketing";
import {
  Answers,
  Glow,
  QuotaPanel,
  RanksPanel,
  ReviewPanel,
  SessionsWindow,
  Split,
} from "@/components/mantra/showcase";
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
  return (
    <div className="site" ref={ref}>
      <SiteNav />

      <section className="hero">
        <Glow />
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
        <div className="sc-hero-window">
          <SessionsWindow />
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

      <Answers />

      <Split
        title="Every ban gets a second look"
        text="Punishments from your game land in a review queue with the evidence. A manager keeps them or undoes them. Go on, try one."
        points={[
          "Declining undoes it in the game",
          "Players can appeal on the website",
          "The log keeps who decided what",
        ]}
      >
        <ReviewPanel />
      </Split>

      <section className="section sc-pair">
        <div className="reveal">
          <h2>Quotas count themselves</h2>
          <p>Time in game and Discord messages turn into points. You set the weekly goal.</p>
          <QuotaPanel />
        </div>
        <div className="reveal">
          <h2>Ranks stay in sync</h2>
          <p>Rank someone in your Roblox group and their access and Discord roles follow.</p>
          <RanksPanel />
        </div>
      </section>

      <p className="sc-line reveal">
        byDeer, Milo and Freshway built Mantra for their own staff first.{" "}
        <Link to="/mantra">Meet the team</Link>
      </p>

      <CtaSection />
      <SiteFooter />
    </div>
  );
}
