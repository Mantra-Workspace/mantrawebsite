import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Gamepad2, Settings2 } from "lucide-react";
import { Empty, ErrorNote, PageHeader, Spinner } from "@/components/mantra/ui";
import { countIn, jobLabel, PickGames, ServerRow, useGames } from "@/components/mantra/in-game";

export const Route = createFileRoute("/w/$workspaceId/in-game")({
  head: () => ({ meta: [{ title: "Mantra In game" }, { name: "robots", content: "noindex" }] }),
  component: InGamePage,
});

function InGamePage() {
  const { workspaceId } = Route.useParams();
  const q = useGames(workspaceId);
  const [picking, setPicking] = useState(false);
  const places = q.data?.places ?? [];
  return (
    <div className="page page-narrow">
      <PageHeader
        title="In game"
        text="Which staff are in your games right now, and in which server."
        actions={
          q.data?.canManage && (
            <button className="btn btn-outline" onClick={() => setPicking(true)}>
              <Settings2 size={16} /> Pick games
            </button>
          )
        }
      />
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : q.isPending ? (
        <Spinner />
      ) : !places.length ? (
        <Empty
          icon={<Gamepad2 size={22} />}
          title="No games picked yet"
          text={
            q.data.canManage
              ? "Pick your main game, training center and application center."
              : "An admin can pick your group's games."
          }
        />
      ) : (
        places.map((p) => {
          const n = countIn(p.servers);
          return (
            <section key={p.universeId} className="now-card">
              <header>
                <div className="list-grow">
                  <h2>{jobLabel(p.kind) ?? p.name}</h2>
                  <small>
                    {[
                      jobLabel(p.kind) && p.name,
                      p.connected &&
                        `${n.players} ${n.players === 1 ? "player" : "players"}, ${n.staff} staff`,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </small>
                </div>
                <span className={`play-dot ${n.players ? "is-on" : ""}`} />
              </header>
              {!p.connected ? (
                <p className="now-none">
                  {q.data.canManage ? (
                    <>
                      Put the Mantra script in this game to see who's in it.{" "}
                      <Link
                        to="/w/$workspaceId/settings"
                        params={{ workspaceId }}
                        search={{ tab: "connections" }}
                        className="link"
                      >
                        Get the script
                      </Link>
                    </>
                  ) : (
                    "This game isn't connected yet."
                  )}
                </p>
              ) : !p.servers.length ? (
                <p className="now-none">Nobody is in it right now.</p>
              ) : (
                <ul className="play-list">
                  {p.servers.map((s, i) => (
                    <ServerRow key={s.id} s={s} n={i + 1} />
                  ))}
                </ul>
              )}
            </section>
          );
        })
      )}
      {picking && <PickGames workspaceId={workspaceId} onClose={() => setPicking(false)} />}
    </div>
  );
}
