import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { AgreementPage } from "@/components/mantra/agreements";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { SiteNav } from "@/components/mantra/site-chrome";

export const Route = createFileRoute("/agreement")({
  head: () => ({
    meta: [{ title: "Mantra Team Agreement" }, { name: "robots", content: "noindex" }],
  }),
  component: Agreement,
});

/** Where people on the Mantra team sign their agreement, and find their copy. */
function Agreement() {
  const { user, ready } = useMantraAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (ready && !user) navigate({ to: "/auth", search: { next: "/agreement" } });
  }, [ready, user, navigate]);
  return (
    <div className="site">
      <SiteNav />
      <main className="dash-main iv-page">{user && <AgreementPage />}</main>
    </div>
  );
}
