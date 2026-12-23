import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDown, ArrowUp, MessageSquareQuote, Plus } from "lucide-react";
import { toast } from "sonner";
import { AccountPicker, type Account } from "./admin-site";
import { confirmed } from "./blocks";
import { Avatar, Empty, ErrorNote, Field, Modal, Spinner } from "./ui";
import {
  adminAskReview,
  adminReviews,
  adminSetReview,
  answerReview,
  homeReviews,
  myReview,
} from "@/lib/mantra/reviews.functions";

/** On the home page. Shows nothing until there is a review. */
export function HomeReviews() {
  const load = useServerFn(homeReviews);
  const list = useQuery({
    queryKey: ["home-reviews"],
    queryFn: () => load(),
    staleTime: 300000,
  }).data;
  if (!list?.length) return null;
  return (
    <section className="section home-reviews" aria-label="Reviews">
      <h2>What people say</h2>
      <div className={`review-grid ${list.length < 3 ? "is-few" : ""}`}>
        {list.map((r) => (
          <figure key={r.id} className="review-card">
            <blockquote>{r.body}</blockquote>
            <figcaption>
              <Avatar name={r.name} src={r.avatar_url} size={40} />
              <span>
                <strong>{r.name}</strong>
                {r.title && <small>{r.title}</small>}
              </span>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

const STATUS = {
  asked: "Waiting for their yes",
  live: "On the home page",
  hidden: "Hidden",
  declined: "They said no",
} as const;

/** Admin portal: pick an account, write what they said, and they say yes or no. */
export function ReviewsTab() {
  const load = useServerFn(adminReviews);
  const askFn = useServerFn(adminAskReview);
  const setFn = useServerFn(adminSetReview);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["admin-reviews"], queryFn: () => load() });
  const [picking, setPicking] = useState(false);
  const [who, setWho] = useState<Account | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const again = () => {
    void client.invalidateQueries({ queryKey: ["admin-reviews"] });
    void client.invalidateQueries({ queryKey: ["home-reviews"] });
  };
  const ask = useMutation({
    mutationFn: () => askFn({ data: { userId: who!.id, title, body } }),
    onSuccess: () => {
      toast.success("Sent. It goes on the home page when they say yes.");
      setWho(null);
      again();
    },
    onError: (e) => toast.error(e.message),
  });
  const change = useMutation({
    mutationFn: (v: { reviewId: string; do: "hide" | "show" | "delete" | "up" | "down" }) =>
      setFn({ data: v }),
    onSuccess: again,
    onError: (e) => toast.error(e.message),
  });
  const list = q.data ?? [];
  return (
    <div className="portal-stack">
      <div className="section-row">
        <p className="muted">
          Pick an account and write down what they said. They read it, can change it, and say yes
          before anyone else sees it.
        </p>
        <button className="btn btn-light btn-sm" onClick={() => setPicking(true)}>
          <Plus size={14} /> Add a review
        </button>
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : q.isPending ? (
        <Spinner />
      ) : !list.length ? (
        <Empty
          icon={<MessageSquareQuote size={22} />}
          title="No reviews yet"
          text="The home page shows this section once the first one is live."
        />
      ) : (
        <div className="review-admin">
          {list.map((r, i) => (
            <div key={r.id} className="review-line">
              <Avatar name={r.name} src={r.avatar_url} size={40} />
              <div className="list-grow">
                <strong>{r.name}</strong>
                <small>{[r.title, STATUS[r.status]].filter(Boolean).join(", ")}</small>
                <p>{r.body || "Nothing written yet. They can fill it in."}</p>
                <div className="row-actions">
                  {(r.status === "live" || r.status === "hidden") && (
                    <button
                      className="btn btn-outline btn-sm"
                      disabled={change.isPending}
                      onClick={() =>
                        change.mutate({ reviewId: r.id, do: r.status === "live" ? "hide" : "show" })
                      }
                    >
                      {r.status === "live" ? "Hide" : "Show"}
                    </button>
                  )}
                  <button
                    className="btn btn-ghost btn-sm bad"
                    disabled={change.isPending}
                    onClick={() =>
                      void confirmed(`Delete ${r.name}'s review?`, {
                        confirmLabel: "Delete",
                        danger: true,
                      }).then((ok) => ok && change.mutate({ reviewId: r.id, do: "delete" }))
                    }
                  >
                    Delete
                  </button>
                </div>
              </div>
              <button
                className="icon-btn"
                aria-label={`Move ${r.name} up`}
                disabled={!i || change.isPending}
                onClick={() => change.mutate({ reviewId: r.id, do: "up" })}
              >
                <ArrowUp size={15} />
              </button>
              <button
                className="icon-btn"
                aria-label={`Move ${r.name} down`}
                disabled={i === list.length - 1 || change.isPending}
                onClick={() => change.mutate({ reviewId: r.id, do: "down" })}
              >
                <ArrowDown size={15} />
              </button>
            </div>
          ))}
        </div>
      )}
      <Modal
        open={picking}
        onClose={() => setPicking(false)}
        title="Whose review?"
        description="Pick someone who has signed in to Mantra. Their name and picture come from their account."
      >
        <AccountPicker
          exclude={new Set(list.map((r) => r.user_id))}
          onPick={(a) => {
            setPicking(false);
            setTitle("");
            setBody("");
            setWho(a);
          }}
        />
      </Modal>
      <Modal
        open={!!who}
        onClose={() => setWho(null)}
        title={`${who?.display_name ?? "Their"} review`}
        description="They can change every word before saying yes."
      >
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            ask.mutate();
          }}
        >
          <Field
            label="What they said"
            hint="Use their own words, or leave it empty and let them write it."
          >
            <textarea
              rows={4}
              maxLength={400}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </Field>
          <Field label="Under their name (optional)">
            <input
              maxLength={80}
              value={title}
              placeholder="Owner of Harbor Cafe"
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <div className="form-actions">
            <button className="btn btn-light" disabled={ask.isPending}>
              Send to them
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

/** On someone's own dashboard: Mantra would like to show their review. */
export function ReviewAsk() {
  const load = useServerFn(myReview);
  const answerFn = useServerFn(answerReview);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["my-review"], queryFn: () => load(), staleTime: 60000 });
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const answer = useMutation({
    mutationFn: (yes: boolean) => answerFn({ data: { yes, title, body } }),
    onSuccess: (_r, yes) => {
      toast.success(yes ? "Thank you! It's on the home page." : "Okay, it won't be shown.");
      setOpen(false);
      void client.invalidateQueries({ queryKey: ["my-review"] });
      void client.invalidateQueries({ queryKey: ["home-reviews"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const r = q.data;
  if (r?.status !== "asked") return null;
  return (
    <>
      <button
        type="button"
        className="card start-card review-ask"
        onClick={() => {
          setTitle(r.title ?? "");
          setBody(r.body);
          setOpen(true);
        }}
      >
        <span className="list-grow">
          <strong>Can we show your review?</strong>
          <small>Read it, change what you like, and decide.</small>
        </span>
        <span className="btn btn-outline btn-sm">Read it</span>
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Your review of Mantra"
        description="If you agree, it's on our home page with your name and picture. You can take it down any time in your settings."
      >
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            answer.mutate(true);
          }}
        >
          <Field label="In your words">
            <textarea
              rows={5}
              required
              minLength={5}
              maxLength={400}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </Field>
          <Field label="Under your name (optional)">
            <input
              maxLength={80}
              value={title}
              placeholder="Owner of Harbor Cafe"
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={answer.isPending}
              onClick={() => answer.mutate(false)}
            >
              No thanks
            </button>
            <button className="btn btn-light" disabled={answer.isPending || body.trim().length < 5}>
              Yes, show it
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

/** In settings: your live review, and a way to take it back. */
export function MyReviewSetting() {
  const load = useServerFn(myReview);
  const answerFn = useServerFn(answerReview);
  const client = useQueryClient();
  const r = useQuery({ queryKey: ["my-review"], queryFn: () => load(), staleTime: 60000 }).data;
  const stop = useMutation({
    mutationFn: () => answerFn({ data: { yes: false, title: "", body: "" } }),
    onSuccess: () => {
      toast.success("Your review is off the home page.");
      void client.invalidateQueries({ queryKey: ["my-review"] });
      void client.invalidateQueries({ queryKey: ["home-reviews"] });
    },
    onError: (e) => toast.error(e.message),
  });
  if (r?.status !== "live") return null;
  return (
    <section className="settings-group">
      <h2 className="settings-title">Your review</h2>
      <div className="card start-card">
        <div className="list-grow">
          <strong>It's on the Mantra home page</strong>
          <p className="muted">{r.body}</p>
        </div>
        <button
          className="btn btn-outline btn-sm"
          disabled={stop.isPending}
          onClick={() =>
            void confirmed("Take your review down?", { confirmLabel: "Take it down" }).then(
              (ok) => ok && stop.mutate(),
            )
          }
        >
          Take it down
        </button>
      </div>
    </section>
  );
}
