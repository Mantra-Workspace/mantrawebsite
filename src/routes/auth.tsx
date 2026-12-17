import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Lock, ShieldCheck } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getSetupStatus } from "@/lib/mantra/setup.functions";
import { z } from "zod";
import { Brand, BrandLockup, DiscordIcon, RobloxIcon } from "@/components/mantra/brand";
import { FlowAnimation } from "@/components/mantra/flow";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { signInWith, type Provider } from "@/lib/mantra/oauth";

export const Route = createFileRoute("/auth")({
  validateSearch: z.object({ next: z.string().startsWith("/").optional() }),
  head: () => ({
    meta: [
      { title: "Log in | Mantra" },
      { name: "description", content: "Log in to Mantra with Roblox or Discord." },
      { property: "og:title", content: "Log in to Mantra" },
      { property: "og:description", content: "Log in to Mantra." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Auth,
});

function Auth() {
  const { user, ready } = useMantraAuth();
  const { next } = Route.useSearch();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<Provider | null>(null);
  const [error, setError] = useState("");
  const loadSetup = useServerFn(getSetupStatus);
  const setup = useQuery({
    queryKey: ["setup-status"],
    queryFn: () => loadSetup(),
    staleTime: 60000,
  });

  useEffect(() => {
    if (ready && user) navigate({ to: next ?? "/dashboard" });
  }, [ready, user, next, navigate]);

  async function go(p: Provider) {
    setBusy(p);
    setError("");
    try {
      await signInWith(p, next ?? "/dashboard");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed.");
      setBusy(null);
    }
  }

  return (
    <div className="auth">
      <div className="auth-panel">
        <div className="auth-top">
          <Link to="/" aria-label="Mantra home">
            <Brand />
          </Link>
          <Link to="/" className="auth-back">
            <ArrowLeft size={14} /> Back
          </Link>
        </div>
        <div className="auth-form intro-2">
          <h1>Log in</h1>
          <p>New here? Logging in creates your account.</p>
          <button className="oauth-btn oauth-roblox" disabled={!!busy} onClick={() => go("roblox")}>
            <RobloxIcon size={18} />
            <span>{busy === "roblox" ? "Redirecting…" : "Continue with Roblox"}</span>
            <ArrowRight size={16} />
          </button>
          <button
            className="oauth-btn oauth-discord"
            disabled={!!busy}
            onClick={() => go("discord")}
          >
            <DiscordIcon size={18} />
            <span>{busy === "discord" ? "Redirecting…" : "Continue with Discord"}</span>
            <ArrowRight size={16} />
          </button>
          {(setup.data?.open || setup.data?.databaseReady === false) && (
            <Link to="/setup" className="setup-link">
              <ShieldCheck size={16} />
              <span>
                <strong>Create admin account</strong>
                <small>Nobody has set up this site yet.</small>
              </span>
              <ArrowRight size={15} />
            </Link>
          )}
          {error && (
            <div className="note note-error" role="alert">
              <strong>Sign-in unavailable</strong>
              <span>
                {error} See{" "}
                <Link to="/help" hash="auth">
                  setup
                </Link>
                .
              </span>
            </div>
          )}
          <p className="auth-fine">
            <Lock size={12} /> We never see your password. By logging in you agree to the{" "}
            <Link to="/help" hash="terms">
              terms
            </Link>
            .
          </p>
        </div>
        <span className="auth-foot">© {new Date().getFullYear()} Mantra</span>
      </div>
      <div className="auth-art" aria-hidden="true">
        <div className="auth-art-inner intro-3">
          <BrandLockup size={84} />
          <FlowAnimation compact />
          <p>Connect Roblox and Discord to one account.</p>
        </div>
      </div>
    </div>
  );
}
