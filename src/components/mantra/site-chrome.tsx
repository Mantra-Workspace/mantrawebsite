import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Menu, X } from "lucide-react";
import { Brand } from "./brand";
import { useMantraAuth } from "./auth-context";

const links = [
  { href: "/#features", label: "Features" },
  { href: "/#bot", label: "Bot" },
  { href: "/#how", label: "How it works" },
  { href: "/#pricing", label: "Pricing" },
  { href: "/help", label: "Docs" },
];

export function SiteNav() {
  const { user } = useMantraAuth();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <header className={`site-nav ${scrolled ? "is-scrolled" : ""} ${open ? "is-open" : ""}`}>
      <div className="site-nav-inner">
        <Link to="/" className="site-logo" aria-label="Mantra home">
          <Brand />
        </Link>
        <nav className="site-links" aria-label="Main">
          {links.map((l) => (
            <a key={l.href} href={l.href} onClick={() => setOpen(false)}>
              {l.label}
            </a>
          ))}
        </nav>
        <div className="site-cta">
          {user ? (
            <Link to="/dashboard" className="btn btn-light btn-sm">
              Dashboard <ArrowRight size={14} />
            </Link>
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
          <button className="icon-btn site-menu" aria-label="Menu" onClick={() => setOpen(!open)}>
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="footer-brand">
          <Brand />
          <p>Staff management for Roblox groups.</p>
        </div>
        <div className="footer-cols">
          <div>
            <h4>Product</h4>
            <a href="/#features">Features</a>
            <a href="/#bot">Mantra bot</a>
            <a href="/#pricing">Pricing</a>
          </div>
          <div>
            <h4>Resources</h4>
            <Link to="/help">Documentation</Link>
            <Link to="/verify">Verify account</Link>
            <Link to="/dashboard">Dashboard</Link>
          </div>
          <div>
            <h4>Legal</h4>
            <Link to="/help" hash="terms">
              Terms
            </Link>
            <Link to="/help" hash="privacy">
              Privacy
            </Link>
          </div>
        </div>
      </div>
      <div className="footer-bottom">
        <span>
          © {new Date().getFullYear()} Mantra. Not affiliated with Roblox Corporation or Discord
          Inc.
        </span>
      </div>
    </footer>
  );
}
