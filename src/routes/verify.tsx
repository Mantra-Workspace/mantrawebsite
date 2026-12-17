import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { ArrowLeftRight, ArrowRight, Check } from "lucide-react";
import { Brand, DiscordIcon, RobloxIcon } from "@/components/mantra/brand";
import { SiteNav } from "@/components/mantra/site-chrome";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { ErrorNote, Spinner } from "@/components/mantra/ui";
import { getMyVerification, verifySelf } from "@/lib/mantra/api.functions";
import { linkProvider, signInWith, type Provider } from "@/lib/mantra/oauth";

export const Route = createFileRoute("/verify")({
  head: () => ({
    meta: [
      { title: "Mantra Verify" },
      { name: "description", content: "Link your Discord and Roblox accounts." },
      { property: "og:title", content: "Verify with Mantra" },
      { property: "og:description", content: "Link your Discord and Roblox accounts." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Verify,
});

const label = (p: Provider) => (p === "discord" ? "Discord" : "Roblox");
const Icon = ({ p, size = 22 }: { p: Provider; size?: number }) =>
  p === "discord" ? <DiscordIcon size={size} /> : <RobloxIcon size={size} />;

function Verify() {
  const { user, ready } = useMantraAuth();
  const load = useServerFn(getMyVerification);
  const verify = useServerFn(verifySelf);
  const client = useQueryClient();
  const [busy, setBusy] = useState<Provider | null>(null);
  const [linkError, setLinkError] = useState<unknown>(null);
  const status = useQuery({
    queryKey: ["verification", user?.id],
    queryFn: () => load(),
    enabled: !!user,
  });
  const run = useMutation({
    mutationFn: () => verify(),
    onSuccess: () => client.invalidateQueries({ queryKey: ["verification"] }),
  });

  const s = status.data;
  const both = !!s?.discord && !!s?.roblox;
  // As soon as both accounts are connected, finish on our own. No extra button.
  const tried = useRef(false);
  const { mutate } = run;
  useEffect(() => {
    if (both && !s?.verified && !tried.current) {
      tried.current = true;
      mutate();
    }
  }, [both, s?.verified, mutate]);

  async function connect(p: Provider) {
    setBusy(p);
    setLinkError(null);
    try {
      if (!user) await signInWith(p, "/verify");
      else await linkProvider(p, "/verify");
    } catch (e) {
      setLinkError(e);
      setBusy(null);
    }
  }

  const have: Provider | null = s?.discord ? "discord" : s?.roblox ? "roblox" : null;
  const missing: Provider | null =
    have === "discord" ? "roblox" : have === "roblox" ? "discord" : null;
  const nameOf = (p: Provider) =>
    (p === "discord" ? s?.discord?.name : s?.roblox?.name) ?? label(p);
  const error = linkError ?? run.error ?? status.error;

  return (
    <>
      <SiteNav />
      <div className="verify-page">
        <div className="verify-card intro-1">
          <Link to="/" className="verify-brand">
            <Brand />
          </Link>

          {!ready || (user && status.isPending) ? (
            <Spinner />
          ) : s?.verified ? (
            <>
              <h1>You're verified</h1>
              <p>Head back to Discord and run /update to get your roles.</p>
              <LinkPair left={nameOf("discord")} right={s.verified.roblox_username} done />
            </>
          ) : both ? (
            <>
              <h1>Linking your accounts</h1>
              <p>One moment…</p>
              <LinkPair left={nameOf("discord")} right={nameOf("roblox")} />
              {run.isPending && <Spinner label="Verifying" />}
              {run.error && (
                <button className="btn btn-light btn-block" onClick={() => run.mutate()}>
                  Try again
                </button>
              )}
            </>
          ) : !user || !have || !missing ? (
            <>
              <h1>Verify your account</h1>
              <p>Log in with either one. We'll ask for the other next.</p>
              <div className="verify-steps">
                {(["discord", "roblox"] as const).map((p) => (
                  <button
                    key={p}
                    className={`oauth-btn ${p === "discord" ? "oauth-discord" : "oauth-roblox"}`}
                    disabled={!!busy}
                    onClick={() => connect(p)}
                  >
                    <Icon p={p} size={18} />
                    <span>{busy === p ? "Redirecting…" : `Continue with ${label(p)}`}</span>
                    <ArrowRight size={16} />
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <h1>One more step</h1>
              <p>
                You're logged in with {label(have)}. Connect your {label(missing)} account to
                finish.
              </p>
              <div className="verify-found">
                <Icon p={have} size={20} />
                <span>
                  <strong>{nameOf(have)}</strong>
                  <small>{label(have)} · found automatically</small>
                </span>
                <Check size={17} className="ok" />
              </div>
              <button
                className={`oauth-btn ${missing === "discord" ? "oauth-discord" : "oauth-roblox"}`}
                disabled={!!busy}
                onClick={() => connect(missing)}
              >
                <Icon p={missing} size={18} />
                <span>{busy ? "Redirecting…" : `Connect ${label(missing)}`}</span>
                <ArrowRight size={16} />
              </button>
            </>
          )}

          {error ? <ErrorNote error={error} /> : null}
          {!s?.verified && (
            <p className="fine">
              We only use Roblox and Discord's official login. We never see your password.
            </p>
          )}
        </div>
      </div>
    </>
  );
}

function LinkPair({ left, right, done = false }: { left: string; right: string; done?: boolean }) {
  return (
    <div className={`link-pair ${done ? "is-done" : ""}`}>
      <span>
        <DiscordIcon size={18} />
        {left}
      </span>
      <i>{done ? <Check size={14} /> : <ArrowLeftRight size={14} />}</i>
      <span>
        <RobloxIcon size={17} />
        {right}
      </span>
    </div>
  );
}
