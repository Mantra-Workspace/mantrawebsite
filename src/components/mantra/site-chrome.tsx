import { useEffect, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";
import { Brand } from "./brand";
import { useMantraAuth } from "./auth-context";
import { UserMenu } from "./user-menu";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, LifeBuoy, ShieldCheck, Flag } from "lucide-react";
import { getMe, type SiteRole } from "@/lib/mantra/admin.functions";
import { GlassCard, GlassLayer } from "@/components/liquid-glass";

type Portal = { label: string; text: string; tab?: "moderation" | "site"; icon: typeof LifeBuoy };
/** The Mantra team portals this person can open: staff, then moderation, then admin. */
function portalsFor(role: SiteRole): Portal[] {
  if (!role) return [];
  const all: (Portal & { min: number })[] = [
    { label: "Staff portal", text: "Support tickets", icon: LifeBuoy, min: 1 },
    {
      label: "Moderation portal",
      text: "Flags, accounts and workspaces",
      tab: "moderation",
      icon: Flag,
      min: 2,
    },
    {
      label: "Admin portal",
      text: "Site controls, team and plans",
      tab: "site",
      icon: ShieldCheck,
      min: 3,
    },
  ];
  const level = { staff: 1, moderator: 2, admin: 3 }[role];
  return all.filter((p) => level >= p.min);
}

function PortalsMenu({ portals, active }: { portals: Portal[]; active: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [open]);
  return (
    <div className="nav-portals">
      <button
        type="button"
        data-glass-host=""
        className={`nav-portals-btn glass-trigger ${active || open ? "is-active" : ""}`}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <GlassLayer material="clear" tint={0.7} blur={4} swell={false} pull={false} />
        Portals <ChevronDown size={14} className="nav-portals-chev" />
      </button>
      {open && (
        <GlassCard
          material="clear"
          tint={0.82}
          blur={12}
          className="nav-portals-menu rounded-[18px]"
          role="menu"
        >
          {portals.map((p) => (
            <Link
              key={p.label}
              to="/admin"
              search={p.tab ? { tab: p.tab } : {}}
              className="nav-portal"
              role="menuitem"
            >
              <span className="nav-portal-icon">
                <p.icon size={16} />
              </span>
              <span>
                <strong>{p.label}</strong>
                <small>{p.text}</small>
              </span>
            </Link>
          ))}
        </GlassCard>
      )}
    </div>
  );
}

const links = [
  { to: "/features", label: "Features" },
  { to: "/mantra", label: "Mantra" },
  { to: "/pricing", label: "Pricing" },
  { to: "/support", label: "Support" },
] as const;

export function SiteNav() {
  const { user } = useMantraAuth();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const hash = useRouterState({ select: (s) => s.location.hash });
  const inApp = path === "/dashboard" || path.startsWith("/w/");
  const loadMe = useServerFn(getMe);
  const me = useQuery({
    queryKey: ["me", user?.id],
    queryFn: () => loadMe(),
    enabled: !!user,
    staleTime: 300000,
  });
  const siteRole = me.data?.siteRole ?? null;
  const portals = portalsFor(siteRole);
  const rolePortal =
    siteRole === "admin"
      ? { label: "Admin", full: "Admin portal" }
      : siteRole === "moderator"
        ? { label: "Moderation", full: "Moderation portal" }
        : siteRole === "staff"
          ? { label: "Staff", full: "Staff portal" }
          : null;
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Close the mobile menu when the route changes.
  useEffect(() => {
    setOpen(false);
  }, [path]);

  // Scroll to the section after arriving from another page (e.g. /help -> /#features).
  useEffect(() => {
    if (path !== "/" || !hash) return;
    const id = hash.replace(/^#/, "");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => {
      document
        .getElementById(id)
        ?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [path, hash]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onResize = () => {
      if (window.innerWidth > 720) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  return (
    <header
      data-glass-host=""
      className={`mk-nav glass-topbar ${scrolled || open ? "is-scrolled" : ""} ${open ? "is-open" : ""}`}
    >
      <GlassLayer material="clear" tint={0.78} blur={12} swell={false} pull={false} />
      <div className="mk-nav__inner">
        <Link
          to="/"
          className="mk-brand"
          aria-label="Mantra home"
          translate="no"
          onClick={() => setOpen(false)}
        >
          <img
            src="/logo.png"
            alt="Mantra"
            width={412}
            height={85}
            fetchPriority="high"
            decoding="async"
          />
        </Link>
        <nav className="mk-nav__links" aria-label="Primary">
          {links.map((l) => (
            <Link key={l.to} to={l.to} className={path === l.to ? "is-active" : ""}>
              {l.label}
            </Link>
          ))}
          {user && (
            <Link to="/dashboard" className={inApp ? "is-active" : ""}>
              Workspaces
            </Link>
          )}
          {rolePortal && (
            <Link to="/admin" className={path === "/admin" ? "is-active" : ""}>
              {rolePortal.full}
            </Link>
          )}
          {portals.length > 1 && <PortalsMenu portals={portals} active={path === "/admin"} />}
        </nav>
        <div className="mk-nav__right">
          {user ? (
            <UserMenu compact />
          ) : (
            <Link to="/auth" className="mk-nav__cta">
              Get Started
            </Link>
          )}
          <button
            type="button"
            className="mk-nav__menu"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="mk-nav-sheet"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>
      {open && (
        <nav className="mk-nav__sheet" id="mk-nav-sheet" aria-label="Menu">
          {links.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className={path === l.to ? "is-active" : ""}
              onClick={() => setOpen(false)}
            >
              {l.label}
            </Link>
          ))}
          {user && (
            <Link
              to="/dashboard"
              className={inApp ? "is-active" : ""}
              onClick={() => setOpen(false)}
            >
              Workspaces
            </Link>
          )}
          {portals.map((p) => (
            <Link
              key={p.label}
              to="/admin"
              search={p.tab ? { tab: p.tab } : {}}
              onClick={() => setOpen(false)}
            >
              {p.label}
            </Link>
          ))}
          {!user && (
            <Link
              to="/auth"
              className="mk-nav__sheet-cta"
              onClick={() => setOpen(false)}
            >
              Get Started
            </Link>
          )}
        </nav>
      )}
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="foot">
      <div className="foot-top">
        <div className="foot-brand">
          <Brand />
          <p>Staff management for Roblox groups, made by byDeer, Milo and Freshway.</p>
        </div>
        <div className="foot-col">
          <h4>Product</h4>
          <Link to="/features">Features</Link>
          <Link to="/pricing">Pricing</Link>
          <Link to="/mantra">About Mantra</Link>
          <Link to="/mantra" hash="team">
            The team
          </Link>
        </div>
        <div className="foot-col">
          <h4>Help</h4>
          <Link to="/support">Support Central</Link>
          <Link to="/help">Docs</Link>
          <Link to="/verify">Verify</Link>
          <Link to="/dashboard">Dashboard</Link>
        </div>
        <div className="foot-col">
          <h4>Legal</h4>
          <Link to="/terms">Terms of Service</Link>
          <Link to="/privacy">Privacy Policy</Link>
        </div>
      </div>
      <p className="foot-note">
        Mantra isn't responsible for what groups do with their workspace. We can still step in,
        including disabling workspaces that are used to scam or harass people.
      </p>
      <div className="foot-word" aria-hidden="true">
        mantra
      </div>
      <div className="foot-bottom">
        © {new Date().getFullYear()} Mantra. Not affiliated with Roblox Corporation or Discord Inc.
      </div>
    </footer>
  );
}
