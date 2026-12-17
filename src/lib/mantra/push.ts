import { getPushKey, removePushSubscription, savePushSubscription } from "./platform.functions";

// Turning push notifications on and off for this device.

const b64ToBytes = (b64: string) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const bytesToB64 = (buf: ArrayBuffer | null) =>
  buf ? btoa(String.fromCharCode(...new Uint8Array(buf))) : "";

export type PushState = "unsupported" | "blocked" | "off" | "on" | "needs-install";

export function pushSupported() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** iPhones and iPads only allow push for sites added to the Home Screen. */
function isIosBrowserTab() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua);
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return ios && !standalone;
}

async function registration() {
  return (
    (await navigator.serviceWorker.getRegistration("/")) ??
    (await navigator.serviceWorker.register("/sw.js", { scope: "/" }))
  );
}

export async function pushState(): Promise<PushState> {
  if (typeof window !== "undefined" && isIosBrowserTab() && !pushSupported())
    return "needs-install";
  if (!pushSupported()) return isIosBrowserTab() ? "needs-install" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

/** Some browsers (Opera GX, Brave with push off) accept a step and never finish it. */
function within<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (v) => {
        window.clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        window.clearTimeout(t);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

const STUCK =
  "Your browser didn't finish turning on notifications. Opera GX and Brave often block this: try Chrome, Edge, Firefox or Safari, or check notifications are allowed for this site.";

export async function enablePush() {
  if (!pushSupported()) throw new Error("This browser can't show notifications.");
  const key = await within(getPushKey(), 15_000, "Mantra didn't answer. Try again.");
  if (!key) throw new Error("Notifications aren't set up on Mantra yet. Try again later.");
  const permission = await within(
    Notification.requestPermission(),
    60_000,
    "No answer to the notification question. Try again and click Allow.",
  );
  if (permission !== "granted")
    throw new Error(
      "Notifications are blocked. Allow them for this site in your browser settings.",
    );
  const reg = await within(registration(), 15_000, STUCK);
  await within(navigator.serviceWorker.ready, 15_000, STUCK);
  let sub: PushSubscription;
  try {
    sub =
      (await reg.pushManager.getSubscription()) ??
      (await within(
        reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) }),
        20_000,
        STUCK,
      ));
  } catch {
    // Timed out, or the browser's push service refused (AbortError / NotAllowedError).
    throw new Error(STUCK);
  }
  await within(
    savePushSubscription({
      data: {
        endpoint: sub.endpoint,
        p256dh: bytesToB64(sub.getKey("p256dh")),
        auth: bytesToB64(sub.getKey("auth")),
        userAgent: navigator.userAgent.slice(0, 300),
      },
    }),
    20_000,
    "Mantra didn't answer. Check your connection and try again.",
  );
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await removePushSubscription({ data: { endpoint: sub.endpoint } });
  await sub.unsubscribe();
}
