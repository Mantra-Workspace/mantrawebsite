import type { QuotaMode } from "./types";

/** 1 minute in game is worth 3 points, and so is 1 counted Discord message. */
export const POINTS_PER_MINUTE = 3;
export const POINTS_PER_MESSAGE = 3;

export const QUOTA_MODES: { value: QuotaMode; label: string; hint: string }[] = [
  { value: "game", label: "Gameplay", hint: "Minutes in game count" },
  { value: "discord", label: "Discord messages", hint: "Messages in your server count" },
  { value: "both", label: "Both", hint: "Gameplay and messages add up" },
];

export const formatPoints = (n: number) => n.toLocaleString("en-US");
