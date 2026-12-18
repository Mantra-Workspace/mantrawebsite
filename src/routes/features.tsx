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
import { useReveal } from "@/components/mantra/ui";
import { socialMeta } from "@/lib/seo";

export const Route = createFileRoute("/features")({
  head: () => ({
    meta: [
      { title: "Features · Mantra" },
      {
        name: "description",
        content:
          "Sessions, promotions, leave, activity points, rank roles, verification and moderation for Roblox groups.",
      },
      ...socialMeta("Features · Mantra", "Sessions, promotions, leave, activity points, rank roles, verification and moderation for Roblox groups."),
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
      <FeaturesSection />
      <BotSection />
      <HowSection />
      <CtaSection />
      <SiteFooter />
    </div>
  );
}
