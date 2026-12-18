import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect } from "react";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { SiteNav } from "@/components/mantra/site-chrome";
import { Spinner } from "@/components/mantra/ui";
import { listMyModCases } from "@/lib/mantra/modbot.functions";

// Mantra Moderation lives in the site Moderation portal (/admin). The bot's Discord
// buttons point here; this sends the case to My actions when it's yours, otherwise to
// the Review queue.

export const Route = createFileRoute("/mod-cases")({
  head: () => ({
    meta: [{ title: "Moderation portal | Mantra" }, { name: "robots", content: "noindex" }],
  }),
  validateSearch: (s: Record<string, unknown>): { case?: string } =>
    typeof s["case"] === "string" ? { case: s["case"] } : {},
  component: Forward,
});

function Forward() {
  const { user, ready } = useMantraAuth();
  const navigate = useNavigate();
  const focus = Route.useSearch().case;
  const load = useServerFn(listMyModCases);
  const mine = useQuery({ queryKey: ["my-mod-cases"], queryFn: () => load(), enabled: !!user });
  useEffect(() => {
    if (ready && !user) {
      void navigate({
        to: "/auth",
        search: { next: `/mod-cases${focus ? `?case=${focus}` : ""}` },
      });
      return;
    }
    if (!mine.data && !mine.error) return;
    const own = !!focus && !!mine.data?.cases.some((c) => c.id === focus);
    void navigate({
      to: "/admin",
      search: {
        tab: own || !focus ? "modactions" : "modreview",
        ...(focus ? { case: focus } : {}),
      },
      replace: true,
    });
  }, [ready, user, mine.data, mine.error, focus, navigate]);
  return (
    <div className="site">
      <SiteNav />
      <main className="dash-main">
        <Spinner label="Opening the moderation portal" />
      </main>
    </div>
  );
}
