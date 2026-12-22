import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { getMe } from "@/lib/mantra/admin.functions";
import {
  findForTeam,
  listRankedTeam,
  setSiteRank,
  type RankedPerson,
} from "@/lib/mantra/ranks.functions";
import {
  canSetRank,
  ranksToGive,
  SITE_RANKS,
  siteCan,
  siteRankInfo,
  type SiteCan,
  type SiteRank,
} from "@/lib/mantra/site-ranks";
import { useMantraAuth } from "./auth-context";
import { confirmed } from "./blocks";
import { Select } from "./controls";
import { Avatar, ErrorNote, Spinner } from "./ui";

/** The signed-in person's rank on the Mantra team. The server checks everything again. */
export function useSiteRank() {
  const { user } = useMantraAuth();
  const load = useServerFn(getMe);
  const q = useQuery({
    queryKey: ["me", user?.id],
    queryFn: () => load(),
    enabled: !!user,
    staleTime: 300000,
  });
  const rank = q.data?.siteRank ?? null;
  return { rank, myId: q.data?.userId, can: (what: SiteCan) => siteCan(rank, what) };
}

/** Picks a rank for someone. Shows only ranks the viewer may give. */
export function RankSelect({
  person,
  size = "sm",
}: {
  person: { id: string; name: string; rank: SiteRank | null };
  size?: "sm" | "md";
}) {
  const { rank: mine, myId } = useSiteRank();
  const save = useServerFn(setSiteRank);
  const client = useQueryClient();
  const run = useMutation({
    mutationFn: (rank: SiteRank | null) => save({ data: { userId: person.id, rank } }),
    onSuccess: (_r, rank) => {
      toast.success(
        rank ? `${person.name} is now ${siteRankInfo(rank).label}.` : `${person.name} was removed.`,
      );
      void client.invalidateQueries({ queryKey: ["ranked-team"] });
      void client.invalidateQueries({ queryKey: ["admin"] });
    },
    onError: (e) => toast.error(e.message),
  });
  if (person.id === myId || !canSetRank(mine, person.rank, null))
    return (
      <span className="chip">
        {person.rank ? siteRankInfo(person.rank).label : "Not on the team"}
      </span>
    );
  const pick = async (v: string) => {
    const next = v === "none" ? null : (v as SiteRank);
    if (next === person.rank) return;
    const ok =
      next === "admin"
        ? await confirmed(`Make ${person.name} an admin?`, {
            body: "Admins can change every setting on Mantra, including other people's ranks.",
            confirmLabel: "Make admin",
          })
        : next === null
          ? await confirmed(`Remove ${person.name} from the team?`, {
              body: "They lose access to the portals right away. Their account stays.",
              confirmLabel: "Remove",
              danger: true,
            })
          : true;
    if (ok) run.mutate(next);
  };
  const give = ranksToGive(mine);
  return (
    <Select
      {...(size === "sm" ? { size: "sm" as const } : {})}
      label={`Rank for ${person.name}`}
      value={person.rank ?? "none"}
      disabled={run.isPending}
      onChange={(v: string) => void pick(v)}
      options={[
        { value: "none", label: "Not on the team" },
        ...SITE_RANKS.filter((r) => give.includes(r.key)).map((r) => ({
          value: r.key as string,
          label: r.label,
          hint: r.text,
        })),
      ]}
    />
  );
}

function Person({ p }: { p: RankedPerson }) {
  return (
    <div className="rank-person">
      <Avatar name={p.name} src={p.avatar_url} size={32} />
      <span className="list-grow">
        <strong>{p.name}</strong>
        {p.roblox && <small>@{p.roblox}</small>}
      </span>
      <div className="rank-pick">
        <RankSelect person={p} />
      </div>
    </div>
  );
}

const TEAMS = [
  { role: "staff", label: "Staff" },
  { role: "moderator", label: "Moderation" },
  { role: "admin", label: "Admins" },
] as const;

/** Who is on the Mantra team, what each rank can do, and a search to add someone. */
export function TeamRanksTab() {
  const { rank: mine } = useSiteRank();
  const load = useServerFn(listRankedTeam);
  const find = useServerFn(findForTeam);
  const team = useQuery({ queryKey: ["ranked-team"], queryFn: () => load() });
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
  });
  const people = team.data ?? [];
  // Leads see their own team; admins see everyone.
  const teams = TEAMS.filter(
    (t) => mine === "admin" || (mine && siteRankInfo(mine).role === t.role),
  );
  return (
    <div className="page-wide team-ranks">
      <section className="card rank-add">
        <h2>Add someone</h2>
        <label className="search">
          <Search size={15} />
          <input
            value={search}
            maxLength={40}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search a name or Roblox username…"
            aria-label="Search people to add"
          />
        </label>
        {asked.length >= 2 &&
          (found.error ? (
            <ErrorNote error={found.error} />
          ) : !found.data ? (
            <Spinner />
          ) : found.data.length ? (
            <div>
              {found.data.map((p) => (
                <Person key={p.id} p={p} />
              ))}
            </div>
          ) : (
            <p className="muted">Nobody found. They need to log in to Mantra once first.</p>
          ))}
      </section>
      {team.error ? (
        <ErrorNote error={team.error} />
      ) : !team.data ? (
        <Spinner />
      ) : (
        teams.map((t) => (
          <section key={t.role} className="card rank-team">
            <h2>{t.label}</h2>
            {SITE_RANKS.filter((r) => r.role === t.role)
              .reverse()
              .map((r) => {
                const has = people.filter((p) => p.rank === r.key);
                return (
                  <div key={r.key} className="rank-row">
                    <div>
                      <strong>{r.label}</strong>
                      <small>{r.text}</small>
                    </div>
                    <div>
                      {has.length ? (
                        has.map((p) => <Person key={p.id} p={p} />)
                      ) : (
                        <p className="muted">Nobody yet</p>
                      )}
                    </div>
                  </div>
                );
              })}
          </section>
        ))
      )}
    </div>
  );
}
