import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { MessageSquare } from "lucide-react";
import { ErrorNote, Field, Spinner, Toggle } from "./ui";
import { QuotaBar, quotaState } from "./mod-kit";
import { activitySummary } from "@/lib/mantra/api.functions";
import { useIsPro, useUpdateWorkspace } from "@/lib/mantra/hooks";
import { formatPoints, POINTS_PER_MESSAGE } from "@/lib/mantra/points";
import type { QuotaMode, WorkspaceSummary } from "@/lib/mantra/types";

const PRESETS = [25, 50, 100, 200];

/** Discord message quota: switch it on, set the weekly goal in messages and see who's there. */
export function DiscordQuota({ ws, admin }: { ws: WorkspaceSummary; admin: boolean }) {
  const mode = ws.quota_mode ?? "game";
  const saved = Math.round((ws.quota_points ?? 0) / POINTS_PER_MESSAGE);
  const [on, setOn] = useState(mode !== "game");
  const [game, setGame] = useState(mode !== "discord");
  const [goal, setGoal] = useState(saved);
  const pro = useIsPro(ws);
  const save = useUpdateWorkspace(ws.id);
  const load = useServerFn(activitySummary);
  const q = useQuery({
    queryKey: ["activity", ws.id, 7],
    queryFn: () => load({ data: { id: ws.id, days: 7 } }),
  });
  const next: QuotaMode = !on ? "game" : game ? "both" : "discord";
  const dirty = next !== mode || goal !== saved;
  const quota = ws.quota_points ?? 0;
  const people = q.data?.people ?? [];

  return (
    <>
      <section className="card">
        <div className="card-head">
          <div>
            <h2>Discord quota</h2>
            <p>
              Count how active staff are in your server. The bot counts messages, never reads them,
              and one message a minute at most, so spam doesn't help.
            </p>
          </div>
          <Toggle
            checked={on}
            disabled={!admin}
            onChange={setOn}
            label="Count Discord messages towards the quota"
          />
        </div>
        <fieldset className="bare" disabled={!admin}>
          {on && (
            <div className="dq-setup">
              <Field
                label="Messages each week"
                hint={`Worth ${formatPoints(goal * POINTS_PER_MESSAGE)} points. 0 means no goal.`}
              >
                <input
                  type="number"
                  min={0}
                  max={30000}
                  value={goal}
                  onChange={(e) =>
                    setGoal(Math.min(30000, Math.max(0, Math.round(Number(e.target.value) || 0))))
                  }
                />
              </Field>
              <div className="quota-preset-row" role="group" aria-label="Quick goals">
                {PRESETS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`quota-preset ${goal === n ? "is-active" : ""}`}
                    onClick={() => setGoal(n)}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <label className="dq-game">
                <span>
                  <strong>Count time in game too</strong>
                  <small>A minute in game is worth the same as one message.</small>
                </span>
                <Toggle
                  checked={game}
                  disabled={!admin}
                  onChange={setGame}
                  label="Count time in game too"
                />
              </label>
            </div>
          )}
          {dirty && (
            <div className="form-actions">
              <button
                type="button"
                className="btn btn-light btn-sm"
                disabled={save.isPending}
                onClick={() =>
                  save.mutate({ quota_mode: next, quota_points: goal * POINTS_PER_MESSAGE })
                }
              >
                {save.isPending ? "Saving…" : "Save quota"}
              </button>
            </div>
          )}
        </fieldset>
      </section>

      {mode !== "game" && (
        <section className="card">
          <div className="card-head">
            <div>
              <h2>This week</h2>
              <p>The last 7 days, most active first.</p>
            </div>
            {quota > 0 && people.length > 0 && (
              <span className="quota-goal-chip">
                <b>
                  {people.filter((p) => p.points >= quota).length} of {people.length}
                </b>{" "}
                met it
              </span>
            )}
          </div>
          {q.error ? (
            <ErrorNote error={q.error} />
          ) : q.isPending ? (
            <Spinner />
          ) : people.length ? (
            <div className="list">
              {people.slice(0, 10).map((p) => {
                const st = quotaState(p.points, quota);
                return (
                  <div key={p.key} className="list-row quota-row">
                    <div className="list-grow">
                      <div className="quota-row-top">
                        <strong>{p.roblox_username}</strong>
                        <span className="quota-row-points">
                          <b>{formatPoints(p.messages)}</b>
                          <small> messages, {formatPoints(p.points)} pts</small>
                        </span>
                      </div>
                      {quota > 0 && <QuotaBar value={p.points} quota={quota} />}
                    </div>
                    {quota > 0 && (
                      <span className={`quota-status ${st.met ? "is-met" : ""}`}>{st.label}</span>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="muted">
              <MessageSquare size={14} /> Nobody has any points yet. They show up a minute or so
              after someone chats.
            </p>
          )}
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <div>
            <h2>Quota commands</h2>
            <p>Check on the quota without leaving Discord.</p>
          </div>
        </div>
        <ul className="dq-commands">
          {(
            [
              ["/quota me", "Your progress this week", false],
              ["/quota set", "Change the goal (Manage Server)", false],
              ["/quota team", "Who has met it and who hasn't", true],
              ["/quota remind", "Ping everyone who's behind (Manage Server)", true],
            ] as const
          ).map(([c, text, isPro]) => (
            <li key={c}>
              <code>{c}</code>
              <span>{text}</span>
              {isPro && !pro && <span className="chip">Pro</span>}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
