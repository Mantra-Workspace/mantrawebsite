import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import {
  Eye,
  EyeOff,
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
import { NamePill, PinSheet } from "@/components/mantra/pin-input";
import { getPinStatus, verifyMyPin } from "@/lib/mantra/pin.functions";
import { supabase } from "@/integrations/supabase/client";
import { signInWith, type Provider } from "@/lib/mantra/oauth";
import { getSetupStatus } from "@/lib/mantra/setup.functions";
import {
  cancelLogin,
  getLoginState,
  localLogin,
  submitLoginPin,
} from "@/lib/mantra/session.functions";
import { isLocalDevClient, LOCAL_ADMIN_EMAIL, LOCAL_ADMIN_PASSWORD } from "@/lib/mantra/local-dev";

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
      { title: "Mantra Auth" },
      {
        name: "description",
        content: "Log in or create your Mantra account with Roblox, Discord or email.",
      },
      ...socialMeta(
        "Mantra Auth",
        "Log in or create your Mantra account with Roblox, Discord or email.",
        "/auth",
      ),
    ],
  }),
  component: Auth,
});

type Mode = "login" | "signup";
type Busy = Provider | Mode | "local" | null;

const COPY: Record<Mode, { title: string; sub: string }> = {
  login: {
    title: "Welcome Back.",
    sub: "Log in with your email address and password.",
  },
  signup: {
    title: "Create Your Account.",
    sub: "Sign up with your name, email address and a password.",
  },
};

const NAMES: Record<Provider, string> = { discord: "Discord", roblox: "Roblox" };
const ICONS: Record<Provider, typeof DiscordIcon> = { discord: DiscordIcon, roblox: RobloxIcon };
/** If the OAuth redirect has not left the page after this long, unlock the buttons. */
const REDIRECT_TIMEOUT_MS = 9000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function friendly(message: string) {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "Email or password is incorrect.";
  if (m.includes("banned"))
    return "This account is suspended. Send us a message on the Support page to appeal.";
  if (m.includes("email not confirmed")) return "Confirm your email first. Check your inbox.";
  if (m.includes("already registered") || m.includes("already been registered"))
    return "An account with this email already exists. Log in instead.";
  if (m.includes("password should be at least"))
    return "Use at least 8 characters for your password.";
  if (m.includes("invalid email") || m.includes("unable to validate email"))
    return "Enter a valid email address.";
  if (m.includes("rate limit") || m.includes("too many")) {
    return "Too many attempts. Wait a minute and try again.";
  }
  if (
    m.includes("signups not allowed") ||
    m.includes("provider is not enabled") ||
    m.includes("not enabled")
  ) {
    return "Email sign-in is not enabled yet. Use Roblox or Discord for now.";
  }
  return message || "Something went wrong. Try again.";
}

