import type { ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMantraAuth } from "./auth-context";
import { MantraMark } from "./brand";
import { getMaintenanceAccess, getSiteConfig } from "@/lib/mantra/platform.functions";
import { GlassButton } from "@/components/liquid-glass";

/** Pages that stay open during maintenance, so admins can sign in and turn it off. */
const OPEN = ["/auth", "/admin", "/privacy", "/terms"];

/**
 * Maintenance mode (admin portal → Site controls). Everyone except site admins sees a
 * maintenance screen. Sign-in, the portal and the legal pages stay reachable.
 */
export function MaintenanceGate({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { user, ready } = useMantraAuth();
  const loadCfg = useServerFn(getSiteConfig);
  const loadAccess = useServerFn(getMaintenanceAccess);
  const cfg = useQuery({ queryKey: ["site-config"], queryFn: () => loadCfg(), staleTime: 60000 });
  const on = !!cfg.data?.maintenance_mode;
  const access = useQuery({
    queryKey: ["maintenance-access", user?.id],
    queryFn: () => loadAccess(),
    enabled: on && !!user,
    staleTime: 60000,
  });
  const open = OPEN.some((p) => path === p || path.startsWith(`${p}/`));
  if (!on || open || access.data?.bypass) return <>{children}</>;
  if (user && (access.isPending || !ready)) return null;

  return (
    <main className="maintenance">
      <div className="maintenance-card">
        <MantraMark size={52} />
        <h1>We'll be right back</h1>
        <p>{cfg.data?.maintenance_message}</p>
        <div className="hero-actions">
          <GlassButton asChild material="clear" className="btn btn-outline"><Link to="/support" className="btn btn-outline">
            Support
          </Link></GlassButton>
          {!user && (
            <GlassButton asChild material="clear" className="btn btn-ghost"><Link to="/auth" className="btn btn-ghost">
              Team sign in
            </Link></GlassButton>
          )}
        </div>
      </div>
    </main>
  );
}
