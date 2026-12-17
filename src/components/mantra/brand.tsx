import type { SVGProps } from "react";

/** The Mantra "N" mark, traced from the brand logo. */
export const MANTRA_PATH =
  "M295 18Q295 0 313 0L530 0Q548 0 558 12L800 300C820 325 870 320 875 282L875 107Q875 7 975 7L1250 7Q1265 7 1265 22L1265 387Q1265 402 1250 402L1005 402Q975 402 975 432L975 747Q975 762 960 762L740 762Q728 762 720 752L470 462C450 437 392 440 390 482L390 652Q390 757 285 757L18 757Q0 757 0 739L0 380Q0 362 18 362L265 362Q295 362 295 332Z";

export function MantraMark({ size = 28, ...props }: { size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 1265 762"
      width={size}
      height={(size * 762) / 1265}
      fill="currentColor"
      aria-hidden="true"
      {...props}
    >
      <path d={MANTRA_PATH} />
    </svg>
  );
}

/** Compact logo for navigation: mark, wordmark and beta tag. */
export function Brand({ size = 26, label = true }: { size?: number; label?: boolean }) {
  return (
    <span className="brand">
      <MantraMark size={size} />
      {label && (
        <>
          <span className="brand-word">Mantra</span>
          <span className="brand-beta">Beta 1.0</span>
        </>
      )}
    </span>
  );
}

/** Full logo lockup: mark, "Mantra", and "Workspace" with the beta tag underneath. */
export function BrandLockup({ size = 92 }: { size?: number }) {
  return (
    <span className="brand-lockup">
      <MantraMark size={size} />
      <span className="lockup-text">
        <span className="lockup-word">Mantra</span>
        <span className="lockup-sub">
          Workspace <span className="brand-beta">Beta 1.0</span>
        </span>
      </span>
    </span>
  );
}

export function DiscordIcon({ size = 22 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={(size * 20) / 24}
      viewBox="0 0 24 20"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M20.4 1.7A20 20 0 0 0 15.5.2l-.6 1.2a18 18 0 0 0-5.8 0L8.5.2A20 20 0 0 0 3.6 1.7C.5 6.3-.3 10.8.1 15.2a20 20 0 0 0 6 3l1.2-2a12 12 0 0 1-1.9-.9l.5-.4a14 14 0 0 0 12.2 0l.5.4a12 12 0 0 1-1.9.9l1.2 2a20 20 0 0 0 6-3c.5-5.1-.8-9.5-3.6-13.5ZM8 12.5c-1.2 0-2.1-1.1-2.1-2.4S6.8 7.7 8 7.7s2.1 1.1 2.1 2.4-.9 2.4-2.1 2.4Zm8 0c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.1 1.1 2.1 2.4-.9 2.4-2.1 2.4Z" />
    </svg>
  );
}

/** Roblox-style tilted tile (generic shape, not the trademarked wordmark). */
export function RobloxIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M5.2 1.5 22.5 6.2 17.8 23.5.5 18.8 5.2 1.5Zm5.1 8.2-.9 3.6 3.6.9.9-3.6-3.6-.9Z"
      />
    </svg>
  );
}