function Auth() {
  const { user, ready } = useMantraAuth();
  const { next, mode: modeParam, error: errorParam } = Route.useSearch();
  const navigate = useNavigate();
  const client = useQueryClient();
  const localDev = import.meta.env.DEV && isLocalDevClient();
  const runLocalLogin = useServerFn(localLogin);
  const loadSetup = useServerFn(getSetupStatus);
  const loadState = useServerFn(getLoginState);
  const cancel = useServerFn(cancelLogin);
  const loadPin = useServerFn(getPinStatus);
  const verifyPin = useServerFn(verifyMyPin);
  // Set after an email sign-in on an account with a PIN: the name for the PIN sheet.
  const [emailPin, setEmailPin] = useState<string | null>(null);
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
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [invalid, setInvalid] = useState<string | null>(null);

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [signupName, setSignupName] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showSignupPassword, setShowSignupPassword] = useState(false);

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
      setBusy((b) => (b === "discord" || b === "roblox" ? null : b));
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
    setNotice("");
    setInvalid(null);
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

  function fail(id: string, message: string) {
    setInvalid(id);
    setError(message);
    setNotice("");
    window.requestAnimationFrame(() => document.getElementById(id)?.focus());
  }

  function clearOnInput(id: string) {
    if (invalid === id) setInvalid(null);
    if (error) setError("");
    if (notice) setNotice("");
  }

  async function go(p: Provider) {
    if (busy) return;
    setError("");
    setNotice("");
    setInvalid(null);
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

  async function onLocalLogin() {
    if (busy) return;
    setError("");
    setNotice("");
    setInvalid(null);
    setBusy("local");
    try {
      await runLocalLogin({ data: {} });
      window.location.assign(next ?? "/dashboard");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Local sign-in failed.");
      setBusy(null);
    }
  }

  async function onLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setNotice("");
    setInvalid(null);
    const email = loginEmail.trim();
    if (!email) return fail("login-email", "Enter your email address.");
    if (!EMAIL_RE.test(email)) return fail("login-email", "Enter a valid email address.");
    if (!loginPassword) return fail("login-password", "Enter your password.");

    // Dev-only local admin credentials (localhost + dev mode). Everything else uses Supabase.
    if (localDev && email.toLowerCase() === LOCAL_ADMIN_EMAIL) {
      if (loginPassword !== LOCAL_ADMIN_PASSWORD) {
        return fail("login-password", "That local admin password is not correct.");
      }
      setBusy("local");
      try {
        await runLocalLogin({ data: { email, password: loginPassword } });
        window.location.assign(next ?? "/dashboard");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Local sign-in failed.");
        setBusy(null);
      }
      return;
    }

    setBusy("login");
    const { error: authError } = await supabase.auth.signInWithPassword({
      email,
      password: loginPassword,
    });
    if (authError) {
      setError(friendly(authError.message));
      setBusy(null);
      return;
    }
    // Accounts with a PIN enter it before going anywhere, like Discord and Roblox sign-ins.
    const pinState = await loadPin().catch(() => null);
    setBusy(null);
    if (pinState?.hasPin) {
      setEmailPin(email.slice(0, email.indexOf("@")) || email);
      return;
    }
    navigate({ to: next ?? "/dashboard" });
  }

  async function onSignup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setNotice("");
    setInvalid(null);
    const name = signupName.trim();
    const email = signupEmail.trim();
    if (name.length < 2) return fail("signup-name", "Enter your name.");
    if (!email) return fail("signup-email", "Enter your email address.");
    if (!EMAIL_RE.test(email)) return fail("signup-email", "Enter a valid email address.");
    if (signupPassword.length < 8) {
      return fail("signup-password", "Use at least 8 characters for your password.");
    }

    setBusy("signup");
    const { data, error: authError } = await supabase.auth.signUp({
      email,
      password: signupPassword,
      options: {
        data: { full_name: name },
        emailRedirectTo: `${window.location.origin}${next ?? "/dashboard"}`,
      },
    });
    if (authError) {
      setError(friendly(authError.message));
      setBusy(null);
      return;
    }
    if (data.session) {
      setBusy(null);
      navigate({ to: next ?? "/dashboard" });
      return;
    }
    setBusy(null);
    setNotice(
      `Check your inbox. We sent a confirmation link to ${email}. Open it to finish, then log in.`,
    );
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

            {emailPin && (
              <PinSheet
                pill={<NamePill name={emailPin} />}
                title="Enter your PIN"
                text={`Hi ${emailPin}. Your account has a PIN, so enter it to finish signing in.`}
                fields={[{ key: "pin", label: "Your PIN" }]}
                submitLabel="Continue"
                doneLabel="You're in"
                hint="Forgot your PIN? Ask a Mantra admin to reset it. Five wrong tries lock PIN entry for 15 minutes."
                cancelLabel="Use another account"
                onSubmit={async (v) => {
                  await verifyPin({ data: { pin: v["pin"] ?? "" } });
                }}
                onCancel={() => {
                  void supabase.auth.signOut();
                  setEmailPin(null);
                }}
                onDone={() => navigate({ to: next ?? "/dashboard" })}
              />
            )}
            {step === 3 ? (
              <PinStep
                name={pending?.step === "pin" ? pending.name : "there"}
                onCancel={() => void startOver()}
                onDone={(to) => {
                  window.location.assign(to);
                }}
              />
            ) : (
              <>
                {/* Discord and Roblox first; step 2 shows only the one still to connect. */}
                {(step === 1 || step === 2) && (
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

                {step === 1 && localDev && mode === "login" && (
                  <div className="auth__dev">
                    <button
                      type="button"
                      className="auth__dev-btn"
                      disabled={!!busy || state.isPending}
                      onClick={() => void onLocalLogin()}
                    >
                      {busy === "local" ? (
                        <Loader2 size={16} className="spin" aria-hidden="true" />
                      ) : (
                        <ShieldCheck size={16} aria-hidden="true" />
                      )}
                      {busy === "local" ? "Signing in…" : "Local admin sign in (dev only)"}
                    </button>
                    <p className="auth__dev-hint">
                      Localhost dev only: {LOCAL_ADMIN_EMAIL} / {LOCAL_ADMIN_PASSWORD}
                    </p>
                  </div>
                )}

                {step === 1 && (
                  <>
                    <div className="auth__divider" aria-hidden="true">
                      <span>or with email</span>
                    </div>

                    {mode === "signup" ? (
                      <form
                        className="auth__form"
                        id="signup-form"
                        noValidate
                        onSubmit={onSignup}
                        key="signup"
                      >
                        <div className="auth__field">
                          <label htmlFor="signup-name">Name</label>
                          <input
                            className="auth__input"
                            id="signup-name"
                            name="name"
                            type="text"
                            autoComplete="name"
                            maxLength={60}
                            required
                            value={signupName}
                            aria-invalid={invalid === "signup-name" ? "true" : undefined}
                            onChange={(e) => {
                              setSignupName(e.target.value);
                              clearOnInput("signup-name");
                            }}
                          />
                        </div>
                        <div className="auth__field">
                          <label htmlFor="signup-email">Email</label>
                          <input
                            className="auth__input"
                            id="signup-email"
                            name="email"
                            type="email"
                            autoComplete="email"
                            inputMode="email"
                            spellCheck={false}
                            autoCapitalize="none"
                            required
                            value={signupEmail}
                            aria-invalid={invalid === "signup-email" ? "true" : undefined}
                            onChange={(e) => {
                              setSignupEmail(e.target.value);
                              clearOnInput("signup-email");
                            }}
                          />
                        </div>
                        <div className="auth__field">
                          <label htmlFor="signup-password">Password</label>
                          <div className="auth__password">
                            <input
                              className="auth__input"
                              id="signup-password"
                              name="password"
                              type={showSignupPassword ? "text" : "password"}
                              autoComplete="new-password"
                              minLength={8}
                              aria-describedby="signup-hint"
                              required
                              value={signupPassword}
                              aria-invalid={invalid === "signup-password" ? "true" : undefined}
                              onChange={(e) => {
                                setSignupPassword(e.target.value);
                                clearOnInput("signup-password");
                              }}
                            />
                            <button
                              type="button"
                              className="auth__eye"
                              onClick={() => setShowSignupPassword((v) => !v)}
                              aria-label={showSignupPassword ? "Hide password" : "Show password"}
                            >
                              {showSignupPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                            </button>
                          </div>
                          <p className="auth__hint" id="signup-hint">
                            Use at least 8 characters.
                          </p>
                        </div>
                        <button className="auth__submit" type="submit" disabled={!!busy}>
                          {busy === "signup" ? (
                            <>
                              <Loader2 size={16} className="spin" aria-hidden="true" />
                              Creating Account…
                            </>
                          ) : (
                            <>
                              <UserPlus size={16} aria-hidden="true" />
                              Create Account
                            </>
                          )}
                        </button>
                      </form>
                    ) : (
                      <form
                        className="auth__form"
                        id="login-form"
                        noValidate
                        onSubmit={onLogin}
                        key="login"
                      >
                        <div className="auth__field">
                          <label htmlFor="login-email">Email</label>
                          <input
                            className="auth__input"
                            id="login-email"
                            name="email"
                            type="email"
                            autoComplete="email"
                            inputMode="email"
                            spellCheck={false}
                            autoCapitalize="none"
                            required
                            value={loginEmail}
                            aria-invalid={invalid === "login-email" ? "true" : undefined}
                            onChange={(e) => {
                              setLoginEmail(e.target.value);
                              clearOnInput("login-email");
                            }}
                          />
                        </div>
                        <div className="auth__field">
                          <label htmlFor="login-password">Password</label>
                          <div className="auth__password">
                            <input
                              className="auth__input"
                              id="login-password"
                              name="password"
                              type={showLoginPassword ? "text" : "password"}
                              autoComplete="current-password"
                              required
                              value={loginPassword}
                              aria-invalid={invalid === "login-password" ? "true" : undefined}
                              onChange={(e) => {
                                setLoginPassword(e.target.value);
                                clearOnInput("login-password");
                              }}
                            />
                            <button
                              type="button"
                              className="auth__eye"
                              onClick={() => setShowLoginPassword((v) => !v)}
                              aria-label={showLoginPassword ? "Hide password" : "Show password"}
                            >
                              {showLoginPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                            </button>
                          </div>
                        </div>
                        <button className="auth__submit" type="submit" disabled={!!busy}>
                          {busy === "login" ? (
                            <>
                              <Loader2 size={16} className="spin" aria-hidden="true" />
                              Logging In…
                            </>
                          ) : (
                            <>
                              <LogIn size={16} aria-hidden="true" />
                              Log In
                            </>
                          )}
                        </button>
                      </form>
                    )}
                  </>
                )}
                {step === 1 && (
                  <>
                    <div className="auth__divider" aria-hidden="true">
                      <span>or continue with</span>
                    </div>
                    <div className="auth__social">
                      {(["discord", "roblox"] as const).map((p) => {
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
                            {busy === p ? "Redirecting…" : `Continue with ${NAMES[p]}`}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </>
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
                Roblox and Discord sign-in happens on their own pages, so we never see those
                passwords. By continuing you agree to the{" "}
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
  name,
  onCancel,
  onDone,
}: {
  name: string;
  onCancel: () => void;
  onDone: (to: string) => void;
}) {
  const submit = useServerFn(submitLoginPin);
  const next = useRef("/dashboard");
  return (
    <PinSheet
      pill={<NamePill name={name} />}
      title="Enter your PIN"
      text={`Hi ${name}. Your account has a PIN, so enter it to finish signing in.`}
      fields={[{ key: "pin", label: "Your PIN" }]}
      submitLabel="Continue"
      doneLabel="You're in"
      hint="Forgot your PIN? Ask a Mantra admin to reset it. Five wrong tries lock PIN entry for 15 minutes."
      cancelLabel="Start again"
      onSubmit={async (v) => {
        const r = await submit({ data: { pin: v["pin"] ?? "" } });
        next.current = r.next;
      }}
      onCancel={onCancel}
      onDone={() => onDone(next.current)}
    />
  );
}
