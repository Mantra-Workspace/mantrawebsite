import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { BadgeCheck, ExternalLink, Lock, Search, UserSearch } from "lucide-react";
import { DiscordIcon, RobloxIcon } from "@/components/mantra/brand";
import { Empty, ErrorNote, PageHeader, Spinner, timeAgo } from "@/components/mantra/ui";
import { PunishmentCard } from "@/components/mantra/punishment-card";
import { playerHistory } from "@/lib/mantra/moderation.functions";
import { usePlanFor, useWorkspace } from "@/lib/mantra/hooks";
import { GlassButton, GlassCard } from "@/components/liquid-glass";

// Pro: everything that ever happened to one person, in the game and in Discord, whether or
// not they're in the workspace.

export const Route = createFileRoute("/w/$workspaceId/players")({
  head: () => ({
    meta: [{ title: "Mantra Player history" }, { name: "robots", content: "noindex" }],
  }),
  component: PlayersPage,
});

function PlayersPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const plan = usePlanFor(ws);
  const load = useServerFn(playerHistory);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const q = useQuery({
    queryKey: ["player-history", workspaceId, query],
    queryFn: () => load({ data: { id: workspaceId, query } }),
    enabled: query.length >= 2,
  });
  if (!ws) return null;
  const allowed = ws.my_perms.moderation;
  const pro = !!plan?.player_history;
  const d = q.data;
  const total = d ? d.game.length + d.discord.length : 0;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Moderation"
        title="Player history"
        text="Search any Roblox username, Roblox ID or Discord ID to see every action taken on them, in your game and your Discord server. They don't need to be in your workspace."
      />
      {!allowed ? (
        <div className="note note-info">
          <strong>Not for your rank</strong>
          <span>People with the Moderation cases permission can look up players.</span>
        </div>
      ) : !pro ? (
        <div className="pro-note">
          <strong>
            <Lock size={14} /> Player history is part of Pro.
          </strong>
          <span>Look up anyone who ever played your game or joined your server.</span>
          <GlassButton asChild material="tinted" className="btn btn-light btn-sm"><Link to="/pricing" className="btn btn-light btn-sm">
            See Pro
          </Link></GlassButton>
        </div>
      ) : (
        <>
          <form
            className="player-search"
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(input.trim());
            }}
          >
            <label className="ra-search">
              <Search size={15} />
              <input
                value={input}
                autoFocus
                placeholder="Roblox username, Roblox ID or Discord ID"
                aria-label="Search for a player"
                onChange={(e) => setInput(e.target.value)}
              />
            </label>
            <GlassButton material="tinted" type="submit" className="btn btn-light" disabled={input.trim().length < 2}>
              Search
            </GlassButton>
          </form>
          {!query ? (
            <Empty
              icon={<UserSearch size={22} />}
              title="Look someone up"
              text="Try a Roblox username like builderman, or paste a Discord ID."
            />
          ) : q.error ? (
            <ErrorNote error={q.error} />
          ) : !d ? (
            <Spinner />
          ) : (
            <>
              <GlassCard className="card player-head rounded-[20px]">
                <div className="identity-cards">
                  {(d.player.robloxId || !d.player.discordId) && (
                    <div className="identity">
                      {d.player.robloxAvatar ? (
                        <img className="identity-pic" src={d.player.robloxAvatar} alt="" />
                      ) : (
                        <span className="identity-pic">
                          <RobloxIcon size={20} />
                        </span>
                      )}
                      <span>
                        <small className="identity-kind">
                          <RobloxIcon size={11} /> Roblox
                        </small>
                        <strong>
                          {d.player.robloxName ?? (d.player.robloxId ? "Unknown" : query)}
                        </strong>
                        <small className="muted">
                          {d.player.robloxId
                            ? `ID ${d.player.robloxId}`
                            : "No Roblox account found"}
                        </small>
                      </span>
                    </div>
                  )}
                  {d.player.discordId && (
                    <div className="identity">
                      {d.player.discordAvatar ? (
                        <img className="identity-pic" src={d.player.discordAvatar} alt="" />
                      ) : (
                        <span className="identity-pic is-discord">
                          <DiscordIcon size={20} />
                        </span>
                      )}
                      <span>
                        <small className="identity-kind">
                          <DiscordIcon size={11} /> Discord
                        </small>
                        <strong>
                          {d.player.discordName ? `@${d.player.discordName}` : "Unknown name"}
                        </strong>
                        <small className="muted">ID {d.player.discordId}</small>
                      </span>
                    </div>
                  )}
                  {d.player.verified ? (
                    <span className="chip chip-active">
                      <BadgeCheck size={12} /> Verified, both accounts linked
                    </span>
                  ) : (
                    <span className="chip">Not verified with Mantra</span>
                  )}
                </div>
                <div className="player-counts">
                  <span>
                    <strong>{d.game.length}</strong> in game
                  </span>
                  <span>
                    <strong>{d.discord.length}</strong> in Discord
                  </span>
                  <span>
                    <strong>{d.appeals.length}</strong> appeals
                  </span>
                </div>
                {d.player.robloxId && (
                  <GlassButton asChild material="clear" className="btn btn-outline btn-sm"><a
                    className="btn btn-outline btn-sm"
                    href={`https://www.roblox.com/users/${d.player.robloxId}/profile`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Roblox profile <ExternalLink size={13} />
                  </a></GlassButton>
                )}
              </GlassCard>
              {total === 0 && <p className="muted">Nothing on record for them. A clean history.</p>}
              {d.game.length > 0 && (
                <>
                  <h3 className="section-title">In the game</h3>
                  <div className="punish-list">
                    {d.game.map((log) => (
                      <PunishmentCard
                        key={log.id}
                        workspaceId={workspaceId}
                        log={log}
                        canEdit={false}
                        canReview={false}
                        invalidate={[["player-history", workspaceId]]}
                      />
                    ))}
                  </div>
                </>
              )}
              {d.discord.length > 0 && (
                <>
                  <h3 className="section-title">In Discord</h3>
                  <GlassCard className="card list rounded-[20px]">
                    {d.discord.map((c) => (
                      <div key={c.id} className="list-row list-top">
                        <span className="chip chip-cmd">#{c.number}</span>
                        <div className="list-grow">
                          <strong className="cap">{c.kind.replace("_", " ")}</strong>
                          <small>
                            {c.reason}
                            {c.moderator_name ? `, by ${c.moderator_name}` : ""}
                          </small>
                        </div>
                        <small className="muted">{timeAgo(c.created_at)}</small>
                      </div>
                    ))}
                  </GlassCard>
                </>
              )}
              {d.used.length > 0 && (
                <>
                  <h3 className="section-title">Commands they used as staff</h3>
                  <GlassCard className="card list rounded-[20px]">
                    {d.used.slice(0, 20).map((l) => (
                      <div key={l.id} className="list-row">
                        <code className="adonis-cmd">:{l.command}</code>
                        <div className="list-grow">
                          <small>{l.args || "No arguments"}</small>
                        </div>
                        <small className="muted">{timeAgo(l.created_at)}</small>
                      </div>
                    ))}
                  </GlassCard>
                </>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
