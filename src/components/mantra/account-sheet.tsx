import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Ban, KeyRound, RotateCcw, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { asked, confirmed } from "./blocks";
import { Avatar, ErrorNote, Field, Modal, Spinner, timeAgo } from "./ui";
import { Select } from "./controls";
import {
  adminAccount,
  adminDeleteAccount,
  adminModerateAccount,
  type AccountDetail,
} from "@/lib/mantra/accounts.functions";
import { adminSetAccountPlan, adminSetSiteRole } from "@/lib/mantra/admin.functions";
import { getPlanLimits, planLabel } from "@/lib/mantra/site.functions";
import { adminResetPin } from "@/lib/mantra/pin.functions";

const ROLES = [
  { value: "none", label: "No site role" },
  { value: "staff", label: "Staff", hint: "Answers support tickets" },
  { value: "moderator", label: "Moderator", hint: "Reviews flags and moderates accounts" },
  { value: "admin", label: "Admin", hint: "Everything" },
] as const;
const LENGTHS = [
  { value: "1", label: "1 day" },
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "0", label: "Until lifted" },
];
const LOG_LABEL = { warn: "Warned", suspend: "Suspended", restore: "Suspension lifted" } as const;
const TICKET_LABEL: Record<string, string> = {
  open: "Waiting on staff",
  answered: "Replied",
  closed: "Finished",
};

export const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Everything the Mantra team can see and do with one account. */
export function AccountSheet({
  userId,
  myId,
  isAdmin,
  onClose,
}: {
  userId: string | null;
  myId: string | undefined;
  isAdmin: boolean;
  onClose: () => void;
}) {
  const load = useServerFn(adminAccount);
  const q = useQuery({
    queryKey: ["admin", "account", userId],
    queryFn: () => load({ data: { userId: userId! } }),
    enabled: !!userId,
  });
  return (
    <Modal open={!!userId} onClose={onClose} title="Account" wide>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data ? (
        <Spinner />
      ) : (
        <AccountBody key={q.data.id} a={q.data} myId={myId} isAdmin={isAdmin} onClose={onClose} />
      )}
    </Modal>
  );
}

