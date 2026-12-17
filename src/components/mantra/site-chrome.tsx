import { useEffect, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";
import { Brand } from "./brand";
import { useMantraAuth } from "./auth-context";
import { UserMenu } from "./user-menu";

const links = [
  { href: "/", label: "Home" },
  { href: "/#features", label: "Features" },
  { href: "/#bot", label: "Bot" },
  { href: "/#pricing", label: "Pricing" },
  { href: "/support", label: "Support" },
  { href: "/help", label: "Docs" },
];

export function SiteNav() {
  const { user } = useMantraAuth();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const inApp = path === "/dashboard" || path.startsWith("/w/");
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <header className={`nav-wrap ${scrolled ? "is-scrolled" : ""}`}>
      <div className={`nav-bar ${open ? "is-open" : ""}`}>
        <Link to="/" className="site-logo" aria-label="Mantra home">
          <Brand />
        </Link>
        <nav className="nav-pills" aria-label="Main">
          {links.map((l) => (
            <a
              key={l.href}
              href={l.href}
              onClick={() => setOpen(false)}
              className={l.href === path ? "is-active" : ""}
            >
              {l.label}
            </a>
          ))}
          {user && (
            <Link
              to="/dashboard"
              onClick={() => setOpen(false)}
              className={inApp ? "is-active" : ""}
            >
              Workspaces
            </Link>
          )}
        </nav>
        <div className="nav-right">
          {user ? (
            <UserMenu compact />
          ) : (
            <>
              <Link to="/auth" className="btn btn-ghost btn-sm">
                Log in
              </Link>
              <Link to="/auth" className="btn btn-light btn-sm">
                Get started
              </Link>
            </>
          )}
          <button className="icon-btn nav-menu" aria-label="Menu" onClick={() => setOpen(!open)}>
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>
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
          <a href="/#features">Features</a>
          <a href="/#bot">The bot</a>
          <a href="/#pricing">Pricing</a>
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
          <Link to="/help" hash="terms">
            Terms of Service
          </Link>
          <Link to="/help" hash="privacy">
            Privacy Policy
          </Link>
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
