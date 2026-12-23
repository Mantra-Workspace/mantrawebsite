import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { InterviewSteps } from "@/components/mantra/interview-steps";
import { SiteNav } from "@/components/mantra/site-chrome";

export const Route = createFileRoute("/interview")({
  head: () => ({ meta: [{ title: "Mantra Training" }, { name: "robots", content: "noindex" }] }),
  component: InterviewPage,
});

/** Where someone new on the Mantra team does their training. */
function InterviewPage() {
  const { user, ready } = useMantraAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (ready && !user) navigate({ to: "/auth", search: { next: "/interview" } });
  }, [ready, user, navigate]);
  return (
    <div className="site">
      <SiteNav />
      <main className="dash-main iv-page">{user && <InterviewSteps />}</main>
    </div>
  );
}
