import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { SiteFooter, SiteNav } from "@/components/mantra/site-chrome";
import {
  BotSection,
  CtaSection,
  FeaturesSection,
  HowSection,
  PageIntro,
} from "@/components/mantra/marketing";
import { AccessPanel, AppealPanel, DiscordPanel, Split } from "@/components/mantra/showcase";
import { useReveal } from "@/components/mantra/ui";
import { canonicalLink, socialMeta } from "@/lib/seo";

export const Route = createFileRoute("/features")({
  head: () => ({
    links: [canonicalLink("/features")],
    meta: [
      { title: "Mantra Features" },
      {
        name: "description",
        content:
          "Sessions, promotions, leave, activity points, rank roles, verification and moderation for Roblox groups.",
      },
      ...socialMeta(
        "Mantra Features",
        "Sessions, promotions, leave, activity points, rank roles, verification and moderation for Roblox groups.",
        "/features",
      ),
    ],
  }),
  component: FeaturesPage,
});

function FeaturesPage() {
  const ref = useReveal<HTMLDivElement>();
  return (
    <div className="site" ref={ref}>
      <SiteNav />
      <PageIntro
        eyebrow="Features"
        title="Everything in one place"
        text="The website runs your staff team. The bot ties it to your Discord server. Both read from the same workspace, so nothing gets out of sync."
      >
        <Link to="/auth" className="btn btn-light btn-lg">
          Sign Up <ArrowRight size={16} />
        </Link>
        <Link to="/pricing" className="btn btn-outline btn-lg">
          Pricing
        </Link>
      </PageIntro>
      <Split
        title="Plan the week in one place"
        text="Put trainings, shifts and interviews on the calendar. Staff take their own slots, and the bot posts it in Discord."
      >
        <DiscordPanel />
      </Split>
      <Split
        flip
        title="One link for all your staff"
        text="Share it once. Mantra checks each person's Roblox rank and gives them the access you picked."
        points={["Change a rank's access any time", "Set the lowest rank that can join"]}
      >
        <AccessPanel />
      </Split>
      <Split
        title="The full story behind an appeal"
        text="The punishment, the evidence and what the player says are on one page, so the decision takes a minute."
      >
        <AppealPanel />
      </Split>
      <FeaturesSection />
      <BotSection />
      <HowSection />
      <CtaSection />
      <SiteFooter />
    </div>
  );
}
