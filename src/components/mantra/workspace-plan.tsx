import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bot, Check, Copy, KeyRound, Lightbulb, Lock, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ErrorNote, Field, Modal, timeAgo } from "./ui";
import { Select } from "./controls";
import {
  createApiKey,
  getCustomBot,
  getWorkspacePlan,
  listApiKeys,
  revokeApiKey,
  setCustomBot,
  setInviteCode,
} from "@/lib/mantra/workspace.functions";
import {
  listFeatureRequests,
  PLAN_FEATURES,
  TIER_EXTRAS,
  planLabel,
  submitFeatureRequest,
} from "@/lib/mantra/site.functions";
import type { WorkspaceSummary } from "@/lib/mantra/types";
import { confirmed, asked } from "./blocks";

function Locked({ plan }: { plan: "Pro" | "Ultra" }) {
  return (
    <span className="chip chip-plan">
      <Lock size={11} /> {plan}
    </span>
  );
}

function usePlan(id: string) {
  const load = useServerFn(getWorkspacePlan);
  return useQuery({ queryKey: ["workspace-plan", id], queryFn: () => load({ data: { id } }) });
}

function Meter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <div className="meter">
      <div className="meter-top">
        <span>{label}</span>
        <strong>
          {used.toLocaleString()}
          {limit === null
            ? ", unlimited"
            : limit === 0
              ? ", new joins are off"
              : ` of ${limit.toLocaleString()}`}
        </strong>
      </div>
      <div className={`progress ${pct >= 90 ? "is-full" : ""}`}>
        <i style={{ width: `${limit === null ? 8 : pct}%` }} />
      </div>
    </div>
  );
}

