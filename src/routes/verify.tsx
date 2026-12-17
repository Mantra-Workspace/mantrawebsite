import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ArrowRight, Check, PartyPopper } from "lucide-react";
import { Brand, DiscordIcon, RobloxIcon } from "@/components/mantra/brand";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { ErrorNote, Spinner } from "@/components/mantra/ui";
import { getMyVerification, verifySelf } from "@/lib/mantra/api.functions";
import { linkProvider, signInWith, type Provider } from "@/lib/mantra/oauth";

export const Route = createFileRoute("/verify")({
  head: () => ({
    meta: [
      { title: "Verify | Mantra" },
      { name: "description", content: "Link your Discord and Roblox accounts with Mantra." },
      { property: "og:title", content: "Verify with Mantra" },
      { property: "og:description", content: "Link your Discord and Roblox accounts." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Verify,
});

function Verify() {
  const { user, ready } = useMantraAuth();
  const load = useServerFn(getMyVerification);
  const verify = useServerFn(verifySelf);
  const client = useQueryClient();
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

  async function connect(p: Provider) {
    setLinkError(null);
    try {
      if (!user) await signInWith(p, "/verify");
      else await linkProvider(p, "/verify");
    } catch (e) {
      setLinkError(e);
    }
  }

  const s = status.data;
  const steps = [
    {
      p: "discord" as const,
      label: "Discord",
      icon: DiscordIcon,
      done: !!s?.discord,
      name: s?.discord?.name,
    },
    {
      p: "roblox" as const,
      label: "Roblox",
      icon: RobloxIcon,
      done: !!s?.roblox,
      name: s?.roblox?.name,
    },
  ];

  return (
    <div className="verify-page">
      <div className="verify-card intro-2">
        <Link to="/" className="verify-brand">
          <Brand />
        </Link>
        {s?.verified ? (
          <div className="verify-done">
            <span className="verify-done-icon">
              <PartyPopper size={26} />
            </span>
            <h1>You're verified!</h1>
            <p>
              Your Discord is linked to <strong>{s.verified.roblox_username}</strong>. Head back to
              Discord and run <code>/update</code> to get your roles.
            </p>
          </div>
        ) : (
          <>
            <h1>Verify your account</h1>
            <p>
              Connect Discord and Roblox once. Every server that uses Mantra will recognise you.
            </p>
            {!ready || (user && status.isPending) ? (
              <Spinner />
            ) : (
              <div className="verify-steps">
                {steps.map((st, i) => (
                  <div key={st.p} className={`verify-step ${st.done ? "is-done" : ""}`}>
                    <span className="verify-num">{st.done ? <Check size={14} /> : i + 1}</span>
                    <st.icon size={18} />
                    <span className="verify-label">
                      {st.label}
                      {st.name && <small>{st.name}</small>}
                    </span>
                    {!st.done && (
                      <button className="btn btn-light btn-sm" onClick={() => connect(st.p)}>
                        Connect
                      </button>
                    )}
                  </div>
                ))}
                <button
                  className="btn btn-light btn-block btn-lg"
                  disabled={!steps.every((x) => x.done) || run.isPending}
                  onClick={() => run.mutate()}
                >
                  {run.isPending ? "Verifying…" : "Finish verification"} <ArrowRight size={16} />
                </button>
              </div>
            )}
            {(linkError || run.error || status.error) && (
              <ErrorNote error={linkError ?? run.error ?? status.error} />
            )}
            <p className="fine">
              Prefer not to sign in? Run <code>/verify</code> in Discord and choose “Verify with a
              code”.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
