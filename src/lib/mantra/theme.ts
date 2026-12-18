import { useEffect, useState } from "react";

// Light, dark or auto (follows the device). Saved per browser.

export type ThemeChoice = "light" | "dark" | "auto";
const KEY = "mantra-theme";

/**
 * Runs in <head> before the page paints, so there's no flash of the wrong theme.
 * Keep it tiny and dependency-free: it's inlined as a string.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var c=localStorage.getItem("${KEY}")||"auto";var d=c==="dark"||(c==="auto"&&matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.dataset.theme=d?"dark":"light";r.classList.toggle("dark",d);}catch(e){}})();`;

export function readTheme(): ThemeChoice {
  if (typeof localStorage === "undefined") return "auto";
  const v = localStorage.getItem(KEY);
  return v === "light" || v === "dark" ? v : "auto";
}

function systemDark() {
  return typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applyTheme(choice: ThemeChoice) {
  if (typeof document === "undefined") return;
  const dark = choice === "dark" || (choice === "auto" && systemDark());
  const root = document.documentElement;
  root.dataset["theme"] = dark ? "dark" : "light";
  root.classList.toggle("dark", dark);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", dark ? "#121212" : "#fcfcfc");
  window.dispatchEvent(new CustomEvent("mantra-theme", { detail: dark ? "dark" : "light" }));
}

export function setTheme(choice: ThemeChoice) {
  localStorage.setItem(KEY, choice);
  applyTheme(choice);
}

/** The saved choice, and the theme actually showing ("auto" resolves to light or dark). */
export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>("auto");
  const [resolved, setResolved] = useState<"light" | "dark">("light");
  useEffect(() => {
    setChoice(readTheme());
    setResolved(document.documentElement.dataset["theme"] === "dark" ? "dark" : "light");
    const onTheme = (e: Event) => setResolved((e as CustomEvent<"light" | "dark">).detail);
    const media = matchMedia("(prefers-color-scheme: dark)");
    const onSystem = () => {
      if (readTheme() === "auto") applyTheme("auto");
    };
    window.addEventListener("mantra-theme", onTheme);
    media.addEventListener("change", onSystem);
    return () => {
      window.removeEventListener("mantra-theme", onTheme);
      media.removeEventListener("change", onSystem);
    };
  }, []);
  return {
    choice,
    resolved,
    set: (c: ThemeChoice) => {
      setTheme(c);
      setChoice(c);
    },
  };
}