export function PlanSection({ ws }: { ws: WorkspaceSummary }) {
  const q = usePlan(ws.id);
  const d = q.data;
  const l = d?.limits;
  const name = planLabel(l, ws.plan);
  return (
    <section className="card section-card">
      <div className="card-head">
        <div>
          <h2>Your plan: {name}</h2>
          <p>
            {l?.price && l.base_tier !== "free"
              ? `${l.price} a month${l.robux_price ? `, or ${l.robux_price.toLocaleString()} Robux` : ""}. `
              : l?.base_tier === "free"
                ? "Free forever. "
                : ""}
            Here's what it includes and how much of it you're using.
          </p>
        </div>
        <span className="chip chip-plan">{name}</span>
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : d ? (
        <>
          <div className="meters">
            <Meter label="People in this workspace" used={d.members} limit={d.memberLimit} />
            <Meter
              label="API requests today"
              used={d.apiUsedToday}
              limit={l?.api_requests_per_day ?? null}
            />
          </div>
          <div className="plan-features">
            {PLAN_FEATURES.map((f) => {
              const on = !!l?.[f.key];
              return (
                <div key={f.key} className={`plan-feature ${on ? "is-on" : ""}`}>
                  {on ? <Check size={14} /> : <Lock size={13} />}
                  <span>
                    <strong>{f.label}</strong>
                    <small>{f.text}</small>
                  </span>
                </div>
              );
            })}
            {(["pro", "ultra"] as const).flatMap((t) =>
              TIER_EXTRAS[t].map((x) => {
                const on = tier[l?.base_tier ?? "free"] >= tier[t];
                return (
                  <div key={x.label} className={`plan-feature ${on ? "is-on" : ""}`}>
                    {on ? <Check size={14} /> : <Lock size={13} />}
                    <span>
                      <strong>{x.label}</strong>
                      <small>{x.text}</small>
                    </span>
                  </div>
                );
              }),
            )}
          </div>
          <div className="plan-upgrade">
            <span>
              {l?.base_tier === "ultra"
                ? "You have every feature Mantra offers."
                : "Want more room or a locked feature? Compare plans, or ask for a custom one."}
            </span>
            <Link to="/pricing" className="btn btn-outline btn-sm">
              Compare plans
            </Link>
            {l?.base_tier !== "ultra" && (
              <Link to="/support" search={{ topic: "billing" }} className="btn btn-light btn-sm">
                Upgrade
              </Link>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}

export function InviteCodeEditor({ ws }: { ws: WorkspaceSummary }) {
  const q = usePlan(ws.id);
  const allowed = !!q.data?.limits?.custom_invite;
  const set = useServerFn(setInviteCode);
  const client = useQueryClient();
  const [code, setCode] = useState("");
  const run = useMutation({
    mutationFn: () => set({ data: { id: ws.id, code } }),
    onSuccess: (r) => {
      toast.success(`Your invite code is now ${r.code}.`);
      setCode("");
      client.invalidateQueries({ queryKey: ["workspace", ws.id] });
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <form
      className="bind-form"
      onSubmit={(e) => {
        e.preventDefault();
        run.mutate();
      }}
    >
      <input
        aria-label="Custom invite code"
        placeholder={
          allowed ? "Pick your own code, like freshway-staff" : "Custom codes are part of Pro"
        }
        value={code}
        disabled={!allowed}
        pattern="[a-z0-9-]{4,24}"
        onChange={(e) => setCode(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
      />
      <button
        className="btn btn-outline btn-sm"
        disabled={!allowed || code.length < 4 || run.isPending}
      >
        Set code
      </button>
      {!allowed && <Locked plan="Pro" />}
    </form>
  );
}

const endpoints: [string, string, "free" | "pro" | "ultra"][] = [
  ["GET", "/api/v1/workspace", "free"],
  ["GET", "/api/v1/staff", "free"],
  ["GET", "/api/v1/sessions", "free"],
  ["GET", "/api/v1/activity", "pro"],
  ["GET", "/api/v1/cases", "pro"],
  ["POST", "/api/v1/sessions", "pro"],
  ["POST", "/api/v1/activity", "pro"],
  ["POST", "/api/v1/cases", "ultra"],
  ["POST", "/api/v1/announcements", "ultra"],
];
const tier = { free: 0, pro: 1, ultra: 2 } as const;

export function ApiSection({ ws }: { ws: WorkspaceSummary }) {
  const load = useServerFn(listApiKeys);
  const create = useServerFn(createApiKey);
  const revoke = useServerFn(revokeApiKey);
  const client = useQueryClient();
  const plan = usePlan(ws.id);
  const keys = useQuery({
    queryKey: ["api-keys", ws.id],
    queryFn: () => load({ data: { id: ws.id } }),
  });
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const make = useMutation({
    mutationFn: (name: string) => create({ data: { id: ws.id, name } }),
    onSuccess: (r) => {
      setFresh(r.key);
      client.invalidateQueries({ queryKey: ["api-keys", ws.id] });
    },
    onError: (e) => toast.error(e.message),
  });
  const kill = useMutation({
    mutationFn: (keyId: string) => revoke({ data: { id: ws.id, keyId } }),
    onSuccess: () => {
      toast.success("Key revoked.");
      client.invalidateQueries({ queryKey: ["api-keys", ws.id] });
    },
    onError: (e) => toast.error(e.message),
  });
  const p = plan.data?.limits?.base_tier ?? "free";
  return (
    <section className="card section-card" id="api">
      <div className="card-head">
        <div>
          <h2>API</h2>
          <p>
            Use your workspace from your own tools or Roblox games.{" "}
            {plan.data?.limits &&
              `${plan.data.limits.api_requests_per_day.toLocaleString()} requests a day on ${planLabel(plan.data.limits, ws.plan)}.`}
          </p>
        </div>
        <button
          className="btn btn-light btn-sm"
          disabled={make.isPending}
          onClick={() =>
            void asked("Name this key", {
              body: "So you know where it's used later.",
              confirmLabel: "Create key",
              input: { placeholder: "For example: Roblox game", maxLength: 60, required: true },
            }).then((name) => name && make.mutate(name))
          }
        >
          <Plus size={14} /> New key
        </button>
      </div>
      {fresh && (
        <div className="note note-warn">
          <strong>Copy this key now. It won't be shown again.</strong>
          <button
            className="code-copy"
            onClick={async () => {
              await navigator.clipboard.writeText(fresh);
              setCopied(true);
            }}
          >
            <code>{fresh}</code> {copied ? <Check size={14} /> : <Copy size={14} />}
          </button>
        </div>
      )}
      {keys.error ? (
        <ErrorNote error={keys.error} />
      ) : (
        <div className="list">
          {keys.data?.map((k) => (
            <div key={k.id} className={`list-row ${k.revoked_at ? "is-dim" : ""}`}>
              <KeyRound size={16} />
              <div className="list-grow">
                <strong>{k.name}</strong>
                <small>
                  <code>{k.prefix}…</code>, made {timeAgo(k.created_at)}
                  {k.last_used_at ? `, last used ${timeAgo(k.last_used_at)}` : ", never used"}
                </small>
              </div>
              {k.revoked_at ? (
                <span className="chip">Revoked</span>
              ) : (
                <button
                  className="icon-btn bad"
                  aria-label="Revoke key"
                  onClick={() =>
                    void confirmed("Revoke this key?", {
                      body: "Anything using it will stop working straight away.",
                      confirmLabel: "Revoke",
                      danger: true,
                    }).then((ok) => ok && kill.mutate(k.id))
                  }
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          ))}
          {keys.data?.length === 0 && <p className="muted">No keys yet.</p>}
        </div>
      )}
      <div className="endpoint-list">
        {endpoints.map(([m, path, need]) => {
          const ok = tier[p] >= tier[need];
          return (
            <div key={m + path} className={`endpoint ${ok ? "" : "is-locked"}`}>
              <span className={`method method-${m.toLowerCase()}`}>{m}</span>
              <code>{path}</code>
              {!ok && <Locked plan={need === "pro" ? "Pro" : "Ultra"} />}
            </div>
          );
        })}
      </div>
      <p className="field-hint">
        Send the key as <code>Authorization: Bearer mk_live_…</code>. Full details in{" "}
        <Link to="/help" hash="api" className="link">
          the docs
        </Link>
        .
      </p>
    </section>
  );
}

export function CustomBotSection({ ws }: { ws: WorkspaceSummary }) {
  const load = useServerFn(getCustomBot);
  const save = useServerFn(setCustomBot);
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["custom-bot", ws.id],
    queryFn: () => load({ data: { id: ws.id } }),
    refetchInterval: 15000,
  });
  const [open, setOpen] = useState(false);
  const run = useMutation({
    mutationFn: (token: string | null) => save({ data: { id: ws.id, token } }),
    onSuccess: (r) => {
      toast.success(r.name ? `Saved. Starting ${r.name}…` : "Back to the Mantra bot.");
      setOpen(false);
      client.invalidateQueries({ queryKey: ["custom-bot", ws.id] });
    },
  });
  const bot = q.data?.bot;
  const allowed = !!q.data?.allowed;
  return (
    <section className="card section-card">
      <div className="card-head">
        <div>
          <h2>Your own bot {!allowed && <Locked plan="Pro" />}</h2>
          <p>
            Run Mantra under your own bot name and picture. Ultra workspaces can also request custom
            bot features.
          </p>
        </div>
        {bot ? (
          <span
            className={`chip ${bot.status === "online" ? "chip-active" : bot.status === "error" ? "chip-denied" : "chip-pending"}`}
          >
            {bot.status === "online" ? "Online" : bot.status === "error" ? "Problem" : "Starting"}
          </span>
        ) : null}
      </div>
      {bot ? (
        <div className="list-row">
          <Bot size={18} />
          <div className="list-grow">
            <strong>{bot.token_hint ?? "Custom bot"}</strong>
            <small>{bot.status_message ?? `Updated ${timeAgo(bot.updated_at)}`}</small>
          </div>
          <button className="btn btn-outline btn-sm" onClick={() => setOpen(true)}>
            Change
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() =>
              void confirmed("Go back to the Mantra bot?", {
                body: "Your own bot stops running for this workspace.",
                confirmLabel: "Switch back",
              }).then((ok) => ok && run.mutate(null))
            }
          >
            Remove
          </button>
        </div>
      ) : (
        <button
          className="btn btn-outline btn-sm"
          disabled={!allowed}
          onClick={() => setOpen(true)}
        >
          <Bot size={14} /> Use my own bot
        </button>
      )}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Your own bot"
        description="Paste the token from your Discord application's Bot tab."
      >
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            run.mutate(String(new FormData(e.currentTarget).get("token")).trim());
          }}
        >
          <Field
            label="Bot token"
            hint="We check it with Discord, then store it encrypted. Nobody can read it back, including you."
          >
            <input name="token" type="password" required autoComplete="off" minLength={50} />
          </Field>
          <p className="field-hint">
            In the Developer Portal, turn on Server Members Intent for this bot and invite it with
            the same permissions as the Mantra bot. Then run /setup with your workspace code.
          </p>
          {run.error && <ErrorNote error={run.error} />}
          <div className="form-actions">
            <button className="btn btn-light" disabled={run.isPending}>
              {run.isPending ? "Checking with Discord…" : "Save token"}
            </button>
          </div>
        </form>
      </Modal>
    </section>
  );
}

const requestStatus = {
  submitted: ["Waiting for review", "chip-pending"],
  approved: ["Approved", "chip-active"],
  declined: ["Declined", "chip-denied"],
  building: ["Being built", "chip-shift"],
  shipped: ["Live", "chip-active"],
} as const;

export function FeatureRequestsSection({ ws }: { ws: WorkspaceSummary }) {
  const load = useServerFn(listFeatureRequests);
  const submit = useServerFn(submitFeatureRequest);
  const client = useQueryClient();
  const plan = usePlan(ws.id);
  const allowed = !!plan.data?.limits?.feature_requests;
  const q = useQuery({
    queryKey: ["feature-requests", ws.id],
    queryFn: () => load({ data: { workspaceId: ws.id } }),
  });
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"website" | "bot">("website");
  const run = useMutation({
    mutationFn: (v: { title: string; details: string }) =>
      submit({ data: { workspaceId: ws.id, kind, ...v } }),
    onSuccess: () => {
      toast.success("Sent. We'll update you here.");
      setOpen(false);
      client.invalidateQueries({ queryKey: ["feature-requests", ws.id] });
    },
  });
  return (
    <section className="card section-card">
      <div className="card-head">
        <div>
          <h2>Feature requests {!allowed && <Locked plan="Ultra" />}</h2>
          <p>
            Ask for something built just for your workspace, on the website or the bot. Approved
            requests get built for you.
          </p>
        </div>
        <button className="btn btn-light btn-sm" disabled={!allowed} onClick={() => setOpen(true)}>
          <Lightbulb size={14} /> Request a feature
        </button>
      </div>
      <div className="list">
        {q.data?.map((r) => (
          <div key={r.id} className="list-row list-top">
            <div className="list-grow">
              <strong>
                #{r.number} {r.title}
              </strong>
              <small>
                {r.kind === "bot" ? "Bot" : "Website"}, {timeAgo(r.created_at)}
                {r.admin_note ? `, ${r.admin_note}` : ""}
              </small>
            </div>
            <span className={`chip ${requestStatus[r.status][1]}`}>
              {requestStatus[r.status][0]}
            </span>
          </div>
        ))}
        {q.data?.length === 0 && <p className="muted">No requests yet.</p>}
      </div>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        pill={
          <>
            <Lightbulb size={16} /> Request
          </>
        }
        title="Request a feature"
        description="Tell us what your workspace needs. Approved requests get built for you."
      >
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            run.mutate({ title: String(f.get("title")), details: String(f.get("details")) });
          }}
        >
          <Field label="Where" block>
            <Select
              label="Where"
              value={kind}
              onChange={setKind}
              options={[
                { value: "website", label: "The website" },
                { value: "bot", label: "The bot" },
              ]}
            />
          </Field>
          <Field label="What do you want?">
            <input
              name="title"
              required
              minLength={3}
              maxLength={120}
              placeholder="Auto-promote after 10 hours"
            />
          </Field>
          <Field label="Details">
            <textarea name="details" rows={5} required minLength={10} maxLength={4000} />
          </Field>
          {run.error && <ErrorNote error={run.error} />}
          <div className="form-actions">
            <button className="btn btn-light" disabled={run.isPending}>
              Send request
            </button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
