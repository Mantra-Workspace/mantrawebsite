import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";
import { getMe } from "@/lib/mantra/admin.functions";
import {
  findForTeam,
  listRankedTeam,
  setSiteRank,
  type RankedPerson,
} from "@/lib/mantra/ranks.functions";
import {
  canChangeRank,
  rankNames,
  SITE_RANKS,
  siteCan,
  siteRankInfo,
  type SiteCan,
  type SiteRank,
} from "@/lib/mantra/site-ranks";
import { useMantraAuth } from "./auth-context";
import { Checkbox, confirmed } from "./blocks";
import { Avatar, Empty, ErrorNote, Modal, Spinner } from "./ui";

/** The signed-in person's ranks on the Mantra team. The server checks everything again. */
export function useSiteRanks() {
  const { user } = useMantraAuth();
  const load = useServerFn(getMe);
  const q = useQuery({
    queryKey: ["me", user?.id],
    queryFn: () => load(),
    enabled: !!user,
    staleTime: 300000,
  });
  const ranks = q.data?.siteRanks ?? [];
  return { ranks, myId: q.data?.userId, can: (what: SiteCan) => siteCan(ranks, what) };
}

type Person = Pick<RankedPerson, "id" | "name" | "ranks">;

/** Gives or takes one rank, asking first when it matters. */
function useChangeRank() {
  const { ranks: mine, myId } = useSiteRanks();
  const save = useServerFn(setSiteRank);
  const client = useQueryClient();
  const run = useMutation({
    mutationFn: (v: { person: Person; rank: SiteRank; on: boolean }) =>
      save({ data: { userId: v.person.id, rank: v.rank, on: v.on } }),
    onSuccess: (_r, v) =>
      toast.success(
        v.on
          ? `${v.person.name} is now ${siteRankInfo(v.rank).label}.`
          : `${v.person.name} is no longer ${siteRankInfo(v.rank).label}.`,
      ),
    onError: (e) => toast.error(e.message),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["ranked-team"] }),
        client.invalidateQueries({ queryKey: ["admin"] }),
      ]),
  });
  const may = (person: Person, rank: SiteRank) =>
    person.id !== myId && canChangeRank(mine, person.ranks, rank);
  const change = async (person: Person, rank: SiteRank, on: boolean) => {
    const { label } = siteRankInfo(rank);
    const ok =
      on && rank === "admin"
        ? await confirmed(`Make ${person.name} an admin?`, {
            body: "Admins can change every setting on Mantra, including other people's ranks.",
            confirmLabel: "Make admin",
          })
        : on
          ? true
          : await confirmed(`Take ${label} away from ${person.name}?`, {
              body:
                person.ranks.length === 1
                  ? "It's their only rank, so they leave the team and lose the portals right away. Their account stays."
                  : `They keep ${rankNames(person.ranks.filter((r) => r !== rank))}.`,
              confirmLabel: "Take it away",
              danger: true,
            });
    if (ok) run.mutate({ person, rank, on });
  };
  return { may, change, busy: run.isPending };
}

/** Every rank with a tick box, for one person. */
export function PersonRanks({ person, hints = false }: { person: Person; hints?: boolean }) {
  const { may, change, busy } = useChangeRank();
  return (
    <div className="rank-boxes" role="group" aria-label={`Ranks for ${person.name}`}>
      {SITE_RANKS.map((r) => (
        <Checkbox
          key={r.key}
          checked={person.ranks.includes(r.key)}
          disabled={busy || !may(person, r.key)}
          onChange={(on) => void change(person, r.key, on)}
          label={r.label}
          hint={hints ? r.text : undefined}
        />
      ))}
    </div>
  );
}

