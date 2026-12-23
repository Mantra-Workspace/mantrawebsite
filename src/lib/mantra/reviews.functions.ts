import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { requireSiteRole } from "./access.server";
import { fail } from "./people.server";
import { accountCard } from "./account-card.server";
import { serviceClient } from "./service.server";

// Reviews on the home page. An admin picks an account and can write down what that person said, but
// it only goes on the site once the person has read it, changed what they want, and agreed.

const id = z.string().uuid();
export type ReviewStatus = "asked" | "live" | "hidden" | "declined";
export interface SiteReview {
  id: string;
  user_id: string;
  name: string;
  avatar_url: string | null;
  title: string | null;
  body: string;
  status: ReviewStatus;
  position: number;
}

export const homeReviews = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { data } = await serviceClient()
      .from("site_reviews")
      .select("id, name, avatar_url, title, body")
      .eq("status", "live")
      .order("position")
      .order("created_at")
      .limit(12);
    return (data ?? []) as unknown as Pick<
      SiteReview,
      "id" | "name" | "avatar_url" | "title" | "body"
    >[];
  } catch {
    // The home page never breaks because of this.
    return [];
  }
});

export const adminReviews = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const { data, error } = await serviceClient()
      .from("site_reviews")
      .select("*")
      .order("position")
      .order("created_at");
    if (error) fail(error, "The reviews could not be loaded.");
    return data as unknown as SiteReview[];
  });

export const adminAskReview = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      userId: id,
      title: z.string().trim().max(80),
      body: z.string().trim().max(400),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const db = serviceClient();
    const who = await accountCard(data.userId);
    // Asking again always needs a new yes, also when the old one was already live.
    const { error } = await db.from("site_reviews").upsert(
      {
        user_id: data.userId,
        name: who.name,
        avatar_url: who.avatar_url,
        title: data.title || null,
        body: data.body,
        status: "asked",
        asked_by: context.userId,
        answered_at: null,
      },
      { onConflict: "user_id" },
    );
    if (error) fail(error, "The review could not be saved.");
    await db.from("notifications").insert({
      user_id: data.userId,
      kind: "info",
      title: "Can we show your review of Mantra?",
      body: "Read it, change what you like, and decide if it goes on our home page.",
      link: "/dashboard",
    });
    return { ok: true };
  });

export const adminSetReview = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      reviewId: id,
      do: z.enum(["hide", "show", "delete", "up", "down"]),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const db = serviceClient();
    if (data.do === "delete") {
      const { error } = await db.from("site_reviews").delete().eq("id", data.reviewId);
      if (error) fail(error, "The review could not be deleted.");
      return { ok: true };
    }
    if (data.do === "hide" || data.do === "show") {
      // Only something they agreed to can be shown again.
      const { error } = await db
        .from("site_reviews")
        .update({ status: data.do === "hide" ? "hidden" : "live" })
        .eq("id", data.reviewId)
        .eq("status", data.do === "hide" ? "live" : "hidden");
      if (error) fail(error, "The review could not be changed.");
      return { ok: true };
    }
    const { data: all, error } = await db
      .from("site_reviews")
      .select("id")
      .order("position")
      .order("created_at");
    if (error) fail(error);
    const ids = (all as unknown as { id: string }[]).map((r) => r.id);
    const at = ids.indexOf(data.reviewId);
    const to = data.do === "up" ? at - 1 : at + 1;
    if (at < 0 || to < 0 || to >= ids.length) return { ok: true };
    [ids[at], ids[to]] = [ids[to]!, ids[at]!];
    await Promise.all(
      ids.map((x, position) => db.from("site_reviews").update({ position }).eq("id", x)),
    );
    return { ok: true };
  });

/** My own review: the question, or the one that is live. */
export const myReview = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    const { data } = await serviceClient()
      .from("site_reviews")
      .select("id, name, avatar_url, title, body, status")
      .eq("user_id", context.userId)
      .maybeSingle();
    return (data as unknown as Omit<SiteReview, "user_id" | "position"> | null) ?? null;
  });

export const answerReview = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      yes: z.boolean(),
      title: z.string().trim().max(80),
      body: z.string().trim().max(400),
    }),
  )
  .handler(async ({ context, data }) => {
    if (data.yes && data.body.length < 5) throw new Error("Write a sentence or two first.");
    const { data: rows, error } = await serviceClient()
      .from("site_reviews")
      .update({
        status: data.yes ? "live" : "declined",
        answered_at: new Date().toISOString(),
        ...(data.yes ? { title: data.title || null, body: data.body } : {}),
      })
      .eq("user_id", context.userId)
      .in("status", data.yes ? ["asked"] : ["asked", "live", "hidden"])
      .select("id");
    if (error) fail(error, "Your answer could not be saved.");
    if (!(rows as unknown[] | null)?.length) throw new Error("There's nothing to answer any more.");
    return { ok: true };
  });
