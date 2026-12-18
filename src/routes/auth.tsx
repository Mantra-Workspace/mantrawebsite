import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import {
  Check,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  RotateCcw,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { canonicalLink, socialMeta } from "@/lib/seo";
import { DiscordIcon, RobloxIcon } from "@/components/mantra/brand";
import { SiteNav } from "@/components/mantra/site-chrome";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { PinInput } from "@/components/mantra/pin-input";
import { signInWith, type Provider } from "@/lib/mantra/oauth";
import { getSetupStatus } from "@/lib/mantra/setup.functions";
import { cancelLogin, getLoginState, submitLoginPin } from "@/lib/mantra/session.functions";

/** Only same-site paths are safe to redirect to after login. */
function safeNext(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return undefined;
  return value;
}

type AuthSearch = {
  next?: string;
  mode?: "login" | "signup";
  step?: "connect" | "pin";
  error?: string;
};

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): AuthSearch => {
    const out: AuthSearch = {};
    const next = safeNext(search["next"]);
    if (next) out.next = next;
    if (search["mode"] === "signup" || search["mode"] === "login") out.mode = search["mode"];
    if (search["step"] === "connect" || search["step"] === "pin") out.step = search["step"];
    if (typeof search["error"] === "string" && search["error"]) out.error = search["error"];
    return out;
  },
  head: () => ({
    links: [canonicalLink("/auth")],
    meta: [
      { title: "Log In or Sign Up | Mantra" },
      {
        name: "description",
        content: "Log in or create your Mantra account with Roblox and Discord.",
      },
      ...socialMeta(
        "Log In or Sign Up | Mantra",
        "Log in or create your Mantra account with Roblox and Discord.",
        "/auth",
      ),
    ],
  }),
  component: Auth,
});

type Mode = "login" | "signup";

const COPY: Record<Mode, { title: string; sub: string }> = {
  login: {
    title: "Welcome Back.",
    sub: "Log in with both your Roblox and Discord accounts.",
  },
  signup: {
    title: "Create Your Account.",
    sub: "Connect your Roblox and Discord accounts. That's your whole sign-up.",
  },
};

const NAMES: Record<Provider, string> = { discord: "Discord", roblox: "Roblox" };
const ICONS: Record<Provider, typeof DiscordIcon> = { discord: DiscordIcon, roblox: RobloxIcon };
/** If the OAuth redirect has not left the page after this long, unlock the buttons. */
const REDIRECT_TIMEOUT_MS = 9000;

