import { useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, BookOpen, LayoutGrid, LifeBuoy, LogIn } from "lucide-react";
import { SiteFooter, SiteNav } from "./site-chrome";

/** One 404 design used by the root route and every page that can hit "not found". */
export function NotFoundPage({
  title = "We couldn't find that page",
  text = "The link may be old, or the page may have moved. Try one of these instead.",
}: {
  title?: string;
  text?: string;
}) {
  useEffect(() => {
    document.title = "Page not found | Mantra";
  }, []);
  const links = [
    { to: "/features" as const, label: "Features", icon: LayoutGrid, hint: "What Mantra does" },
    { to: "/help" as const, label: "Docs", icon: BookOpen, hint: "Setup guides and API" },
    { to: "/support" as const, label: "Support", icon: LifeBuoy, hint: "Get help from our team" },
    { to: "/auth" as const, label: "Log In", icon: LogIn, hint: "Open your workspace" },
  ];
  return (
    <div className="site notfound-page">
      <SiteNav />
      <main className="notfound">
        <span className="eyebrow">Error 404</span>
        <h1>{title}</h1>
        <p className="notfound-text">{text}</p>
        <div className="notfound-links">
          {links.map((l) => (
            <Link key={l.to} to={l.to} className="notfound-link">
              <span className="notfound-icon">
                <l.icon size={18} />
              </span>
              <span>
                <strong>{l.label}</strong>
                <small>{l.hint}</small>
              </span>
            </Link>
          ))}
        </div>
        <Link to="/" className="btn btn-light">
          <ArrowLeft size={15} /> Go home
        </Link>
      </main>
      <SiteFooter />
    </div>
  );
}
