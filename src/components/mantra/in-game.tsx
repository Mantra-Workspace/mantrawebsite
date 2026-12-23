import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Play, X } from "lucide-react";
import { toast } from "sonner";
import { confirmed } from "./blocks";
import { joinLink } from "./coming-up";
import { Select } from "./controls";
import { Avatar, ErrorNote, Field, Modal, Spinner } from "./ui";
import {
  gamesNow,
  groupGames,
  removeGame,
  saveGame,
  type GameServer,
  type PlaceKind,
} from "@/lib/mantra/games.functions";

export const JOBS: { kind: Exclude<PlaceKind, "other">; label: string }[] = [
  { kind: "main", label: "Main game" },
  { kind: "training", label: "Training center" },
  { kind: "application", label: "Application center" },
];
export const jobLabel = (k: PlaceKind) => JOBS.find((j) => j.kind === k)?.label ?? null;

export function useGames(workspaceId: string) {
  const load = useServerFn(gamesNow);
  return useQuery({
    queryKey: ["games-now", workspaceId],
    queryFn: () => load({ data: { id: workspaceId } }),
    refetchInterval: 20000,
  });
}
export const countIn = (servers: GameServer[]) => ({
  players: servers.reduce((n, s) => n + s.total, 0),
  staff: servers.reduce((n, s) => n + s.staff.length, 0),
});

/** The short version, for the overview: each game with the staff in it. */
export function InGameCard({ workspaceId }: { workspaceId: string }) {
  const q = useGames(workspaceId);
  return (
    <section className="now-card">
      <header>
        <h2>In game now</h2>
        <Link to="/w/$workspaceId/in-game" params={{ workspaceId }} className="link">
          See all
        </Link>
      </header>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : q.isPending ? (
        <Spinner />
      ) : !q.data.places.length ? (
        <p className="now-none">
          {q.data.canManage ? (
            <>
              <Link to="/w/$workspaceId/in-game" params={{ workspaceId }} className="link">
                Pick your games
              </Link>{" "}
              to see who's in them.
            </>
          ) : (
            "An admin hasn't picked your games yet."
          )}
        </p>
      ) : (
        <ul className="play-short">
          {q.data.places.map((p) => {
            const n = countIn(p.servers);
            const staff = p.servers.flatMap((s) => s.staff);
            return (
              <li key={p.universeId}>
                <span className={`play-dot ${n.players ? "is-on" : ""}`} />
                <span className="list-grow">
                  <strong>{jobLabel(p.kind) ?? p.name}</strong>
                  <small>
                    {staff.length
                      ? staff.length > 3
                        ? `${staff
                            .slice(0, 3)
                            .map((s) => s.name)
                            .join(", ")} and ${staff.length - 3} more`
                        : staff.map((s) => s.name).join(", ")
                      : p.connected
                        ? "No staff in here"
                        : "Not connected yet"}
                  </small>
                </span>
                {p.connected && (
                  <b title="Players">
                    {n.players} {n.players === 1 ? "player" : "players"}
                  </b>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function ServerRow({ s, n }: { s: GameServer; n: number }) {
  return (
    <li className="play-row">
      <div className="list-grow">
        <strong>{s.isPrivate ? "Private server" : `Server ${n}`}</strong>
        <small>
          {s.total} {s.total === 1 ? "player" : "players"}
        </small>
        {s.staff.length > 0 && (
          <span className="play-staff">
            {s.staff.map((p) => (
              <span key={p.id} title={p.rank ?? ""}>
                <Avatar name={p.name} src={p.avatar} size={22} /> {p.name}
              </span>
            ))}
          </span>
        )}
      </div>
      {!s.isPrivate && (
        <a
          className="btn btn-outline btn-sm"
          href={joinLink(s.placeId, s.id)}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Play size={13} /> Join
        </a>
      )}
    </li>
  );
}

/** Admins say which Roblox game does what, from the group's own list. */
export function PickGames({ workspaceId, onClose }: { workspaceId: string; onClose: () => void }) {
  const q = useGames(workspaceId);
  const loadGames = useServerFn(groupGames);
  const saveFn = useServerFn(saveGame);
  const removeFn = useServerFn(removeGame);
  const client = useQueryClient();
  const group = useQuery({
    queryKey: ["group-games", workspaceId],
    queryFn: () => loadGames({ data: { id: workspaceId } }),
    staleTime: 300000,
  });
  const [link, setLink] = useState("");
  const [linkKind, setLinkKind] = useState<PlaceKind>("main");
  const again = () => void client.invalidateQueries({ queryKey: ["games-now", workspaceId] });
  const save = useMutation({
    mutationFn: (v: { kind: PlaceKind; placeId?: number; link?: string }) =>
      saveFn({ data: { id: workspaceId, ...v } }),
    onSuccess: (r) => {
      toast.success(`${r.name} is saved.`);
      setLink("");
      again();
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (universeId: number) => removeFn({ data: { id: workspaceId, universeId } }),
    onSuccess: again,
    onError: (e) => toast.error(e.message),
  });
  const places = q.data?.places ?? [];
  const options = new Map(
    [...(group.data ?? []), ...places].map((g) => [
      String(g.placeId),
      { value: String(g.placeId), label: g.name },
    ]),
  );
  return (
    <Modal
      open
      onClose={onClose}
      title="Pick your games"
      description={
        group.data?.length
          ? "These are your Roblox group's games. Not in the list? Paste its link below."
          : "Paste the link of each game's Roblox page."
      }
    >
      <div className="form">
        {group.isPending ? (
          <Spinner />
        ) : (
          options.size > 0 &&
          JOBS.map((j) => {
            const now = places.find((p) => p.kind === j.kind);
            return (
              <Field key={j.kind} label={j.label} block>
                <Select
                  label={j.label}
                  value={now ? String(now.placeId) : ""}
                  placeholder="Not picked"
                  disabled={save.isPending}
                  onChange={(v) => save.mutate({ kind: j.kind, placeId: Number(v) })}
                  options={[...options.values()]}
                />
              </Field>
            );
          })
        )}
        <form
          className="play-link"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ kind: linkKind, link });
          }}
        >
          <Field label="Add one by link">
            <input
              value={link}
              maxLength={300}
              placeholder="https://www.roblox.com/games/123456"
              onChange={(e) => setLink(e.target.value)}
            />
          </Field>
          <div className="play-link-row">
            <Select
              label="What it is"
              value={linkKind}
              searchable={false}
              onChange={setLinkKind}
              options={[
                ...JOBS.map((j) => ({ value: j.kind as PlaceKind, label: j.label })),
                { value: "other", label: "Another game" },
              ]}
            />
            <button className="btn btn-light" disabled={!link.trim() || save.isPending}>
              Add
            </button>
          </div>
        </form>
        {places.some((p) => p.kind === "other") && (
          <Field label="Other games" block>
            <ul className="play-others">
              {places
                .filter((p) => p.kind === "other")
                .map((p) => (
                  <li key={p.universeId}>
                    <span className="list-grow">{p.name}</span>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Remove ${p.name}`}
                      onClick={() =>
                        void confirmed(`Remove ${p.name}?`, {
                          body: "If the Mantra script is still in it, it comes back by itself.",
                          confirmLabel: "Remove",
                          danger: true,
                        }).then((ok) => ok && remove.mutate(p.universeId))
                      }
                    >
                      <X size={15} />
                    </button>
                  </li>
                ))}
            </ul>
          </Field>
        )}
      </div>
    </Modal>
  );
}