function Auth() {
  const { user, ready } = useMantraAuth();
  const { next, mode: modeParam, error: errorParam } = Route.useSearch();
  const navigate = useNavigate();
  const client = useQueryClient();
  const loadSetup = useServerFn(getSetupStatus);
  const loadState = useServerFn(getLoginState);
  const cancel = useServerFn(cancelLogin);
  const setup = useQuery({
    queryKey: ["setup-status"],
    queryFn: () => loadSetup(),
    staleTime: 60000,
  });
  const state = useQuery({
    queryKey: ["login-state"],
    queryFn: () => loadState(),
    staleTime: 0,
  });
  const pending = state.data?.pending ?? null;

  const [mode, setMode] = useState<Mode>(modeParam === "signup" ? "signup" : "login");
  const [busy, setBusy] = useState<Provider | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const tabsRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const tabRefs = useRef<Record<Mode, HTMLButtonElement | null>>({ login: null, signup: null });
  const redirectTimer = useRef<number | null>(null);

  function clearRedirectTimer() {
    if (redirectTimer.current != null) {
      window.clearTimeout(redirectTimer.current);
      redirectTimer.current = null;
    }
  }

  useEffect(() => {
    if (ready && user) navigate({ to: next ?? "/dashboard" });
  }, [ready, user, next, navigate]);

  useEffect(() => {
    setMode(modeParam === "signup" ? "signup" : "login");
  }, [modeParam]);

  // Show an error passed back by the OAuth callback (/auth?error=...).
  useEffect(() => {
    if (errorParam) setError(errorParam);
  }, [errorParam]);

  // Coming back from an OAuth redirect (back button, bfcache) must never leave the
  // buttons stuck on "Redirecting…".
  useEffect(() => {
    const unlock = () => {
      clearRedirectTimer();
      setBusy(null);
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) unlock();
    };
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("popstate", unlock);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("popstate", unlock);
      if (redirectTimer.current != null) window.clearTimeout(redirectTimer.current);
    };
  }, []);

  function placeThumb() {
    const tabsEl = tabsRef.current;
    const thumbEl = thumbRef.current;
    const active = tabRefs.current[mode];
    if (!tabsEl || !thumbEl || !active) return;
    tabsEl.classList.add("is-ready");
    thumbEl.style.width = `${active.offsetWidth}px`;
    thumbEl.style.transform = `translateX(${active.offsetLeft}px)`;
  }
  useLayoutEffect(() => {
    placeThumb();
    window.addEventListener("resize", placeThumb);
    return () => window.removeEventListener("resize", placeThumb);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, pending?.step]);

  function switchMode(target: Mode) {
    if (target === mode) return;
    setError("");
    setMode(target);
    navigate({
      to: "/auth",
      search: {
        ...(next ? { next } : {}),
        ...(target === "signup" ? { mode: "signup" as const } : {}),
      },
      replace: true,
    });
  }

  async function go(p: Provider) {
    if (busy) return;
    setError("");
    setNotice("");
    setBusy(p);
    clearRedirectTimer();
    redirectTimer.current = window.setTimeout(() => {
      redirectTimer.current = null;
      setBusy((b) => (b === p ? null : b));
      setNotice("The redirect is taking too long. Try again.");
    }, REDIRECT_TIMEOUT_MS);
    try {
      await signInWith(p, pending?.next ?? next ?? "/dashboard");
    } catch (e) {
      clearRedirectTimer();
      setError(e instanceof Error ? e.message : "Sign-in failed.");
      setBusy(null);
    }
  }

  async function startOver() {
    await cancel();
    setError("");
    await client.invalidateQueries({ queryKey: ["login-state"] });
    navigate({ to: "/auth", search: next ? { next } : {}, replace: true });
  }

  function keepFocus(event: MouseEvent) {
    event.preventDefault();
  }

  const copy = COPY[mode];
  const doneProvider = pending?.step === "second" ? pending.done : null;
  const step = pending?.step === "pin" ? 3 : doneProvider ? 2 : 1;

  return (
    <>
      <SiteNav />
      <main className={`auth ${mode === "signup" ? "is-signup" : ""}`} id="auth">
        <section className="auth__visual" aria-hidden="true">
          <div className="auth__visual-card">
            <img
              className="auth__visual-img"
              src="/auth-image.webp"
              alt=""
              width={1260}
              height={2235}
              fetchPriority="high"
              decoding="async"
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
          </div>
        </section>

        <section className="auth__panel">
          <div className="auth__form-wrap" id="auth-form">
            {step === 1 && (
              <div className="auth__tabs" role="group" aria-label="Account mode" ref={tabsRef}>
                <span className="auth__tabs-thumb" ref={thumbRef} aria-hidden="true" />
                <button
                  type="button"
                  ref={(el) => {
                    tabRefs.current.login = el;
                  }}
                  aria-pressed={mode === "login"}
                  onClick={() => switchMode("login")}
                >
                  <LogIn size={15} strokeWidth={2} aria-hidden="true" />
                  Log In
                </button>
                <button
                  type="button"
                  ref={(el) => {
                    tabRefs.current.signup = el;
                  }}
                  aria-pressed={mode === "signup"}
                  onClick={() => switchMode("signup")}
                >
                  <UserPlus size={15} strokeWidth={2} aria-hidden="true" />
                  Sign Up
                </button>
              </div>
            )}

            <h1 className="auth__title auth__fade" key={`title-${step}-${mode}`}>
              {step === 3 ? "Enter Your PIN." : step === 2 ? "One More Step." : copy.title}
            </h1>
            <p className="auth__sub auth__fade" key={`sub-${step}-${mode}`}>
              {step === 3
                ? `Hi ${pending?.name ?? "there"}. Your account has a PIN, so enter it to finish.`
                : step === 2 && doneProvider
                  ? `You're signed in to ${NAMES[doneProvider]}. Now connect ${NAMES[doneProvider === "discord" ? "roblox" : "discord"]} so we know both accounts are yours.`
                  : copy.sub}
            </p>

            <ol className="auth-steps" aria-label="Sign-in steps">
              {(["discord", "roblox"] as const).map((p) => {
                const Icon = ICONS[p];
                const done = doneProvider === p || step === 3;
                return (
                  <li key={p} className={done ? "is-done" : ""}>
                    <span className="auth-step-icon">
                      {done ? <Check size={14} strokeWidth={3} /> : <Icon size={14} />}
                    </span>
                    {NAMES[p]}
                  </li>
                );
              })}
              <li className={step === 3 ? "is-current" : "is-optional"}>
                <span className="auth-step-icon">
                  <KeyRound size={13} />
                </span>
                PIN{step === 3 ? "" : " (if you set one)"}
              </li>
            </ol>

            {step === 3 ? (
              <PinStep
                onError={setError}
                onDone={(to) => {
                  window.location.assign(to);
                }}
              />
            ) : (
              <div className="auth__social">
                {(["discord", "roblox"] as const)
                  .filter((p) => p !== doneProvider)
                  .map((p) => {
                    const Icon = ICONS[p];
                    return (
                      <button
                        key={p}
                        className="auth__social-btn"
                        type="button"
                        disabled={!!busy || state.isPending}
                        onClick={() => go(p)}
                      >
                        {busy === p ? (
                          <Loader2 size={16} className="spin" aria-hidden="true" />
                        ) : (
                          <Icon size={16} />
                        )}
                        {busy === p
                          ? "Redirecting…"
                          : step === 2
                            ? `Connect ${NAMES[p]}`
                            : `Continue with ${NAMES[p]}`}
                      </button>
                    );
                  })}
              </div>
            )}

            {error && (
              <p className="auth__error" role="alert" aria-live="polite">
                {error}
              </p>
            )}
            {notice && (
              <p className="auth__notice" role="status" aria-live="polite">
                {notice}
              </p>
            )}

            {step > 1 && (
              <button type="button" className="auth__restart" onClick={() => void startOver()}>
                <RotateCcw size={13} /> Start over with different accounts
              </button>
            )}

            {step === 1 && (setup.data?.open || setup.data?.databaseReady === false) && (
              <Link to="/setup" className="setup-link">
                <ShieldCheck size={16} />
                <span>
                  <strong>Create admin account</strong>
                  <small>Nobody has set up this site yet.</small>
                </span>
              </Link>
            )}

            <p className="auth__fine">
              <Lock size={12} />
              <span>
                You log in on Roblox's and Discord's own pages, so we never see a password. Using
                both keeps every account tied to a real person. By continuing you agree to the{" "}
                <Link to="/terms" onMouseDown={keepFocus}>
                  terms
                </Link>
                .
              </span>
            </p>
          </div>
        </section>
      </main>
    </>
  );
}

function PinStep({
  onError,
  onDone,
}: {
  onError: (m: string) => void;
  onDone: (to: string) => void;
}) {
  const submit = useServerFn(submitLoginPin);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(value: string) {
    if (busy || value.length < 4) return;
    setBusy(true);
    onError("");
    try {
      const r = await submit({ data: { pin: value } });
      onDone(r.next);
    } catch (e) {
      onError(e instanceof Error ? e.message : "That PIN isn't right.");
      setPin("");
      setBusy(false);
    }
  }
  return (
    <form
      className="auth__pin"
      onSubmit={(e) => {
        e.preventDefault();
        void send(pin);
      }}
    >
      <PinInput value={pin} onChange={setPin} label="Your PIN" autoFocus disabled={busy} />
      <button className="auth__submit" type="submit" disabled={busy || pin.length < 4}>
        {busy ? <Loader2 size={16} className="spin" aria-hidden="true" /> : <KeyRound size={16} />}
        {busy ? "Checking…" : "Continue"}
      </button>
      <p className="auth__hint">
        Forgot your PIN? Ask a Mantra admin to reset it for you. Five wrong tries lock PIN entry for
        15 minutes.
      </p>
    </form>
  );
}
