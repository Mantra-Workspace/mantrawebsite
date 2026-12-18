import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import {
  Bell,
  BellOff,
  FileText,
  KeyRound,
  LifeBuoy,
  LogOut,
  Monitor,
  Moon,
  Sun,
} from "lucide-react";
import { toast } from "sonner";
import { SiteNav } from "@/components/mantra/site-chrome";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { LinkedAvatar, useDisplayName } from "@/components/mantra/user-menu";
import { VerificationPanel } from "@/components/mantra/verification-panel";
import { TermsSheet } from "@/components/mantra/terms-sheet";
import { Checkbox, confirmed } from "@/components/mantra/blocks";
import { ErrorNote, Spinner } from "@/components/mantra/ui";
import {
  getAccountSettings,
  saveNotificationPrefs,
  type NotificationPrefs,
} from "@/lib/mantra/platform.functions";
import { disablePush, enablePush, pushState, type PushState } from "@/lib/mantra/push";
import { signOut } from "@/lib/mantra/oauth";
import { PinInput } from "@/components/mantra/pin-input";
import { getPinStatus, removeAccountPin, setAccountPin } from "@/lib/mantra/pin.functions";
import { useTheme, type ThemeChoice } from "@/lib/mantra/theme";
import { socialMeta } from "@/lib/seo";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings | Mantra" },
      { name: "robots", content: "noindex" },
      ...socialMeta("Settings | Mantra", "Your Mantra account settings."),
    ],
  }),
  component: SettingsPage,
});

const fmt = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

function SettingsPage() {
  const { user, ready } = useMantraAuth();
  const navigate = useNavigate();
  const { name } = useDisplayName();
  const load = useServerFn(getAccountSettings);
  const q = useQuery({ queryKey: ["account-settings"], queryFn: () => load(), enabled: !!user });
  const [terms, setTerms] = useState(false);
  useEffect(() => {
    if (ready && !user) navigate({ to: "/auth", search: { next: "/settings" } });
  }, [ready, user, navigate]);
  const handle = String(user?.user_metadata?.["preferred_username"] ?? name);

  return (
    <div className="dash">
      <SiteNav />
      <main className="dash-main settings-page">
        <header className="page-header">
          <div>
            <span className="eyebrow">Your account</span>
            <h1>Settings</h1>
            <p>
              How you sign in, how Mantra looks, what you hear about, and the terms you agreed to.
            </p>
          </div>
        </header>

        {q.error ? (
          <ErrorNote error={q.error} />
        ) : !q.data ? (
          <Spinner />
        ) : (
          <>
            <section className="card profile-block">
              <LinkedAvatar name={name} size={72} />
              <div className="list-grow">
                <h2>{name}</h2>
                <p>
                  @{handle}
                  {q.data.email ? ` · ${q.data.email}` : ""}
                </p>
                <small>
                  Your name and picture come from Discord and Roblox. Change them there and they
                  update here next time you sign in.
                </small>
              </div>
            </section>

            <section className="settings-group">
              <h2 className="settings-title">Linked accounts</h2>
              <VerificationPanel />
            </section>

            <Appearance />

            <PinSettings />

            <Notifications prefs={q.data.prefs} />

            <section className="settings-group">
              <h2 className="settings-title">Terms</h2>
              <div className="card settings-rows">
                <button type="button" className="settings-row" onClick={() => setTerms(true)}>
                  <FileText size={18} />
                  <span className="list-grow">
                    <strong>What you agreed to</strong>
                    <small>
                      {q.data.termsAcceptedAt
                        ? `Agreed ${fmt(q.data.termsAcceptedAt)}`
                        : "Not agreed yet"}
                    </small>
                  </span>
                </button>
                <Link to="/terms" className="settings-row">
                  <FileText size={18} />
                  <span className="list-grow">
                    <strong>Terms of Service</strong>
                    <small>The full version</small>
                  </span>
                </Link>
                <Link to="/privacy" className="settings-row">
                  <FileText size={18} />
                  <span className="list-grow">
                    <strong>Privacy Policy</strong>
                    <small>What we keep and why</small>
                  </span>
                </Link>
              </div>
            </section>

            <section className="settings-group">
              <h2 className="settings-title">Account</h2>
              <div className="card settings-rows">
                <Link to="/support" className="settings-row">
                  <LifeBuoy size={18} />
                  <span className="list-grow">
                    <strong>Delete my account</strong>
                    <small>Ask Support Central and we remove everything linked to you</small>
                  </span>
                </Link>
                <button
                  type="button"
                  className="settings-row is-danger"
                  onClick={() =>
                    void confirmed("Sign out?", { confirmLabel: "Sign out" }).then((ok) => {
                      if (ok) void signOut();
                    })
                  }
                >
                  <LogOut size={18} />
                  <span className="list-grow">
                    <strong>Sign out</strong>
                    <small>On this device</small>
                  </span>
                </button>
              </div>
            </section>
          </>
        )}
      </main>
      {terms && (
        <TermsSheet agreedAt={q.data?.termsAcceptedAt ?? null} onClose={() => setTerms(false)} />
      )}
    </div>
  );
}

