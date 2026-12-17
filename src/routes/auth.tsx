import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import { Loader2, Lock, LogIn, ShieldCheck, UserPlus } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { DiscordIcon, RobloxIcon } from "@/components/mantra/brand";
import { SiteNav } from "@/components/mantra/site-chrome";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { supabase } from "@/integrations/supabase/client";
import { signInWith, type Provider } from "@/lib/mantra/oauth";
import { getSetupStatus } from "@/lib/mantra/setup.functions";

export const Route = createFileRoute("/auth")({
  validateSearch: z.object({
    next: z.string().startsWith("/").optional(),
    mode: z.enum(["login", "signup"]).optional(),
    error: z.string().optional(),
  }),
  head: () => ({
    meta: [
      { title: "Mantra" },
      {
        name: "description",
        content: "Log in or create your Mantra account to open your Roblox studio workspace.",
      },
      { property: "og:title", content: "Mantra" },
      { property: "og:description", content: "Log in or create your Mantra account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Auth,
});

type Mode = "login" | "signup";
type Busy = Provider | Mode | null;

const COPY: Record<Mode, { title: string; sub: string }> = {
  login: {
    title: "Welcome Back.",
    sub: "Log in to open your studio workspace.",
  },
  signup: {
    title: "Create Your Account.",
    sub: "Set up your studio workspace in a minute.",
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
  const loadSetup = useServerFn(getSetupStatus);
  const setup = useQuery({
    queryKey: ["setup-status"],
    queryFn: () => loadSetup(),
    staleTime: 60000,
  });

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

  const tabsRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const formsRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<Mode, HTMLButtonElement | null>>({ login: null, signup: null });
  const prevHeight = useRef<number | null>(null);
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

  // The navbar links switch between /auth and /auth?mode=signup while this page is open.
  useEffect(() => {
    const target: Mode = modeParam === "signup" ? "signup" : "login";
    if (target !== mode) switchMode(target);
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
    const active = tabRefs.current[mode];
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
    setInvalid(null);
  }

  function switchMode(target: Mode) {
    if (target === mode) return;
    if (busy) {
      clearRedirectTimer();
      setBusy(null);
    }
    const el = formsRef.current;
    prevHeight.current = el ? el.getBoundingClientRect().height : null;
    resetMessages();
    setMode(target);
    // Keep the URL in sync with the tabs so the navbar Log In / Join the Beta links work here.
    const urlMode: Mode = modeParam === "signup" ? "signup" : "login";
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

  function fail(id: string, message: string) {
    setInvalid(id);
    setError(message);
    setNotice("");
    window.requestAnimationFrame(() => document.getElementById(id)?.focus());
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

  function clearOnInput(id: string) {
    if (invalid === id) setInvalid(null);
    if (error) setError("");
    if (notice) setNotice("");
  }

  function keepFocus(event: MouseEvent) {
    event.preventDefault();
  }

  const isSignup = mode === "signup";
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

            <h1 className="auth__title auth__fade" key={`title-${mode}`}>
              {copy.title}
            </h1>
            <p className="auth__sub auth__fade" key={`sub-${mode}`}>
              {copy.sub}
            </p>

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

            <div className="auth__forms" id="auth-forms" ref={formsRef}>
              {isSignup ? (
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
                    <input
                      className="auth__input"
                      id="signup-password"
                      name="password"
                      type="password"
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
                    <p className="auth__hint" id="signup-hint">
                      Use at least 8 characters.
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
                    <input
                      className="auth__input"
                      id="login-password"
                      name="password"
                      type="password"
                      autoComplete="current-password"
                      required
                      value={loginPassword}
                      aria-invalid={invalid === "login-password" ? "true" : undefined}
                      onChange={(e) => {
                        setLoginPassword(e.target.value);
                        clearOnInput("login-password");
                      }}
                    />
                  </div>
                  {error && (
                    <p className="auth__error" role="alert" aria-live="polite">
                      {error}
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
            </div>

            {(setup.data?.open || setup.data?.databaseReady === false) && (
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
                We never see your password. By logging in you agree to the{" "}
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