function AccountBody({
  a,
  myId,
  isAdmin,
  onClose,
}: {
  a: AccountDetail;
  myId: string | undefined;
  isAdmin: boolean;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const moderate = useServerFn(adminModerateAccount);
  const remove = useServerFn(adminDeleteAccount);
  const setRole = useServerFn(adminSetSiteRole);
  const setPlan = useServerFn(adminSetAccountPlan);
  const resetPin = useServerFn(adminResetPin);
  const loadPlans = useServerFn(getPlanLimits);
  const plans = useQuery({
    queryKey: ["plan-limits"],
    queryFn: () => loadPlans(),
    enabled: isAdmin,
  });
  const [mode, setMode] = useState<"warn" | "suspend" | null>(null);
  const [reason, setReason] = useState("");
  const [days, setDays] = useState("7");

  const act = useMutation({
    mutationFn: async (v: { run: () => Promise<unknown>; done: string }) => {
      await v.run();
      return v.done;
    },
    onSuccess: (done) => {
      toast.success(done);
      setMode(null);
      setReason("");
      void client.invalidateQueries();
    },
    onError: (e) => toast.error(e.message),
  });
  const mine = a.id === myId;
  const locked = mine || !!a.site_role;
  const planOptions = (plans.data ?? []).map((p) => ({ value: p.plan, label: planLabel(p) }));
  if (!planOptions.some((p) => p.value === a.plan))
    planOptions.push({ value: a.plan, label: a.plan });

  return (
    <div className="acct">
      <div className="acct-head">
        <Avatar name={a.name} src={a.avatar_url} size={56} />
        <div>
          <h3>
            {a.name}
            {mine ? " (you)" : ""}
          </h3>
          <p>
            {[a.email, a.roblox && `Roblox @${a.roblox}`, a.discord && `Discord @${a.discord}`]
              .filter(Boolean)
              .join(", ") || "No linked accounts"}
          </p>
          <p>
            Joined {longDate(a.created_at)}
            {a.last_sign_in_at ? `, last signed in ${timeAgo(a.last_sign_in_at)}` : ""}
          </p>
        </div>
      </div>

      {a.suspension && (
        <div className="acct-status">
          <Ban size={17} />
          <div>
            <strong>
              {a.suspension.until
                ? `Suspended until ${longDate(a.suspension.until)}`
                : "Suspended until lifted"}
            </strong>
            <small>{a.suspension.reason}</small>
          </div>
        </div>
      )}

      {locked ? (
        <p className="field-hint">
          {mine
            ? "You can't warn or suspend your own account."
            : "This person is on the Mantra team. Remove their site role before you moderate them."}
        </p>
      ) : mode ? (
        <form
          className="acct-form"
          onSubmit={(e) => {
            e.preventDefault();
            act.mutate({
              run: () =>
                moderate({
                  data: {
                    userId: a.id,
                    kind: mode,
                    reason: reason.trim(),
                    days: mode === "suspend" && days !== "0" ? Number(days) : null,
                  },
                }),
              done: mode === "warn" ? "Warning sent." : "Account suspended.",
            });
          }}
        >
          {mode === "suspend" && (
            <Field label="How long" block>
              <div className="acct-lengths" role="radiogroup" aria-label="How long">
                {LENGTHS.map((l) => (
                  <button
                    key={l.value}
                    type="button"
                    role="radio"
                    aria-checked={days === l.value}
                    className={days === l.value ? "is-active" : ""}
                    onClick={() => setDays(l.value)}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </Field>
          )}
          <Field label="Reason" hint="They see this, so keep private notes out of it.">
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              minLength={3}
              maxLength={160}
              required
              autoFocus
            />
          </Field>
          <div className="acct-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setMode(null)}>
              Cancel
            </button>
            <button
              className={`btn ${mode === "suspend" ? "btn-danger" : "btn-light"}`}
              disabled={act.isPending || reason.trim().length < 3}
            >
              {mode === "warn" ? "Send warning" : "Suspend account"}
            </button>
          </div>
        </form>
      ) : (
        <div className="acct-actions">
          <button className="btn btn-outline" onClick={() => setMode("warn")}>
            <TriangleAlert size={15} /> Warn
          </button>
          {a.suspension ? (
            <button
              className="btn btn-light"
              disabled={act.isPending}
              onClick={() =>
                void asked(`Lift ${a.name}'s suspension?`, {
                  body: "They can use Mantra again right away. Say why, they'll see it.",
                  confirmLabel: "Lift suspension",
                  input: { placeholder: "Appeal accepted", maxLength: 160, required: true },
                }).then(
                  (why) =>
                    why &&
                    act.mutate({
                      run: () => moderate({ data: { userId: a.id, kind: "restore", reason: why } }),
                      done: "Suspension lifted.",
                    }),
                )
              }
            >
              <RotateCcw size={15} /> Lift suspension
            </button>
          ) : (
            <button className="btn btn-danger" onClick={() => setMode("suspend")}>
              <Ban size={15} /> Suspend
            </button>
          )}
        </div>
      )}

      {isAdmin && (
        <div className="form-row">
          <Field label="Site role" block>
            <Select
              label="Site role"
              value={a.site_role ?? "none"}
              disabled={mine || act.isPending}
              options={[...ROLES]}
              onChange={(v) => {
                if (v === (a.site_role ?? "none")) return;
                void (
                  v === "admin"
                    ? confirmed(`Make ${a.name} an admin?`, {
                        body: "Admins can change every setting on Mantra, including other people's roles.",
                        confirmLabel: "Make admin",
                      })
                    : Promise.resolve(true)
                ).then(
                  (ok) =>
                    ok &&
                    act.mutate({
                      run: () => setRole({ data: { userId: a.id, role: v } }),
                      done: "Role updated.",
                    }),
                );
              }}
            />
          </Field>
          <Field label="Plan" block>
            <Select
              label="Plan"
              value={a.plan}
              disabled={act.isPending}
              options={planOptions}
              onChange={(v) => {
                if (v === a.plan) return;
                const label = planOptions.find((p) => p.value === v)?.label ?? v;
                void confirmed(`Move ${a.name} to ${label}?`, {
                  body: "Every workspace they own switches to this plan, and new ones start on it.",
                  confirmLabel: `Set ${label}`,
                }).then(
                  (ok) =>
                    ok &&
                    act.mutate({
                      run: () => setPlan({ data: { userId: a.id, plan: v } }),
                      done: "Plan updated.",
                    }),
                );
              }}
            />
          </Field>
        </div>
      )}

      <Section
        title="Workspaces"
        count={a.owns.length + a.joined.length}
        none="Not in a workspace."
      >
        {a.owns.map((w) => (
          <li key={w.id}>
            <strong>{w.name}</strong>
            <small>
              Owner, {w.plan.replace(/-/g, " ")} plan{w.suspended_at ? ", suspended" : ""}
            </small>
          </li>
        ))}
        {a.joined.map((w) => (
          <li key={w.id}>
            <strong>{w.name}</strong>
            <small className="cap">{w.role}</small>
          </li>
        ))}
      </Section>
      <Section title="History" count={a.log.length} none="No warnings or suspensions.">
        {a.log.map((e) => (
          <li key={`${e.at}${e.kind}`}>
            <strong>
              {LOG_LABEL[e.kind]}
              {e.kind === "suspend"
                ? e.until
                  ? ` until ${longDate(e.until)}`
                  : " until lifted"
                : ""}
            </strong>
            <small>
              {e.reason} ({e.by_name}, {longDate(e.at)})
            </small>
          </li>
        ))}
      </Section>
      <Section title="Support tickets" count={a.tickets.length} none="No tickets.">
        {a.tickets.map((t) => (
          <li key={t.id}>
            <strong>
              #{t.number} {t.subject}
            </strong>
            <small>
              {TICKET_LABEL[t.status] ?? t.status}, opened {timeAgo(t.created_at)}
            </small>
          </li>
        ))}
      </Section>

      {isAdmin && (
        <div className="acct-foot">
          <button
            className="btn btn-ghost btn-sm"
            disabled={act.isPending}
            onClick={() =>
              void confirmed(`Reset ${a.name}'s PIN?`, {
                body: "Their PIN is removed, so they can log in without it and set a new one.",
                confirmLabel: "Reset PIN",
              }).then(
                (ok) =>
                  ok &&
                  act.mutate({
                    run: () => resetPin({ data: { userId: a.id } }),
                    done: "PIN removed. They can set a new one in Settings.",
                  }),
              )
            }
          >
            <KeyRound size={14} /> Reset PIN
          </button>
          {!locked && (
            <button
              className="btn btn-ghost btn-sm acct-delete"
              disabled={act.isPending}
              onClick={() => {
                const match = a.name === "No name yet" ? (a.email ?? "delete") : a.name;
                void asked(`Delete ${a.name === "No name yet" ? "this account" : a.name}?`, {
                  body: "Their login, tickets and memberships are removed. This can't be undone.",
                  confirmLabel: "Delete account",
                  danger: true,
                  input: { match },
                }).then(
                  (v) =>
                    v !== null &&
                    act.mutate({
                      run: async () => {
                        await remove({ data: { userId: a.id } });
                        onClose();
                      },
                      done: "Account deleted.",
                    }),
                );
              }}
            >
              <Trash2 size={14} /> Delete account
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Section({
  title,
  count,
  none,
  children,
}: {
  title: string;
  count: number;
  none: string;
  children: React.ReactNode;
}) {
  return (
    <section className="acct-section">
      <h4>{title}</h4>
      {count ? <ul>{children}</ul> : <p className="muted">{none}</p>}
    </section>
  );
}
