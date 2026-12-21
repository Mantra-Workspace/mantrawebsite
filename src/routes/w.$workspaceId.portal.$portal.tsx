import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { portalsFor, PORTALS, type PortalId } from "@/components/mantra/portals";
import { GlassButton } from "@/components/liquid-glass";
import { useWorkspace } from "@/lib/mantra/hooks";

// Opening a portal goes straight to its first page: no landing page, no extra click.
// Only a portal that is locked or doesn't exist shows anything here.

export const Route = createFileRoute("/w/$workspaceId/portal/$portal")({
  head: () => ({ meta: [{ title: "Mantra Portal" }, { name: "robots", content: "noindex" }] }),
  component: PortalHome,
});

function PortalHome() {
  const { workspaceId, portal } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  if (!ws) return null;
  const mine = portalsFor(ws.my_perms).find((p) => p.id === (portal as PortalId));
  const first = mine?.pages[0];
  if (first) {
    return (
      <Navigate
        replace
        to={`/w/$workspaceId/${first.to}` as "/w/$workspaceId"}
        params={{ workspaceId }}
        {...(first.search ? { search: first.search as never } : {})}
      />
    );
  }
  const known = PORTALS.find((p) => p.id === portal);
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
        <GlassButton asChild material="tinted" className="btn btn-light btn-sm"><Link to="/w/$workspaceId" params={{ workspaceId }} className="btn btn-light btn-sm">
          Back to the overview
        </Link></GlassButton>
      </div>
    </div>
  );
}