/** Search people and add as many as you like to one rank. */
function AddPeople({ rank, team }: { rank: SiteRank; team: RankedPerson[] }) {
  const find = useServerFn(findForTeam);
  const { may, change, busy } = useChangeRank();
  const [search, setSearch] = useState("");
  const [asked, setAsked] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setAsked(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);
  const found = useQuery({
    queryKey: ["ranked-team", "find", asked],
    queryFn: () => find({ data: { search: asked } }),
    enabled: asked.length >= 2,
    placeholderData: (previous) => previous,
  });
  // Before a search: people already on the team, the likeliest to get another rank.
  const list = asked.length >= 2 ? found.data : team;
  return (
    <div className="rank-add">
      <label className="search">
        <Search size={15} />
        <input
          value={search}
          maxLength={40}
          autoFocus
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search a name or Roblox username…"
          aria-label="Search people to add"
        />
      </label>
      {asked.length >= 2 && found.error ? (
        <ErrorNote error={found.error} />
      ) : !list ? (
        <Spinner />
      ) : !list.length ? (
        <Empty title="Nobody found" text="They need to log in to Mantra once first." />
      ) : (
        <div className="rank-found">
          {list.map((p) => {
            const has = p.ranks.includes(rank);
            return (
              <div key={p.id} className="rank-person">
                <Avatar name={p.name} src={p.avatar_url} size={34} />
                <span className="list-grow">
                  <strong>{p.name}</strong>
                  <small>
                    {p.ranks.length
                      ? rankNames(p.ranks)
                      : p.roblox
                        ? `@${p.roblox}`
                        : "Not on the team"}
                  </small>
                </span>
                {has ? (
                  <span className="rank-has">
                    <Check size={14} strokeWidth={3} /> Added
                  </span>
                ) : (
                  may(p, rank) && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={busy}
                      aria-label={`Add ${p.name}`}
                      onClick={() => void change(p, rank, true)}
                    >
                      Add
                    </button>
                  )
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const TEAMS = [
  { role: "staff", label: "Staff" },
  { role: "moderator", label: "Moderation" },
  { role: "admin", label: "Admins" },
] as const;

/** Every rank, what it can do and everyone who has it. */
export function TeamRanksTab() {
  const { ranks: mine } = useSiteRanks();
  const load = useServerFn(listRankedTeam);
  const { may, change, busy } = useChangeRank();
  const team = useQuery({ queryKey: ["ranked-team"], queryFn: () => load() });
  const [adding, setAdding] = useState<SiteRank | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const people = team.data ?? [];
  const open = people.find((p) => p.id === openId);
  // Leads see the teams they lead; admins see everyone.
  const teams = TEAMS.filter(
    (t) =>
      mine.includes("admin") ||
      mine.some((r) => siteRankInfo(r).role === t.role && siteCan([r], "ranks")),
  );
  // A made-up person without ranks, to see which ranks the viewer can add people to.
  const canAdd = (rank: SiteRank) => may({ id: "", name: "", ranks: [] }, rank);
  if (team.error) return <ErrorNote error={team.error} />;
  if (!team.data) return <Spinner />;
  return (
    <div className="page-wide team-ranks">
      {teams.map((t) => (
        <section key={t.role} className="card rank-team">
          <h2>{t.label}</h2>
          {SITE_RANKS.filter((r) => r.role === t.role)
            .reverse()
            .map((r) => {
              const has = people.filter((p) => p.ranks.includes(r.key));
              return (
                <div key={r.key} className="rank-row">
                  <div>
                    <strong>
                      {r.label} <span className="muted">{has.length}</span>
                    </strong>
                    <small>{r.text}</small>
                  </div>
                  <div className="rank-people">
                    {has.map((p) => (
                      <span key={p.id} className="rank-chip">
                        <button
                          type="button"
                          onClick={() => setOpenId(p.id)}
                          title="See all their ranks"
                        >
                          <Avatar name={p.name} src={p.avatar_url} size={24} />
                          {p.name}
                          {p.ranks.length > 1 && <small>+{p.ranks.length - 1}</small>}
                        </button>
                        {may(p, r.key) && (
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={`Take ${r.label} away from ${p.name}`}
                            onClick={() => void change(p, r.key, false)}
                          >
                            <X size={13} />
                          </button>
                        )}
                      </span>
                    ))}
                    {canAdd(r.key) ? (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        aria-label={`Add people to ${r.label}`}
                        onClick={() => setAdding(r.key)}
                      >
                        <Plus size={14} /> Add people
                      </button>
                    ) : (
                      !has.length && <span className="muted">Nobody yet</span>
                    )}
                  </div>
                </div>
              );
            })}
        </section>
      ))}
      <Modal
        open={!!adding}
        onClose={() => setAdding(null)}
        title={adding ? `Add people to ${siteRankInfo(adding).label}` : ""}
        description="Add as many as you like. They keep the ranks they already have."
      >
        {adding && <AddPeople key={adding} rank={adding} team={people} />}
      </Modal>
      <Modal
        open={!!open}
        onClose={() => setOpenId(null)}
        title={open ? open.name : ""}
        description="Tick every rank they should have. They can do everything their ranks allow together."
      >
        {open && <PersonRanks person={open} hints />}
      </Modal>
    </div>
  );
}
