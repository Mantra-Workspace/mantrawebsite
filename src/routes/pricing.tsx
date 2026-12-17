import { createFileRoute } from "@tanstack/react-router";
import { SiteFooter, SiteNav } from "@/components/mantra/site-chrome";
import { CtaSection, FaqSection, PageIntro, PricingSection } from "@/components/mantra/marketing";
import { useReveal } from "@/components/mantra/ui";

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: "Pricing · Mantra" },
      {
        name: "description",
        content: "Mantra is free to start. Pro and Ultra add room for bigger teams.",
      },
    ],
  }),
  component: PricingPage,
});

function PricingPage() {
  const ref = useReveal<HTMLDivElement>();
  return (
    <div className="site" ref={ref}>
      <SiteNav />
      <PageIntro
        eyebrow="Pricing"
        title="Start free, grow when you need to"
        text="Every plan gets the whole staff toolkit and the bot. Pro and Ultra add room for bigger teams and a few extras. Paid plans open soon."
      />
      <PricingSection head={false} />
      <FaqSection />
      <CtaSection />
      <SiteFooter />
    </div>
  );
}
