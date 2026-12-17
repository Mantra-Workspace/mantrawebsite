import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, ArrowUpRight, Crown } from "lucide-react";
import { SiteFooter, SiteNav } from "@/components/mantra/site-chrome";
import { FlowAnimation } from "@/components/mantra/flow";
import { CompanyCables } from "@/components/mantra/cables";
import { CtaSection, PageIntro, useSiteConfig } from "@/components/mantra/marketing";
import { RobloxIcon, DiscordIcon } from "@/components/mantra/brand";
import { useReveal } from "@/components/mantra/ui";
import { listTeam, type TeamMember } from "@/lib/mantra/platform.functions";

export const Route = createFileRoute("/mantra")({
  head: () => ({
    meta: [
      { title: "About · Mantra" },
      {
        name: "description",
        content: "Mantra is made by byDeer, Milo and Freshway. Meet the team behind it.",
      },
    ],
  }),
  component: MantraPage,
});

function MantraPage() {
  const ref = useReveal<HTMLDivElement>();
  const load = useServerFn(listTeam);
  const team = useQuery({ queryKey: ["site-team"], queryFn: () => load(), staleTime: 60000 });
  const official = useSiteConfig().data?.official ?? null;
  const people = team.data ?? [];
  const founders = people.filter((p) => p.is_founder);
  const rest = people.filter((p) => !p.is_founder);

  return (
    <div className="site" ref={ref}>
      <SiteNav />
      <PageIntro
        eyebrow="Mantra"
        title="Three groups, one tool"
        text="byDeer, Milo and Freshway were each running staff teams on spreadsheets and five different bots. So we put what we'd learned into one place, and called it Mantra."
      />

      <section className="section mantra-merge">
        <div className="hero-flow">
          <FlowAnimation />
        </div>
      </section>

      <section className="section">
        <div className="section-head section-head-left reveal">
          <span className="eyebrow">Where it comes from</span>
          <h2>Everything runs through one workspace</h2>
          <p>
            Each founding group brought the part they knew best. It all meets in Mantra, and from
            there it reaches your staff, your Discord server and your Roblox group.
          </p>
        </div>
        <div className="reveal">
          <CompanyCables />
        </div>
      </section>

      {official && (
        <section className="section">
          <div className="official-card reveal">
            {official.roblox_group_icon ? (
              <img src={official.roblox_group_icon} alt="" className="official-icon" />
            ) : (
              <span className="official-icon" />
            )}
            <div className="list-grow">
              <span className="eyebrow">The Mantra community</span>
              <h3>{official.name}</h3>
              <p>
                {official.roblox_group_name && (
                  <span className="official-tag">
                    <RobloxIcon size={13} /> {official.roblox_group_name}
                  </span>
                )}
                {official.discord_guild_name && (
                  <span className="official-tag">
                    <DiscordIcon size={13} /> {official.discord_guild_name}
                  </span>
                )}
              </p>
            </div>
            <Link to="/support" className="btn btn-outline">
              Get in touch <ArrowUpRight size={14} />
            </Link>
          </div>
        </section>
      )}

      <section className="section" id="team">
        <div className="section-head reveal">
          <span className="eyebrow">The team</span>
          <h2>Meet the team behind Mantra</h2>
          <p>The people who build Mantra, look after the site and answer your tickets.</p>
        </div>
        {team.isPending ? (
          <div className="team-grid">
            {[0, 1, 2].map((i) => (
              <div key={i} className="team-card team-skeleton" />
            ))}
          </div>
        ) : people.length ? (
          <>
            {founders.length > 0 && <TeamGrid people={founders} />}
            {rest.length > 0 && <TeamGrid people={rest} />}
          </>
        ) : (
          <p className="muted center">The team page is being set up.</p>
        )}
      </section>

      <CtaSection />
      <SiteFooter />
    </div>
  );
}

function TeamGrid({ people }: { people: TeamMember[] }) {
  return (
    <div className="team-grid">
      {people.map((p, i) => (
        <article key={p.id} className="team-card reveal" style={{ animationDelay: `${i * 60}ms` }}>
          <div className="team-photo">
            {p.avatar_url ? (
              <img src={p.avatar_url} alt="" loading="lazy" />
            ) : (
              <span>{p.name.slice(0, 1)}</span>
            )}
          </div>
          <h3>
            {p.name}
            {p.is_founder && (
              <span className="team-founder" title="Founder">
                <Crown size={12} /> Founder
              </span>
            )}
          </h3>
          <span className="team-role">{p.role}</span>
          {p.bio && <p>{p.bio}</p>}
          {p.link && (
            <a href={p.link} target="_blank" rel="noreferrer noopener" className="team-link">
              Profile <ArrowRight size={13} />
            </a>
          )}
        </article>
      ))}
    </div>
  );
}
