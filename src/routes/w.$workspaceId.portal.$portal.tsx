import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Lock } from "lucide-react";
import { PageHeader } from "@/components/mantra/ui";
import { portalsFor, PORTALS, type PortalId } from "@/components/mantra/portals";
import { moderationSummary } from "@/lib/mantra/moderation.functions";
import { useWorkspace } from "@/lib/mantra/hooks";

// A portal's front page: what the portal is for, and every page inside it explained.

export const Route = createFileRoute("/w/$workspaceId/portal/$portal")({
  head: () => ({ meta: [{ title: "Portal | Mantra" }, { name: "robots", content: "noindex" }] }),
  component: PortalHome,
});

function PortalHome() {
  const { workspaceId, portal } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const loadSummary = useServerFn(moderationSummary);
  const summary = useQuery({
    queryKey: ["mod-summary", workspaceId],
    queryFn: () => loadSummary({ data: { id: workspaceId } }),
    enabled: !!ws,
  });
  if (!ws) return null;
  const mine = portalsFor(ws.my_perms).find((p) => p.id === (portal as PortalId));
  const known = PORTALS.find((p) => p.id === portal);
  if (!mine) {
    return (
      <div className="page">
        <div className="empty">
          <Lock size={22} />
          <h3>{known ? `${known.label} isn't open to your rank` : "That portal doesn't exist"}</h3>
          <p>
            {known
              ? "Ask an admin if you need it. They can change what your rank can do in Roles & access."
              : "Pick a portal from the menu."}
          </p>
          <Link to="/w/$workspaceId" params={{ workspaceId }} className="btn btn-light btn-sm">
            Back to the overview
          </Link>
        </div>
      </div>
    );
  }
  const Icon = mine.icon;
  return (
    <div className="page">
      <PageHeader eyebrow={ws.name} title={mine.label} text={mine.text} />
      <div className="portal-pages">
        {mine.pages.map((pg) => {
          const n = pg.badge ? (summary.data?.[pg.badge] ?? 0) : 0;
          return (
            <Link
              key={`${pg.to}${pg.search?.["tab"] ?? ""}`}
              to={`/w/$workspaceId/${pg.to}` as "/w/$workspaceId"}
              params={{ workspaceId }}
              {...(pg.search ? { search: pg.search as never } : {})}
              className="portal-page"
            >
              <span className="portal-page-icon">
                <pg.icon size={19} />
              </span>
              <span className="list-grow">
                <strong>
                  {pg.label}
                  {n > 0 && <span className="side-badge">{n}</span>}
                </strong>
                <small>{pg.about}</small>
              </span>
              <ArrowRight size={16} className="portal-page-go" />
            </Link>
          );
        })}
      </div>
      <p className="field-hint portal-foot">
        <Icon size={13} /> You see the pages your rank can use. Switch portals from the top of the
        menu.
      </p>
    </div>
  );
}
