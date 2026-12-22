import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import { AuthProvider } from "@/components/mantra/auth-context";
import { NotFoundPage } from "@/components/mantra/not-found";
import { socialMeta } from "@/lib/seo";
import { MaintenanceGate } from "@/components/mantra/maintenance";
import { SuspendedGate } from "@/components/mantra/suspended";
import { ConfirmHost } from "@/components/mantra/blocks";
import { ConnectGate } from "@/components/mantra/connect-gate";
import { FieldCheck } from "@/components/mantra/field-check";
import { TermsGate } from "@/components/mantra/terms-sheet";
import { NotificationPopups } from "@/components/mantra/notification-popups";
import { Toaster } from "sonner";

import appCss from "../styles.css?url";
import { THEME_BOOT_SCRIPT, useTheme } from "@/lib/mantra/theme";
import { reportLovableError } from "../lib/lovable-error-reporting";

function NotFoundComponent() {
  return <NotFoundPage />;
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
        {/* What broke and where, so it can be reported. No secrets: just the message and page. */}
        <details className="mt-6 text-left text-xs text-muted-foreground">
          <summary className="cursor-pointer">Details for support</summary>
          <pre className="mt-2 overflow-auto whitespace-pre-wrap rounded-md border border-input p-3">
            {`${typeof window === "undefined" ? "" : window.location.pathname}\n${
              error instanceof Error ? `${error.name}: ${error.message}` : String(error)
            }${
              error instanceof Error && error.stack
                ? `\n${error.stack.split("\n").slice(1, 6).join("\n")}`
                : ""
            }`}
          </pre>
        </details>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#fcfcfc" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "Mantra" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { title: "Mantra" },
      {
        name: "description",
        content:
          "Staff management, activity tracking, sessions and a Discord bot for Roblox communities.",
      },
      { name: "author", content: "Mantra" },
      ...socialMeta(
        "Mantra Home, Discord and Roblox, in one workspace",
        "Staff management, activity tracking, sessions and a Discord bot for Roblox communities.",
      ),
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/icon-512.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

// Silences console output and uncaught-error messages on the live site (not on localhost).
const QUIET_CONSOLE = `(function(){var h=location.hostname;if(h==="localhost"||h==="127.0.0.1"||h.endsWith(".local"))return;var n=function(){};["log","info","warn","error","debug","trace","table","dir","dirxml","group","groupCollapsed","groupEnd","time","timeEnd","timeLog","count","countReset","assert","profile","profileEnd"].forEach(function(k){try{console[k]=n}catch(e){}});window.addEventListener("error",function(e){e.preventDefault()});window.addEventListener("unhandledrejection",function(e){e.preventDefault()});})();`;

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Production: keep the browser console quiet. Runs before anything else loads. */}
        <script dangerouslySetInnerHTML={{ __html: QUIET_CONSOLE }} />
        {/* Light, dark or auto theme, set before the first paint. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const theme = useTheme();

  // On phones the segmented tabs scroll sideways. Keep the active tab in view.
  useEffect(() => {
    const shown = new WeakMap<Element, Element>();
    let frame = 0;
    const center = () => {
      frame = 0;
      for (const box of document.querySelectorAll(".segmented")) {
        if (!box.scrollWidth || box.scrollWidth <= box.clientWidth + 1) continue;
        const active = box.querySelector(
          ".is-active, [aria-selected='true'], [aria-checked='true']",
        );
        if (!active || shown.get(box) === active) continue;
        shown.set(box, active);
        const left = (active as HTMLElement).offsetLeft;
        box.scrollLeft = Math.max(0, left - (box.clientWidth - active.clientWidth) / 2);
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(center);
    };
    schedule();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["class", "aria-selected", "aria-checked"],
    });
    window.addEventListener("resize", schedule);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <AuthProvider>
        <MaintenanceGate>
          <SuspendedGate>
            <ConnectGate>
              <Outlet />
            </ConnectGate>
          </SuspendedGate>
        </MaintenanceGate>
        <ConfirmHost />
        <FieldCheck />
        <TermsGate />
        <NotificationPopups />
        <Toaster theme={theme.resolved} position="bottom-right" />
      </AuthProvider>
    </QueryClientProvider>
  );
}
