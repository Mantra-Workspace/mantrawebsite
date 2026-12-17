import { useEffect, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Brand } from "./brand";
import { useMantraAuth } from "./auth-context";
import { UserMenu } from "./user-menu";

const links = [
  { href: "/#features", label: "Features" },
  { href: "/#how", label: "How It Works" },
  { href: "/#faq", label: "FAQ" },
  { href: "/support", label: "Support" },
];

export function SiteNav() {
  const { user } = useMantraAuth();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const inApp = path === "/dashboard" || path.startsWith("/w/");
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <header className={`mk-nav ${scrolled ? "is-scrolled" : ""}`}>
      <div className="mk-nav__inner">
        <Link to="/" className="mk-brand" aria-label="Mantra home" translate="no">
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
            <a key={l.href} href={l.href}>
              {l.label}
            </a>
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