const PREF_LABELS: { key: keyof NotificationPrefs; label: string; hint: string }[] = [
  {
    key: "announcements",
    label: "Workspace announcements",
    hint: "When a manager posts an update",
  },
  {
    key: "workspace",
    label: "Your staff record",
    hint: "Leave decisions, promotions, warnings and picture reviews",
  },
  { key: "support", label: "Support replies", hint: "When the Mantra team answers your ticket" },
  { key: "mantra", label: "News from Mantra", hint: "Updates and notices from the Mantra team" },
];

function Notifications({ prefs }: { prefs: NotificationPrefs }) {
  const save = useServerFn(saveNotificationPrefs);
  const client = useQueryClient();
  const [value, setValue] = useState(prefs);
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void pushState().then(setState);
  }, []);
  const m = useMutation({
    mutationFn: (v: NotificationPrefs) => save({ data: v }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["account-settings"] }),
    onError: (e) => toast.error(e.message),
  });
  const set = (key: keyof NotificationPrefs, v: boolean) => {
    const next = { ...value, [key]: v };
    setValue(next);
    m.mutate(next);
  };

  const toggle = async () => {
    setBusy(true);
    try {
      if (state === "on") {
        await disablePush();
        toast.success("Notifications are off on this device.");
      } else {
        await enablePush();
        toast.success("Notifications are on. A test one is on its way.");
      }
      setState(await pushState());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  };

  const status: Record<PushState, string> = {
    on: "On for this device. Everything below also lands in your inbox.",
    off: "Get a notification on this phone or computer, even when Mantra is closed.",
    blocked: "Your browser is blocking notifications for Mantra. Allow them in its site settings.",
    unsupported: "This browser can't show notifications. Your inbox still gets everything.",
    "needs-install":
      "On iPhone and iPad, tap Share then Add to Home Screen, open Mantra from there, and turn this on.",
  };

  return (
    <section className="settings-group">
      <h2 className="settings-title">Notifications</h2>
      <div className="card push-block">
        <span className={`push-icon ${state === "on" ? "is-on" : ""}`}>
          {state === "on" ? <Bell size={22} /> : <BellOff size={22} />}
        </span>
        <div className="list-grow">
          <strong>Phone and desktop notifications</strong>
          <p>{state ? status[state] : "Checking this device…"}</p>
        </div>
        {(state === "on" || state === "off") && (
          <button
            type="button"
            className={`btn ${state === "on" ? "btn-outline" : "btn-light"}`}
            disabled={busy}
            onClick={toggle}
          >
            {busy ? "One moment…" : state === "on" ? "Turn off" : "Turn on"}
          </button>
        )}
      </div>
      <div className="card pref-list">
        <p className="muted">What to notify you about</p>
        {PREF_LABELS.map((p) => (
          <Checkbox
            key={p.key}
            checked={value[p.key]}
            onChange={(v) => set(p.key, v)}
            label={p.label}
            hint={p.hint}
          />
        ))}
      </div>
    </section>
  );
}

const THEMES: { value: ThemeChoice; label: string; text: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", text: "Always light", icon: Sun },
  { value: "dark", label: "Dark", text: "Always dark", icon: Moon },
  { value: "auto", label: "Auto", text: "Follows your device", icon: Monitor },
];

