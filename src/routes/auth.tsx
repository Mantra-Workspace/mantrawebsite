import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import { Eye, EyeOff, Loader2, Lock, LogIn, ShieldCheck, UserPlus } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { DiscordIcon, RobloxIcon } from "@/components/mantra/brand";
import { SiteNav } from "@/components/mantra/site-chrome";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { supabase } from "@/integrations/supabase/client";
import { signInWith, type Provider } from "@/lib/mantra/oauth";
import { getSetupStatus } from "@/lib/mantra/setup.functions";
import { socialMeta } from "@/lib/seo";

/** Only same-site paths are safe to redirect to after login. */
function safeNext(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return undefined;
  return value;
}

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): { next?: string; mode?: "login" | "signup"; error?: string; reset?: boolean } => {
    const out: { next?: string; mode?: "login" | "signup"; error?: string; reset?: boolean } = {};
    const next = safeNext(search["next"]);
    if (next) out.next = next;
    if (search["mode"] === "signup" || search["mode"] === "login") out.mode = search["mode"];
    if (typeof search["error"] === "string" && search["error"]) out.error = search["error"];
    if (search["reset"] === true || search["reset"] === "1") out.reset = true;
    return out;
  },
  head: () => ({
    meta: [
      { title: "Log In or Sign Up · Mantra" },
      {
        name: "description",
        content: "Log in or sign up to open your Mantra group workspace.",
      },
      ...socialMeta("Log In or Sign Up · Mantra", "Log in or sign up to open your Mantra group workspace."),
    ],
  }),
  component: Auth,
});

type Mode = "login" | "signup" | "forgot" | "reset";
type Busy = Provider | Mode | null;

const COPY: Record<Mode, { title: string; sub: string }> = {
  login: {
    title: "Welcome Back.",
    sub: "Log in to open your group workspace.",
  },
  signup: {
    title: "Create Your Account.",
    sub: "Set up your Mantra workspace in a minute.",
  },
  forgot: {
    title: "Reset Your Password.",
    sub: "Enter your email and we'll send you a link to set a new password.",
  },
  reset: {
    title: "Set a New Password.",
    sub: "Pick a new password for your account. Use at least 8 characters.",
  },
};

const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** If the OAuth redirect has not left the page after this long, unlock the buttons. */
const REDIRECT_TIMEOUT_MS = 9000;

