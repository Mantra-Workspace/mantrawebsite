// Turns the near-white and near-black colours in our stylesheets into theme variables, so dark
// mode is the same design with its lightness flipped. Accent colours (mid lightness) stay as
// they are, and shadows stay dark in both themes.
//
// Run after editing a stylesheet:  node scripts/theme-colors.mjs
// It rewrites the listed files in place and regenerates src/theme-vars.css. Running it again is
// safe: colours already turned into variables are left alone.
import { readFileSync, writeFileSync } from "node:fs";

const FILES = [
  "src/mantra.css",
  "src/site.css",
  "src/flow.css",
  "src/nav.css",
  "src/nohover.css",
  "src/pages.css",
  "src/blocky.css",
  "src/scroll.css",
];
const OUT = "src/theme-vars.css";

// Existing variables from an earlier run, so names stay stable between runs.
const known = new Map(); // "r g b" -> name
try {
  const prev = readFileSync(OUT, "utf8");
  for (const m of prev.matchAll(/--tc-([0-9a-f]{6}):\s*(\d+) (\d+) (\d+);/g)) {
    known.set(`${m[2]} ${m[3]} ${m[4]}`, `--tc-${m[1]}`);
  }
} catch {
  /* first run */
}

function hsl(r, g, b) {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === R) h = (G - B) / d + (G < B ? 6 : 0);
  else if (max === G) h = (B - R) / d + 2;
  else h = (R - G) / d + 4;
  return [h / 6, s, l];
}
function rgb(h, s, l) {
  if (s === 0) return [l, l, l].map((v) => Math.round(v * 255));
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((v) => Math.round(v * 255));
}

/** Only very light and very dark colours flip. */
const flips = (r, g, b) => {
  const l = hsl(r, g, b)[2];
  return l >= 0.78 || l <= 0.22;
};
/** White becomes #121212-ish, black becomes #f2f2f2-ish; tints keep their hue. */
function darkOf(r, g, b) {
  const [h, s, l] = hsl(r, g, b);
  const flipped = 0.07 + (1 - l) * 0.88;
  return rgb(h, Math.min(s, 0.55), flipped);
}

const vars = new Map(); // name -> [light rgb, dark rgb]
function varFor(r, g, b) {
  const key = `${r} ${g} ${b}`;
  let name = known.get(key);
  if (!name) {
    name = `--tc-${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    known.set(key, name);
  }
  vars.set(name, [[r, g, b], darkOf(r, g, b)]);
  return name;
}

const NAMED = { white: [255, 255, 255], black: [0, 0, 0] };

function convertValue(prop, value) {
  // Shadows stay dark in both themes.
  if (/shadow|filter/.test(prop)) return value;
  let out = value.replace(/#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g, (m, hex) => {
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
    if (!flips(r, g, b)) return m;
    return `rgb(var(${varFor(r, g, b)}))`;
  });
  out = out.replace(
    /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+%?)\s*)?\)/g,
    (m, r, g, b, a) => {
      [r, g, b] = [r, g, b].map(Number);
      if (!flips(r, g, b)) return m;
      const name = varFor(r, g, b);
      return a === undefined ? `rgb(var(${name}))` : `rgb(var(${name}) / ${a})`;
    },
  );
  out = out.replace(/(^|[\s,(])(white|black)(?=[\s,);!]|$)/g, (m, pre, word) => {
    const [r, g, b] = NAMED[word];
    return `${pre}rgb(var(${varFor(r, g, b)}))`;
  });
  return out;
}

const DECL = /([ \t]*)(--[\w-]+|[a-z-]+)(\s*:\s*)([^;{}]*?)(\s*)(?=;|\})/y;

/** Rewrites only declaration values: never selectors, comments or at-rule preludes. */
function convertCss(css) {
  let out = "";
  let i = 0;
  while (i < css.length) {
    if (css.startsWith("/*", i)) {
      const end = css.indexOf("*/", i + 2);
      const stop = end < 0 ? css.length : end + 2;
      out += css.slice(i, stop);
      i = stop;
      continue;
    }
    // A declaration is "prop: value;" or "prop: value" before "}", inside a block.
    DECL.lastIndex = i;
    const m = DECL.exec(css);
    const lineStart = i === 0 || css[i - 1] === "\n" || css[i - 1] === "{" || css[i - 1] === ";";
    if (m && lineStart && !/[{]/.test(m[4]) && looksLikeDeclaration(css, i + m[0].length)) {
      out += m[1] + m[2] + m[3] + convertValue(m[2], m[4]) + m[5];
      i += m[0].length;
      continue;
    }
    out += css[i];
    i++;
  }
  return out;
}
/** After the value comes ";" or "}" (a declaration), never "{" (that would be a selector). */
function looksLikeDeclaration(css, at) {
  return css[at] === ";" || css[at] === "}";
}

let changed = 0;
for (const file of FILES) {
  const before = readFileSync(file, "utf8");
  const after = convertCss(before);
  if (after !== before) {
    writeFileSync(file, after);
    changed++;
  }
}
// Keep variables from earlier runs that this run no longer saw being created.
try {
  const prev = readFileSync(OUT, "utf8");
  for (const m of prev.matchAll(/--tc-([0-9a-f]{6}):\s*(\d+) (\d+) (\d+);/g)) {
    const name = `--tc-${m[1]}`;
    if (!vars.has(name)) {
      const light = [m[2], m[3], m[4]].map(Number);
      vars.set(name, [light, darkOf(...light)]);
    }
  }
} catch {
  /* first run */
}
// Variables used by files that were converted on an earlier run.
for (const file of FILES) {
  for (const m of readFileSync(file, "utf8").matchAll(/var\((--tc-([0-9a-f]{6}))\)/g)) {
    if (!vars.has(m[1])) {
      const light = [0, 2, 4].map((k) => parseInt(m[2].slice(k, k + 2), 16));
      vars.set(m[1], [light, darkOf(...light)]);
    }
  }
}

const sorted = [...vars.entries()].sort(([a], [b]) => a.localeCompare(b));
const line = (name, c) => `  ${name}: ${c.join(" ")};`;
writeFileSync(
  OUT,
  `/* Generated by scripts/theme-colors.mjs. Do not edit by hand: change the stylesheets and run it again.
   Each --tc-* holds "r g b" for a near-white or near-black colour; dark mode flips its lightness. */
:root {
${sorted.map(([n, [l]]) => line(n, l)).join("\n")}
}
:root[data-theme="dark"] {
  color-scheme: dark;
${sorted.map(([n, [, d]]) => line(n, d)).join("\n")}
}
`,
);
console.log(`Converted ${changed} stylesheet(s); ${vars.size} theme colours in ${OUT}.`);
