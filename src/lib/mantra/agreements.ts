// The agreement people on the Mantra team sign before they start.
// Shared by the server, the admin portal and the page where people sign.

export type AgreementStatus = "waiting" | "signed" | "declined" | "cancelled";

/** Drawn: every stroke is x, y, x, y... on a 600 by 200 sheet. Typed: their Discord username. */
export type Signature = { kind: "typed" } | { kind: "drawn"; strokes: number[][] };
export const PAD = { width: 600, height: 200 };

export type AgreementDoc = { version: number; title: string; body: string };

/** What someone ticks right above their signature. Kept with the signed copy. */
export const TICKS = [
  "I've read the whole agreement and I agree to it.",
  "I understand this is volunteer work and there are no payments right now.",
  "I'm 13 or older.",
];

/**
 * One row per person, from a list with the newest first. Someone who signs again shows up once,
 * and taking back a new request leaves the copy they signed before.
 */
export function onePerPerson<T extends { user_id: string; status: AgreementStatus }>(rows: T[]) {
  const people = new Map<string, T>();
  for (const row of rows) {
    const shown = people.get(row.user_id);
    if (!shown || (shown.status === "cancelled" && row.status === "signed"))
      people.set(row.user_id, row);
  }
  return [...people.values()];
}

/** Turns a drawn signature into an SVG path. */
export const signaturePath = (strokes: number[][]) =>
  strokes
    .map((s) => {
      let d = `M${s[0]} ${s[1]}`;
      // A single dot still has to be visible.
      if (s.length < 4) return `${d}h1`;
      for (let i = 2; i + 1 < s.length; i += 2) d += `L${s[i]} ${s[i + 1]}`;
      return d;
    })
    .join("");

/** Enough of a drawing to be a signature, instead of one stray tap. */
export const isDrawn = (strokes: number[][]) => strokes.reduce((n, s) => n + s.length, 0) >= 16;

/** Used until an admin saves their own version. Raise the number when this text changes. */
export const DEFAULT_AGREEMENT: AgreementDoc = {
  version: 2,
  title: "Mantra Team Agreement",
  body: `This is an agreement between you and Mantra, which is made by byDeer, Milo and Freshway. It says what you can expect from us and what we expect from you. Read all of it before you sign.

# 1. Your role
* You start on trial. We look at how it goes before you become a full member of the team.
* You help with the work of your department, like answering tickets or handling cases.
* Follow the guides from your training, and ask an admin when you're not sure.

# 2. No payments
* Being on the team is volunteer work. There are no payments right now.
* That means no money, no Robux, no gift cards and no other pay for your time.
* This is not a job or an employment contract, and signing it doesn't promise you a paid job later.
* A free plan, a role or a gift is a thank you. It isn't pay, and it can stop.
* If paid roles ever open, you get a new agreement first. It wouldn't pay for work you did before it.
* Never ask people for money, Robux or gifts for your help.

# 3. Your time
* You choose when you help. There are no fixed hours.
* School, work, family and your health always come first.
* Tell the team when you're going to be away for a while.
* If you're away for a long time without telling us, we can take your role back.

# 4. How you treat people
* Be kind and patient, also when someone is rude to you.
* No bullying, hate, threats or sexual comments, in public or in private.
* Don't argue with people in tickets or in chat. Pass it to an admin.

# 5. Private information
* What you see in tickets, cases, accounts and team channels stays inside the team.
* Don't share screenshots, names, messages or plans with anyone outside the team.
* Only look things up when you need them for your work.
* Don't keep copies for yourself.
* This also counts after you leave the team.

# 6. Your account and access
* Your access is only for you. Never share your account or let someone else use it.
* Turn on two-step verification on Discord and Roblox.
* Never ask anyone for a password, a login code or a cookie.
* Tell an admin right away if you think someone got into your account.

# 7. Being fair
* Don't handle a ticket or case about yourself, a friend or someone you have a problem with.
* Don't use your role to get something for yourself, or to help a friend skip the rules.
* Write honest reasons and add real proof.
* Tell an admin when you made a mistake. Everyone makes them.

# 8. Speaking for Mantra
* Don't promise refunds, plans, features or dates unless an admin said it's okay.
* Don't make announcements for Mantra unless you were asked to.
* You can tell people you're on the Mantra team for as long as you are.

# 9. When something is serious
* Tell an admin right away about scams, threats, or anyone who might be in danger.
* Never try to solve something like that on your own.
* If someone is in danger right now, tell them to call their local emergency number.

# 10. What you make for the team
* Guides, texts and other things you make for Mantra can still be used by Mantra after you leave.
* Only share things you made yourself or are allowed to use.

# 11. The rules that already count
* The Mantra Terms of Service and Privacy Policy count for you too.
* So do the rules of Discord and Roblox.
* You must be at least 13.

# 12. If you break this agreement
* Most of the time we talk to you first or give you a warning.
* For serious things we can take your role and access away right away, like sharing private information, scamming or misusing your tools.
* We tell you why, unless that would put someone at risk.

# 13. Leaving
* You can stop at any time and you don't need a reason. Just tell an admin.
* We can also end your role. We'll tell you when we do.
* Your access stops when you leave. The part about private information still counts.

# 14. Changes
* If this agreement changes in a way that matters, we ask you to sign the new version.
* You always keep a copy of the version you signed.

# 15. Your signature
* You sign this online. By signing, you say that you mean it the same way as a signature on paper.
* We keep your Discord username, your signature, the date and the text you signed.
* Only you and Mantra admins can see it.
* You can say no. You just can't work on the team without signing.`,
};
