import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { BrandLockup, DiscordIcon, RobloxIcon } from "@/components/mantra/brand";
import { SiteNav } from "@/components/mantra/site-chrome";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { useDisplayName } from "@/components/mantra/user-menu";
import { ErrorNote, Field, Spinner } from "@/components/mantra/ui";
import { claimFirstAdmin, getSetupStatus } from "@/lib/mantra/setup.functions";
import { signInWith, type Provider } from "@/lib/mantra/oauth";

export const Route = createFileRoute("/setup")({
  head: () => ({
    meta: [{ title: "Mantra Setup" }, { name: "robots", content: "noindex" }],
  }),
  component: SetupPage,
});

/** One-time page: creates the site's first admin, then stops existing. */
function SetupPage() {
  const { user, ready } = useMantraAuth();
  const { name } = useDisplayName();
  const navigate = useNavigate();
  const client = useQueryClient();
  const loadStatus = useServerFn(getSetupStatus);
  const claim = useServerFn(claimFirstAdmin);
  const status = useQuery({ queryKey: ["setup-status"], queryFn: () => loadStatus() });
  const [key, setKey] = useState("");
  const [signInError, setSignInError] = useState<unknown>(null);
  const run = useMutation({
    mutationFn: () => claim({ data: key ? { key } : {} }),
    onSuccess: () => {
      client.invalidateQueries();
      navigate({ to: "/admin" });
    },
  });

  async function signIn(p: Provider) {
    try {
      await signInWith(p, "/setup");
    } catch (e) {
      setSignInError(e);
    }
  }

  if (status.isPending || !ready) return <Spinner />;
  if (!status.data?.open) {
    return (
      <>
        <SiteNav />
        <div className="verify-page">
          <div className="verify-card">
            <h1>{status.data?.databaseReady === false ? "Not ready yet" : "Page not found"}</h1>
            <p>
              {status.data?.databaseReady === false
                ? "The database update (docs/database.sql) hasn't been applied yet. Once it is, come back here to create the admin account."
                : "This page doesn't exist."}
            </p>
            <Link to="/" className="btn btn-light">
              Go home
            </Link>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <SiteNav />
      <div className="verify-page">
        <div className="verify-card setup-card-page intro-1">
          <BrandLockup size={56} />
          <h1>Create the admin account</h1>
          <p>
            The account you use here becomes the site admin. You can add more admins later from the
            admin page. This page disappears once it's done.
          </p>
          {!user ? (
            <div className="verify-steps">
              <button className="oauth-btn oauth-roblox" onClick={() => signIn("roblox")}>
                <RobloxIcon size={18} />
                <span>Continue with Roblox</span>
                <ArrowRight size={16} />
              </button>
              <button className="oauth-btn oauth-discord" onClick={() => signIn("discord")}>
                <DiscordIcon size={18} />
                <span>Continue with Discord</span>
                <ArrowRight size={16} />
              </button>
            </div>
          ) : (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                run.mutate();
              }}
            >
              <div className="verify-step is-done">
                <ShieldCheck size={18} />
                <span className="verify-label">
                  Signed in as {name}
                  <small>This account will be the admin.</small>
                </span>
              </div>
              {status.data.needsKey && (
                <Field label="Setup key" hint="The MANTRA_SETUP_KEY secret set on the server.">
                  <input
                    type="password"
                    value={key}
                    onChange={(e) => setKey(e.target.value)}
                    autoComplete="off"
                    required
                  />
                </Field>
              )}
              <button className="btn btn-light btn-lg btn-block" disabled={run.isPending}>
                {run.isPending ? "Creating…" : "Create admin account"}
              </button>
            </form>
          )}
          {(run.error ?? signInError) ? <ErrorNote error={run.error ?? signInError} /> : null}
        </div>
      </div>
    </>
  );
}