function Appearance() {
  const theme = useTheme();
  return (
    <section className="settings-group">
      <h2 className="settings-title">Appearance</h2>
      <div className="card theme-picker" role="radiogroup" aria-label="Theme">
        {THEMES.map((t) => (
          <button
            key={t.value}
            type="button"
            role="radio"
            aria-checked={theme.choice === t.value}
            className={`theme-option ${theme.choice === t.value ? "is-active" : ""}`}
            onClick={() => theme.set(t.value)}
          >
            <span className={`theme-swatch theme-swatch-${t.value}`} aria-hidden="true">
              <t.icon size={16} />
            </span>
            <strong>{t.label}</strong>
            <small>{t.text}</small>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Optional sign-in PIN for workspace owners and the Mantra team. */
function PinSettings() {
  const load = useServerFn(getPinStatus);
  const save = useServerFn(setAccountPin);
  const drop = useServerFn(removeAccountPin);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["pin-status"], queryFn: () => load() });
  const [editing, setEditing] = useState<"set" | "remove" | null>(null);
  const [current, setCurrent] = useState("");
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const reset = () => {
    setEditing(null);
    setCurrent("");
    setPin("");
    setConfirm("");
  };
  const done = (msg: string) => {
    toast.success(msg);
    reset();
    void client.invalidateQueries({ queryKey: ["pin-status"] });
  };
  const setM = useMutation({
    mutationFn: () => save({ data: { pin, ...(q.data?.hasPin ? { current } : {}) } }),
    onSuccess: () => done("PIN saved. You'll enter it every time you log in."),
    onError: (e) => toast.error(e.message),
  });
  const removeM = useMutation({
    mutationFn: () => drop({ data: { current } }),
    onSuccess: () => done("PIN removed."),
    onError: (e) => toast.error(e.message),
  });
  if (q.error) return null;
  if (!q.data) return null;
  const s = q.data;
  const who = s.siteRole
    ? `As Mantra ${s.siteRole}${s.owner ? " and a workspace owner" : ""}`
    : "As a workspace owner";
  return (
    <section className="settings-group">
      <h2 className="settings-title">Sign-in PIN</h2>
      <div className="card pin-card">
        <div className="pin-head">
          <span className={`push-icon ${s.hasPin ? "is-on" : ""}`}>
            <KeyRound size={22} />
          </span>
          <div className="list-grow">
            <strong>{s.hasPin ? "PIN is on" : "PIN is off"}</strong>
            <p>
              {s.eligible
                ? `${who}, you can add a PIN. After logging in with Roblox and Discord you'll also type it, so someone who gets into those accounts still can't open yours. It's optional.`
                : "PINs are for workspace owners and the Mantra team. Create a workspace to use one."}
            </p>
          </div>
          {s.eligible && !editing && (
            <div className="row-actions">
              {s.hasPin && (
                <button className="btn btn-ghost btn-sm" onClick={() => setEditing("remove")}>
                  Remove
                </button>
              )}
              <button className="btn btn-light btn-sm" onClick={() => setEditing("set")}>
                {s.hasPin ? "Change PIN" : "Add a PIN"}
              </button>
            </div>
          )}
        </div>
        {editing && (
          <form
            className="pin-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (editing === "remove") return removeM.mutate();
              if (pin !== confirm) return toast.error("The two new PINs don't match.");
              setM.mutate();
            }}
          >
            {s.hasPin && (
              <div className="pin-field">
                <span>Current PIN</span>
                <PinInput value={current} onChange={setCurrent} label="Current PIN" autoFocus />
              </div>
            )}
            {editing === "set" && (
              <>
                <div className="pin-field">
                  <span>New PIN</span>
                  <PinInput value={pin} onChange={setPin} label="New PIN" autoFocus={!s.hasPin} />
                </div>
                <div className="pin-field">
                  <span>Type it again</span>
                  <PinInput value={confirm} onChange={setConfirm} label="Confirm new PIN" />
                </div>
                <small className="muted">
                  Avoid easy ones like 1234 or 0000. Five wrong tries lock PIN entry for 15 minutes.
                </small>
              </>
            )}
            <div className="form-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={reset}>
                Cancel
              </button>
              <button
                className={`btn btn-sm ${editing === "remove" ? "btn-danger" : "btn-light"}`}
                disabled={
                  setM.isPending ||
                  removeM.isPending ||
                  (s.hasPin && current.length < 4) ||
                  (editing === "set" && (pin.length < 4 || confirm.length < 4))
                }
              >
                {editing === "remove" ? "Remove PIN" : "Save PIN"}
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
