// The sounds for messages and voice. They are played by the browser itself (no files to load),
// and each person picks their own, or adds one from their device. Kept in this browser only.

type Note = [freq: number, at: number, length: number, volume?: number];
interface Tone {
  label: string;
  wave: OscillatorType;
  notes: Note[];
}

export const TONES = {
  drop: {
    label: "Drop",
    wave: "sine",
    notes: [
      [880, 0, 0.09],
      [587, 0.07, 0.16],
    ],
  },
  soft: { label: "Soft", wave: "sine", notes: [[523, 0, 0.22, 0.7]] },
  chime: {
    label: "Chime",
    wave: "triangle",
    notes: [
      [784, 0, 0.16],
      [988, 0.09, 0.16],
      [1319, 0.18, 0.32],
    ],
  },
  bell: {
    label: "Bell",
    wave: "sine",
    notes: [
      [1175, 0, 0.6],
      [2350, 0, 0.35, 0.25],
    ],
  },
  knock: {
    label: "Knock",
    wave: "triangle",
    notes: [
      [196, 0, 0.07, 1.4],
      [196, 0.13, 0.07, 1.4],
    ],
  },
  up: {
    label: "Rise",
    wave: "sine",
    notes: [
      [440, 0, 0.12],
      [659, 0.1, 0.2],
    ],
  },
  down: {
    label: "Fall",
    wave: "sine",
    notes: [
      [659, 0, 0.12],
      [440, 0.1, 0.2],
    ],
  },
  pop: {
    label: "Pop",
    wave: "sine",
    notes: [
      [320, 0, 0.05, 1.3],
      [640, 0.03, 0.06],
    ],
  },
} satisfies Record<string, Tone>;
export type ToneId = keyof typeof TONES;
export type SoundChoice = ToneId | "own" | "none";

export const SOUND_EVENTS = {
  message: { label: "New message", start: "drop" },
  mention: { label: "Someone mentions or writes to you", start: "chime" },
  join: { label: "Someone joins voice", start: "up" },
  leave: { label: "Someone leaves voice", start: "down" },
} as const;
export type SoundEvent = keyof typeof SOUND_EVENTS;

export type NoiseMode = "krisp" | "basic" | "off";
export interface SoundSettings {
  volume: number;
  sounds: Record<SoundEvent, SoundChoice>;
  /** Sounds from their own device, as data URLs. */
  own: Partial<Record<SoundEvent, { name: string; url: string }>>;
  popups: boolean;
  desktop: boolean;
  noise: NoiseMode;
}

export const START_SETTINGS: SoundSettings = {
  volume: 0.6,
  sounds: { message: "drop", mention: "chime", join: "up", leave: "down" },
  own: {},
  popups: true,
  desktop: false,
  noise: "krisp",
};

const STORE = "mantra:sounds";
export const MAX_OWN_BYTES = 300_000;

/** Whatever was saved, with anything odd or missing put back to the start value. */
export function readSettings(raw: string | null): SoundSettings {
  let v: Partial<SoundSettings> = {};
  try {
    v = (JSON.parse(raw ?? "{}") ?? {}) as Partial<SoundSettings>;
  } catch {
    /* start fresh */
  }
  const out: SoundSettings = {
    ...START_SETTINGS,
    sounds: { ...START_SETTINGS.sounds },
    own: {},
  };
  if (typeof v.volume === "number") out.volume = Math.min(1, Math.max(0, v.volume));
  if (typeof v.popups === "boolean") out.popups = v.popups;
  if (typeof v.desktop === "boolean") out.desktop = v.desktop;
  if (v.noise === "krisp" || v.noise === "basic" || v.noise === "off") out.noise = v.noise;
  for (const e of Object.keys(SOUND_EVENTS) as SoundEvent[]) {
    const own = v.own?.[e];
    if (own && typeof own.url === "string" && own.url.startsWith("data:audio/"))
      out.own[e] = { name: String(own.name ?? "Your sound").slice(0, 60), url: own.url };
    const pick = v.sounds?.[e];
    if (pick === "none" || (pick === "own" && out.own[e]) || (pick && pick in TONES))
      out.sounds[e] = pick;
  }
  return out;
}

export function loadSettings() {
  try {
    return readSettings(localStorage.getItem(STORE));
  } catch {
    return readSettings(null);
  }
}

/** False when the browser has no room left (own sounds are the big part). */
export function storeSettings(s: SoundSettings) {
  try {
    localStorage.setItem(STORE, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

let audio: AudioContext | null = null;

export function playSound(event: SoundEvent, s: SoundSettings) {
  const pick = s.sounds[event];
  if (pick === "none" || s.volume <= 0) return;
  if (pick === "own") {
    const own = s.own[event];
    if (!own) return;
    const el = new Audio(own.url);
    el.volume = s.volume;
    void el.play().catch(() => {});
    // A long file shouldn't become background music.
    window.setTimeout(() => el.pause(), 5000);
    return;
  }
  try {
    audio ??= new AudioContext();
    const ctx = audio;
    void ctx.resume();
    const tone: Tone = TONES[pick];
    const t0 = ctx.currentTime + 0.01;
    for (const [freq, at, length, loud = 1] of tone.notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = tone.wave;
      osc.frequency.value = freq;
      const top = 0.22 * s.volume * loud;
      gain.gain.setValueAtTime(0.0001, t0 + at);
      gain.gain.exponentialRampToValueAtTime(Math.max(top, 0.0002), t0 + at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + length);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + at);
      osc.stop(t0 + at + length + 0.02);
    }
  } catch {
    /* no sound on this device */
  }
}
