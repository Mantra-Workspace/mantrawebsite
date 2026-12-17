import { useEffect, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";
import { Brand } from "./brand";
import { useMantraAuth } from "./auth-context";
import { UserMenu } from "./user-menu";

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
    <header className={`mk-nav ${scrolled || open ? "is-scrolled" : ""} ${open ? "is-open" : ""}`}>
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
        </nav>
        <div className="mk-nav__right">
          {user ? (
            <UserMenu compact />
          ) : (
            <>
              <Link to="/auth" className="mk-nav__login">
                Log In
              </Link>
              <Link to="/auth" search={{ mode: "signup" }} className="mk-nav__cta">
                Join the Beta
              </Link>
            </>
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