function reduceMotion() {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function friendly(message: string) {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "Email or password is incorrect.";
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
  if (m.includes("auth session missing") || m.includes("recovery"))
    return "This reset link has expired. Ask for a new one.";
  if (
    m.includes("signups not allowed") ||
    m.includes("provider is not enabled") ||
    m.includes("not enabled")
  ) {
    return "Email sign-in is not enabled yet. Use Roblox or Discord for now.";
  }
  return message || "Something went wrong. Try again.";
}

function EyeButton({
  shown,
  onToggle,
  label,
}: {
  shown: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      className="auth__eye"
      aria-label={shown ? `Hide ${label}` : `Show ${label}`}
      aria-pressed={shown}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onToggle}
    >
      {shown ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
    </button>
  );
}

function FieldError({ id, message }: { id: string; message?: string | undefined }) {
  if (!message) return null;
  return (
    <p className="auth__field-error" id={id} role="alert">
      {message}
    </p>
  );
}

function Auth() {
  const { user, ready } = useMantraAuth();
  const { next, mode: modeParam, error: errorParam, reset: resetParam } = Route.useSearch();
  const navigate = useNavigate();
  const loadSetup = useServerFn(getSetupStatus);
  const setup = useQuery({
    queryKey: ["setup-status"],
    queryFn: () => loadSetup(),
    staleTime: 60000,
  });

  const [mode, setMode] = useState<Mode>(
    resetParam ? "reset" : modeParam === "signup" ? "signup" : "login",
  );
  const [recovery, setRecovery] = useState(!!resetParam);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [signupName, setSignupName] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [forgotEmail, setForgotEmail] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirm, setResetConfirm] = useState("");
  const [showLogin, setShowLogin] = useState(false);
  const [showSignup, setShowSignup] = useState(false);
  const [showReset, setShowReset] = useState(false);

  const tabsRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const formsRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<"login" | "signup", HTMLButtonElement | null>>({
    login: null,
    signup: null,
  });
  const prevHeight = useRef<number | null>(null);
  const redirectTimer = useRef<number | null>(null);

  function clearRedirectTimer() {
    if (redirectTimer.current != null) {
      window.clearTimeout(redirectTimer.current);
      redirectTimer.current = null;
    }
  }

  useEffect(() => {
    if (ready && user && !recovery && mode !== "reset" && mode !== "forgot") {
      navigate({ to: next ?? "/dashboard" });
    }
  }, [ready, user, next, navigate, recovery, mode]);

  // A password reset link opens this page with a recovery session.
  useEffect(() => {
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
    if (
      hash.get("type") === "recovery" ||
      url.searchParams.get("type") === "recovery" ||
      resetParam
    ) {
      setRecovery(true);
      setMode("reset");
    }
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        clearRedirectTimer();
        setRecovery(true);
        setBusy(null);
        setError("");
        setNotice("");
        setFieldErrors({});
        setMode("reset");
      }
    });
    return () => data.subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The navbar links switch between /auth and /auth?mode=signup while this page is open.
  useEffect(() => {
    const target: "login" | "signup" = modeParam === "signup" ? "signup" : "login";
    if ((mode === "login" || mode === "signup") && target !== mode) switchMode(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modeParam]);

  // Show an error passed back by the OAuth callback (/auth?error=...).
  useEffect(() => {
    if (errorParam) setError(errorParam);
  }, [errorParam]);

  // Returning from an OAuth redirect (back button, bfcache) must never leave the
  // buttons stuck in the "Redirecting…" state.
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

  function placeThumb(animate: boolean) {
    const tabsEl = tabsRef.current;
    const thumbEl = thumbRef.current;
    const active = tabRefs.current[mode === "signup" ? "signup" : "login"];
    if (!tabsEl || !thumbEl || !active) return;
    if (!animate) {
      tabsEl.classList.remove("is-ready");
      thumbEl.style.width = `${active.offsetWidth}px`;
      thumbEl.style.transform = `translateX(${active.offsetLeft}px)`;
      void thumbEl.offsetWidth;
      window.requestAnimationFrame(() => tabsEl.classList.add("is-ready"));
      return;
    }
    tabsEl.classList.add("is-ready");
    thumbEl.style.width = `${active.offsetWidth}px`;
    thumbEl.style.transform = `translateX(${active.offsetLeft}px)`;
  }

  useLayoutEffect(() => {
    placeThumb(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useLayoutEffect(() => {
    placeThumb(false);
    const onResize = () => placeThumb(false);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    const el = formsRef.current;
    const before = prevHeight.current;
    prevHeight.current = null;
    if (!el || before == null || reduceMotion()) return;
    const after = el.getBoundingClientRect().height;
    if (Math.abs(after - before) > 1) {
      el.animate([{ height: `${before}px` }, { height: `${after}px` }], {
        duration: 700,
        easing: EASE,
      });
    }
  }, [mode]);

  function resetMessages() {
    setError("");
    setNotice("");
    setFieldErrors({});
  }

  function switchMode(target: "login" | "signup") {
    if (target === mode) return;
    if (busy) {
      clearRedirectTimer();
      setBusy(null);
    }
    const el = formsRef.current;
    prevHeight.current = el ? el.getBoundingClientRect().height : null;
    resetMessages();
    setMode(target);
    // Keep the URL in sync with the tabs so the navbar Log In / Sign Up links work here.
    const urlMode = modeParam === "signup" ? "signup" : "login";
    if (urlMode !== target) {
      navigate({
        to: "/auth",
        search: {
          ...(next ? { next } : {}),
          ...(target === "signup" ? { mode: "signup" as const } : {}),
        },
        replace: true,
      });
    }
  }

  function openMode(target: "forgot" | "reset" | "login") {
    if (busy) {
      clearRedirectTimer();
      setBusy(null);
    }
    const el = formsRef.current;
    prevHeight.current = el ? el.getBoundingClientRect().height : null;
    resetMessages();
    setMode(target);
  }

  function fail(id: string, message: string) {
    setFieldErrors({ [id]: message });
    setError("");
    setNotice("");
    window.requestAnimationFrame(() => document.getElementById(id)?.focus());
  }

  function clearOnInput(id: string) {
    setFieldErrors((prev) => {
      if (!(id in prev)) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
    if (error) setError("");
    if (notice) setNotice("");
  }

  async function go(p: Provider) {
    if (busy) return;
    resetMessages();
    setBusy(p);
    clearRedirectTimer();
    // Safety net: if the browser never leaves the page, let the user press again.
    redirectTimer.current = window.setTimeout(() => {
      redirectTimer.current = null;
      setBusy((b) => (b === p ? null : b));
      setNotice("The redirect is taking too long. Try again.");
    }, REDIRECT_TIMEOUT_MS);
    try {
      await signInWith(p, next ?? "/dashboard");
    } catch (e) {
      clearRedirectTimer();
      setError(e instanceof Error ? e.message : "Sign-in failed.");
      setBusy(null);
    }
  }

  async function onLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    resetMessages();
    const email = loginEmail.trim();
    if (!email) return fail("login-email", "Enter your email address.");
    if (!EMAIL_RE.test(email)) return fail("login-email", "Enter a valid email address.");
    if (!loginPassword) return fail("login-password", "Enter your password.");

    setBusy("login");
    const { error: authError } = await supabase.auth.signInWithPassword({
      email,
      password: loginPassword,
    });
    if (authError) {
      const m = authError.message.toLowerCase();
      if (m.includes("invalid email") || m.includes("unable to validate email")) {
        setBusy(null);
        return fail("login-email", "Enter a valid email address.");
      }
      setError(friendly(authError.message));
      setBusy(null);
      return;
    }
    setBusy(null);
    navigate({ to: next ?? "/dashboard" });
  }

  async function onSignup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    resetMessages();
    const name = signupName.trim();
    const email = signupEmail.trim();
    if (name.length < 2) return fail("signup-name", "Enter your name.");
    if (!email) return fail("signup-email", "Enter your email address.");
    if (!EMAIL_RE.test(email)) return fail("signup-email", "Enter a valid email address.");
    if (signupPassword.length < 8) {
      return fail("signup-password", "Use at least 8 characters.");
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
      const m = authError.message.toLowerCase();
      setBusy(null);
      if (m.includes("password")) return fail("signup-password", "Use at least 8 characters.");
      if (m.includes("already registered") || m.includes("already been registered")) {
        return fail("signup-email", "An account with this email already exists. Log in instead.");
      }
      if (m.includes("invalid email") || m.includes("unable to validate email")) {
        return fail("signup-email", "Enter a valid email address.");
      }
      setError(friendly(authError.message));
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

  async function onForgot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    resetMessages();
    const email = forgotEmail.trim();
    if (!email) return fail("forgot-email", "Enter your email address.");
    if (!EMAIL_RE.test(email)) return fail("forgot-email", "Enter a valid email address.");
    setBusy("forgot");
    const { error: authError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth?reset=1`,
    });
    setBusy(null);
    if (authError) {
      setError(friendly(authError.message));
      return;
    }
    setNotice(
      `If an account exists for ${email}, we sent a password reset link. Check your inbox and spam folder.`,
    );
  }

  async function onReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    resetMessages();
    if (resetPassword.length < 8) return fail("reset-password", "Use at least 8 characters.");
    if (resetPassword !== resetConfirm) {
      return fail("reset-confirm", "The passwords do not match.");
    }
    setBusy("reset");
    const { error: authError } = await supabase.auth.updateUser({ password: resetPassword });
    setBusy(null);
    if (authError) {
      const m = authError.message.toLowerCase();
      if (m.includes("password")) return fail("reset-password", "Use at least 8 characters.");
      setError(friendly(authError.message));
      return;
    }
    setRecovery(false);
    setResetPassword("");
    setResetConfirm("");
    setNotice("Password updated. You're signed in.");
    navigate({ to: next ?? "/dashboard" });
  }

  function keepFocus(event: MouseEvent) {
    event.preventDefault();
  }

  const isSignup = mode === "signup";
  const isAuthMode = mode === "login" || mode === "signup";
  const copy = COPY[mode];

  return (
    <>
      <SiteNav />
      <main className={`auth ${isSignup ? "is-signup" : ""}`} id="auth">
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
            {isAuthMode ? (
              <div className="auth__tabs" role="group" aria-label="Account mode" ref={tabsRef}>
                <span className="auth__tabs-thumb" ref={thumbRef} aria-hidden="true" />
                <button
                  type="button"
                  ref={(el) => {
                    tabRefs.current.login = el;
                  }}
                  aria-pressed={!isSignup}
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
                  aria-pressed={isSignup}
                  onClick={() => switchMode("signup")}
                >
                  <UserPlus size={15} strokeWidth={2} aria-hidden="true" />
                  Sign Up
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="auth__back-link"
                onClick={() => openMode("login")}
              >
                ← Back to log in
              </button>
            )}

            <h1 className="auth__title auth__fade" key={`title-${mode}`}>
              {copy.title}
            </h1>
            <p className="auth__sub auth__fade" key={`sub-${mode}`}>
              {copy.sub}
            </p>

            {isAuthMode && (
              <>
                <div className="auth__social">
                  <button
                    className="auth__social-btn"
                    type="button"
                    disabled={!!busy}
                    onClick={() => go("discord")}
                  >
                    {busy === "discord" ? (
                      <Loader2 size={16} className="spin" aria-hidden="true" />
                    ) : (
                      <DiscordIcon size={16} />
                    )}
                    {busy === "discord" ? "Redirecting…" : "Continue with Discord"}
                  </button>
                  <button
                    className="auth__social-btn"
                    type="button"
                    disabled={!!busy}
                    onClick={() => go("roblox")}
                  >
                    {busy === "roblox" ? (
                      <Loader2 size={16} className="spin" aria-hidden="true" />
                    ) : (
                      <RobloxIcon size={16} />
                    )}
                    {busy === "roblox" ? "Redirecting…" : "Continue with Roblox"}
                  </button>
                </div>

                <div className="auth__divider" aria-hidden="true">
                  <span>or</span>
                </div>
              </>
            )}

            <div className="auth__forms" id="auth-forms" ref={formsRef}>
              {mode === "signup" && (
                <form
                  className="auth__form"
                  method="post"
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
                      aria-invalid={fieldErrors["signup-name"] ? "true" : undefined}
                      aria-describedby={
                        fieldErrors["signup-name"] ? "signup-name-error" : undefined
                      }
                      onChange={(e) => {
                        setSignupName(e.target.value);
                        clearOnInput("signup-name");
                      }}
                    />
                    <FieldError
                      id="signup-name-error"
                      message={fieldErrors["signup-name"]}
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
                      aria-invalid={fieldErrors["signup-email"] ? "true" : undefined}
                      aria-describedby={
                        fieldErrors["signup-email"] ? "signup-email-error" : undefined
                      }
                      onChange={(e) => {
                        setSignupEmail(e.target.value);
                        clearOnInput("signup-email");
                      }}
                    />
                    <FieldError
                      id="signup-email-error"
                      message={fieldErrors["signup-email"]}
                    />
                  </div>
                  <div className="auth__field">
                    <label htmlFor="signup-password">Password</label>
                    <div className="auth__password">
                      <input
                        className="auth__input"
                        id="signup-password"
                        name="password"
                        type={showSignup ? "text" : "password"}
                        autoComplete="new-password"
                        minLength={8}
                        aria-describedby={
                          fieldErrors["signup-password"] ? "signup-password-error" : "signup-hint"
                        }
                        aria-invalid={fieldErrors["signup-password"] ? "true" : undefined}
                        required
                        value={signupPassword}
                        onChange={(e) => {
                          setSignupPassword(e.target.value);
                          clearOnInput("signup-password");
                        }}
                      />
                      <EyeButton
                        shown={showSignup}
                        onToggle={() => setShowSignup((v) => !v)}
                        label="password"
                      />
                    </div>
                    {fieldErrors["signup-password"] ? (
                      <FieldError
                        id="signup-password-error"
                        message={fieldErrors["signup-password"]}
                      />
                    ) : (
                      <p className="auth__hint" id="signup-hint">
                        Use at least 8 characters.
                      </p>
                    )}
                  </div>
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
                  <button className="auth__submit" type="submit" disabled={!!busy}>
                    {busy === "signup" ? (
                      <>
                        <Loader2 size={16} className="spin" aria-hidden="true" />
                        Signing Up…
                      </>
                    ) : (
                      <>
                        <UserPlus size={16} aria-hidden="true" />
                        Sign Up
                      </>
                    )}
                  </button>
                </form>
              )}

              {mode === "login" && (
                <form
                  className="auth__form"
                  method="post"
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
                      aria-invalid={fieldErrors["login-email"] ? "true" : undefined}
                      aria-describedby={
                        fieldErrors["login-email"] ? "login-email-error" : undefined
                      }
                      onChange={(e) => {
                        setLoginEmail(e.target.value);
                        clearOnInput("login-email");
                      }}
                    />
                    <FieldError id="login-email-error" message={fieldErrors["login-email"]} />
                  </div>
                  <div className="auth__field">
                    <label htmlFor="login-password">Password</label>
                    <div className="auth__password">
                      <input
                        className="auth__input"
                        id="login-password"
                        name="password"
                        type={showLogin ? "text" : "password"}
                        autoComplete="current-password"
                        required
                        value={loginPassword}
                        aria-invalid={fieldErrors["login-password"] ? "true" : undefined}
                        aria-describedby={
                          fieldErrors["login-password"] ? "login-password-error" : undefined
                        }
                        onChange={(e) => {
                          setLoginPassword(e.target.value);
                          clearOnInput("login-password");
                        }}
                      />
                      <EyeButton
                        shown={showLogin}
                        onToggle={() => setShowLogin((v) => !v)}
                        label="password"
                      />
                    </div>
                    <FieldError
                      id="login-password-error"
                      message={fieldErrors["login-password"]}
                    />
                    <p className="auth__forgot-row">
                      <button
                        type="button"
                        className="auth__text-link"
                        onMouseDown={keepFocus}
                        onClick={() => openMode("forgot")}
                      >
                        Forgot password?
                      </button>
                    </p>
                  </div>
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

              {mode === "forgot" && (
                <form
                  className="auth__form"
                  method="post"
                  id="forgot-form"
                  noValidate
                  onSubmit={onForgot}
                  key="forgot"
                >
                  <div className="auth__field">
                    <label htmlFor="forgot-email">Email</label>
                    <input
                      className="auth__input"
                      id="forgot-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      inputMode="email"
                      spellCheck={false}
                      autoCapitalize="none"
                      required
                      value={forgotEmail}
                      aria-invalid={fieldErrors["forgot-email"] ? "true" : undefined}
                      aria-describedby={
                        fieldErrors["forgot-email"] ? "forgot-email-error" : undefined
                      }
                      onChange={(e) => {
                        setForgotEmail(e.target.value);
                        clearOnInput("forgot-email");
                      }}
                    />
                    <FieldError id="forgot-email-error" message={fieldErrors["forgot-email"]} />
                  </div>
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
                  <button className="auth__submit" type="submit" disabled={!!busy}>
                    {busy === "forgot" ? (
                      <>
                        <Loader2 size={16} className="spin" aria-hidden="true" />
                        Sending…
                      </>
                    ) : (
                      "Send reset link"
                    )}
                  </button>
                </form>
              )}

              {mode === "reset" && (
                <form
                  className="auth__form"
                  method="post"
                  id="reset-form"
                  noValidate
                  onSubmit={onReset}
                  key="reset"
                >
                  <div className="auth__field">
                    <label htmlFor="reset-password">New password</label>
                    <div className="auth__password">
                      <input
                        className="auth__input"
                        id="reset-password"
                        name="new-password"
                        type={showReset ? "text" : "password"}
                        autoComplete="new-password"
                        minLength={8}
                        required
                        value={resetPassword}
                        aria-invalid={fieldErrors["reset-password"] ? "true" : undefined}
                        aria-describedby={
                          fieldErrors["reset-password"]
                            ? "reset-password-error"
                            : "reset-password-hint"
                        }
                        onChange={(e) => {
                          setResetPassword(e.target.value);
                          clearOnInput("reset-password");
                        }}
                      />
                      <EyeButton
                        shown={showReset}
                        onToggle={() => setShowReset((v) => !v)}
                        label="password"
                      />
                    </div>
                    {fieldErrors["reset-password"] ? (
                      <FieldError
                        id="reset-password-error"
                        message={fieldErrors["reset-password"]}
                      />
                    ) : (
                      <p className="auth__hint" id="reset-password-hint">
                        Use at least 8 characters.
                      </p>
                    )}
                  </div>
                  <div className="auth__field">
                    <label htmlFor="reset-confirm">Confirm new password</label>
                    <input
                      className="auth__input"
                      id="reset-confirm"
                      name="confirm-password"
                      type={showReset ? "text" : "password"}
                      autoComplete="new-password"
                      required
                      value={resetConfirm}
                      aria-invalid={fieldErrors["reset-confirm"] ? "true" : undefined}
                      aria-describedby={
                        fieldErrors["reset-confirm"] ? "reset-confirm-error" : undefined
                      }
                      onChange={(e) => {
                        setResetConfirm(e.target.value);
                        clearOnInput("reset-confirm");
                      }}
                    />
                    <FieldError id="reset-confirm-error" message={fieldErrors["reset-confirm"]} />
                  </div>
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
                  <button className="auth__submit" type="submit" disabled={!!busy}>
                    {busy === "reset" ? (
                      <>
                        <Loader2 size={16} className="spin" aria-hidden="true" />
                        Saving…
                      </>
                    ) : (
                      "Save new password"
                    )}
                  </button>
                </form>
              )}
            </div>

            {isAuthMode && (setup.data?.open || setup.data?.databaseReady === false) && (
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
                We never see your password. By creating an account or logging in you agree to the{" "}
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
