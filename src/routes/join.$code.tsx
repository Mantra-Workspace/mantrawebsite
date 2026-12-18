import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Check, Lock, ShieldAlert } from "lucide-react";
import { SiteNav } from "@/components/mantra/site-chrome";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { ErrorNote, Spinner } from "@/components/mantra/ui";
import { RobloxIcon } from "@/components/mantra/brand";
import { joinWorkspace, previewInvite } from "@/lib/mantra/api.functions";
import { ACCESS_ROLES } from "@/lib/mantra/perms";

// An invite link: /join/<code>. Shows the workspace, checks your Roblox rank, then joins.

export const Route = createFileRoute("/join/$code")({
  head: () => ({
    meta: [{ title: "Join a workspace | Mantra" }, { name: "robots", content: "noindex" }],
  }),
  component: JoinPage,
});

function JoinPage() {
  const { code } = Route.useParams();
  const { user, ready } = useMantraAuth();
  const navigate = useNavigate();
  const client = useQueryClient();
  const load = useServerFn(previewInvite);
  const join = useServerFn(joinWorkspace);
  const q = useQuery({
    queryKey: ["invite", code, user?.id],
    queryFn: () => load({ data: { code } }),
    enabled: !!user,
  });
  const run = useMutation({
    mutationFn: () => join({ data: { code } }),
    onSuccess: ({ id }) => {
      void client.invalidateQueries({ queryKey: ["workspaces"] });
      navigate({ to: "/w/$workspaceId", params: { workspaceId: id } });
    },
  });
  const d = q.data;

  return (
    <div className="site">
      <SiteNav />
      <main className="join-page">
        <section className="card join-card">
          {!ready || (user && q.isPending) ? (
            <Spinner label="Checking the invite" />
          ) : !user ? (
            <>
              <span className="join-icon">
                <Lock size={22} />
              </span>
              <h1>You've been invited to a workspace</h1>
              <p className="muted">
                Log in with Roblox and Discord first. We check your rank in the group to see if you
                can join.
              </p>
              <Link
                to="/auth"
                search={{ next: `/join/${code}` }}
                className="btn btn-light btn-block"
              >
                Log in to join <ArrowRight size={15} />
              </Link>
            </>
          ) : q.error ? (
            <ErrorNote error={q.error} />
          ) : !d?.found ? (
            <>
              <span className="join-icon is-bad">
                <ShieldAlert size={22} />
              </span>
              <h1>This invite doesn't work</h1>
              <p className="muted">
                It may have been replaced with a new one. Ask whoever sent it for a fresh link.
              </p>
              <Link to="/dashboard" className="btn btn-outline btn-block">
                Back to your workspaces
              </Link>
            </>
          ) : (
            <>
              {d.icon ? (
                <img className="join-ws-icon" src={d.icon} alt="" />
              ) : (
                <span className="join-icon">{d.name.slice(0, 1)}</span>
              )}
              <span className="eyebrow">You're invited to</span>
              <h1>{d.name}</h1>
              {d.group && (
                <p className="join-group">
                  <RobloxIcon size={14} /> {d.group}
                </p>
              )}
              {d.rank !== null && (
                <div className="join-rank">
                  <span>Your rank</span>
                  <strong>
                    {d.roleName} · {d.rank}
                  </strong>
                </div>
              )}
              {d.member ? (
                <Link
                  to="/w/$workspaceId"
                  params={{ workspaceId: d.id }}
                  className="btn btn-light btn-block"
                >
                  You're already in. Open it <ArrowRight size={15} />
                </Link>
              ) : d.ok ? (
                <>
                  <p className="join-verdict is-ok">
                    <Check size={15} /> You can join as{" "}
                    <strong>
                      {ACCESS_ROLES.find((r) => r.value === d.role)?.label ?? "Staff"}
                    </strong>
                    .
                  </p>
                  {run.error && <ErrorNote error={run.error} />}
                  <button
                    className="btn btn-light btn-block"
                    disabled={run.isPending}
                    onClick={() => run.mutate()}
                  >
                    {run.isPending ? "Joining…" : `Join ${d.name}`}
                  </button>
                </>
              ) : (
                <>
                  <p className="join-verdict is-bad">
                    <Lock size={15} /> {d.reason}
                  </p>
                  <button className="btn btn-outline btn-block" onClick={() => void q.refetch()}>
                    Check my rank again
                  </button>
                </>
              )}
            </>
          )}
        </section>
      </main>
    </div>
  );
}
