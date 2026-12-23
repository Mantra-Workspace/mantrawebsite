import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { toast } from "sonner";
import { confirmed } from "./blocks";
import { useSiteRanks } from "./team-ranks";
import { ErrorNote, Field, Modal, timeAgo } from "./ui";
import type { SupportTicket } from "@/lib/mantra/support.functions";
import {
  addNote,
  claimTicket,
  deleteNote,
  deleteReply,
  listNotes,
  listReplies,
  rateTicket,
  saveReply,
  type NoteAbout,
  type SavedReply,
} from "@/lib/mantra/support-team.functions";

function useRefreshTickets(id: string) {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["support-ticket", id] }),
      client.invalidateQueries({ queryKey: ["support-tickets"] }),
    ]);
}

/** Who is handling this ticket, with a button to take it or let it go. */
export function ClaimBar({ ticket }: { ticket: SupportTicket }) {
  const { myId } = useSiteRanks();
  const claim = useServerFn(claimTicket);
  const refresh = useRefreshTickets(ticket.id);
  const run = useMutation({
    mutationFn: (how: "claim" | "takeover" | "release") =>
      claim({ data: { id: ticket.id, how, from: ticket.claimed_by ?? null } }),
    onError: (e) => toast.error(e.message),
    onSettled: refresh,
  });
  const by = ticket.claimed_by;
  const mine = !!by && by === myId;
  const name = ticket.claimed_name ?? "Someone";
  return (
    <div className="card claim-bar">
      <span role="status">
        <strong>
          {mine ? "You're handling this" : by ? `${name} is handling this` : "Nobody has this yet"}
        </strong>
        <small>
          {mine
            ? "Others can see it's yours, so they won't answer it too."
            : by
              ? "Take it over if you want to answer instead."
              : "Take it, or just reply and it's yours."}
        </small>
      </span>
      <button
        type="button"
        className="btn btn-outline btn-sm"
        disabled={run.isPending}
        onClick={() => {
          if (mine) return run.mutate("release");
          if (!by) return run.mutate("claim");
          void confirmed(`Take this over from ${name}?`, {
            body: "They may be writing an answer right now, so check with them first.",
            confirmLabel: "Take over",
          }).then((ok) => ok && run.mutate("takeover"));
        }}
      >
        {mine ? "Let it go" : by ? "Take over" : "Take this ticket"}
      </button>
    </div>
  );
}

/** Asks the person who opened a solved ticket whether it helped. */
export function RateTicket({ ticket }: { ticket: SupportTicket }) {
  const rate = useServerFn(rateTicket);
  const refresh = useRefreshTickets(ticket.id);
  const run = useMutation({
    mutationFn: (good: boolean) => rate({ data: { id: ticket.id, good } }),
    onSuccess: () => toast.success("Thanks for telling us."),
    onError: (e) => toast.error(e.message),
    onSettled: refresh,
  });
  return (
    <div className="card claim-bar">
      <span>
        <strong>{ticket.rating ? "Thanks for telling us" : "Did we help?"}</strong>
        <small>This ticket is solved. Reopen it if you still need help.</small>
      </span>
      <div className="rate-buttons">
        {([true, false] as const).map((good) => {
          const on = ticket.rating === (good ? 1 : -1);
          const Icon = good ? ThumbsUp : ThumbsDown;
          return (
            <button
              key={String(good)}
              type="button"
              className={`btn ${on ? "btn-light" : "btn-outline"} btn-sm`}
              aria-pressed={on}
              disabled={run.isPending}
              onClick={() => !on && run.mutate(good)}
            >
              <Icon size={14} /> {good ? "Yes" : "No"}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Notes only the Mantra team can see, on a ticket or an account. */
export function StaffNotes({ about }: { about: NoteAbout }) {
  const load = useServerFn(listNotes);
  const add = useServerFn(addNote);
  const remove = useServerFn(deleteNote);
  const { myId, can } = useSiteRanks();
  const client = useQueryClient();
  const key = ["staff-notes", "ticketId" in about ? about.ticketId : about.userId];
  const notes = useQuery({ queryKey: key, queryFn: () => load({ data: { about } }) });
  const [text, setText] = useState("");
  const refresh = () => client.invalidateQueries({ queryKey: key });
  const save = useMutation({
    mutationFn: () => add({ data: { about, content: text } }),
    onSuccess: () => {
      setText("");
      return refresh();
    },
  });
  const del = useMutation({
    mutationFn: (noteId: string) => remove({ data: { about, noteId } }),
    onError: (e) => toast.error(e.message),
    onSettled: refresh,
  });
  if (notes.error) return <ErrorNote error={notes.error} />;
  return (
    <div className="staff-notes">
      {notes.data?.map((n) => (
        <div key={n.id} className="staff-note">
          <p>{n.content}</p>
          <small>
            {n.author_name}, {timeAgo(n.created_at)}
            {(n.author_id === myId || can("admin")) && (
              <button
                type="button"
                disabled={del.isPending}
                onClick={() =>
                  void confirmed("Delete this note?", {
                    body: "It's gone for the whole team.",
                    confirmLabel: "Delete note",
                    danger: true,
                  }).then((ok) => ok && del.mutate(n.id))
                }
              >
                Delete
              </button>
            )}
          </small>
        </div>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) save.mutate();
        }}
      >
        <textarea
          value={text}
          rows={2}
          maxLength={2000}
          placeholder="Write a note for the team"
          aria-label="Write a note for the team"
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn btn-outline btn-sm" disabled={!text.trim() || save.isPending}>
          {save.isPending ? "Saving…" : "Add note"}
        </button>
      </form>
      {save.error && <ErrorNote error={save.error} />}
    </div>
  );
}

/** Buttons that put a ready answer in the reply box: the team's own first. */
export function QuickReplies({
  builtIn,
  onPick,
}: {
  builtIn: [string, string][];
  onPick: (text: string) => void;
}) {
  const load = useServerFn(listReplies);
  const { can } = useSiteRanks();
  const [managing, setManaging] = useState(false);
  // Before the v16 update there are none, and only the built-in ones show.
  const saved = useQuery({ queryKey: ["saved-replies"], queryFn: () => load(), retry: false });
  const all: [string, string, string][] = [
    ...(saved.data ?? []).map((r): [string, string, string] => [r.id, r.title, r.content]),
    ...builtIn.map(([t, c]): [string, string, string] => [t, t, c]),
  ];
  return (
    <div className="reply-bar">
      <div className="quick-replies" role="group" aria-label="Quick replies">
        {all.map(([key, title, content]) => (
          <button key={key} type="button" title={content} onClick={() => onPick(content)}>
            {title}
          </button>
        ))}
      </div>
      {can("solve") && saved.data && (
        <button type="button" className="text-link" onClick={() => setManaging(true)}>
          Edit replies
        </button>
      )}
      <Modal
        open={managing}
        onClose={() => setManaging(false)}
        title="Saved replies"
        description="Answers your team uses a lot. Everyone on the team can use them."
      >
        <ManageReplies list={saved.data ?? []} />
      </Modal>
    </div>
  );
}

function ManageReplies({ list }: { list: SavedReply[] }) {
  const save = useServerFn(saveReply);
  const remove = useServerFn(deleteReply);
  const client = useQueryClient();
  const [edit, setEdit] = useState<{ id: string | null; title: string; content: string } | null>(
    null,
  );
  const refresh = () => client.invalidateQueries({ queryKey: ["saved-replies"] });
  const run = useMutation({
    mutationFn: () =>
      save({
        data: {
          ...(edit!.id ? { replyId: edit!.id } : {}),
          title: edit!.title,
          content: edit!.content,
        },
      }),
    onSuccess: () => {
      toast.success("Reply saved.");
      setEdit(null);
      return refresh();
    },
  });
  const del = useMutation({
    mutationFn: (replyId: string) => remove({ data: { replyId } }),
    onError: (e) => toast.error(e.message),
    onSettled: refresh,
  });
  if (edit)
    return (
      // This sits inside the reply box's form, so it can't be a form itself.
      <div className="contact-form">
        <Field label="Short name">
          <input
            value={edit.title}
            maxLength={40}
            autoFocus
            placeholder="Link your group"
            onChange={(e) => setEdit({ ...edit, title: e.target.value })}
          />
        </Field>
        <Field label="Answer" hint="It lands in the reply box, so you can still change it.">
          <textarea
            value={edit.content}
            rows={5}
            maxLength={2000}
            onChange={(e) => setEdit({ ...edit, content: e.target.value })}
          />
        </Field>
        {run.error && <ErrorNote error={run.error} />}
        <div className="contact-foot">
          <button type="button" className="btn btn-ghost" onClick={() => setEdit(null)}>
            Back
          </button>
          <button
            type="button"
            className="btn btn-light"
            disabled={!edit.title.trim() || !edit.content.trim() || run.isPending}
            onClick={() => run.mutate()}
          >
            {run.isPending ? "Saving…" : "Save reply"}
          </button>
        </div>
      </div>
    );
  return (
    <div className="contact-form">
      {!list.length && <p className="muted">No saved replies yet.</p>}
      {!!list.length && (
        <div className="reply-list">
          {list.map((r) => (
            <div key={r.id}>
              <span>
                <strong>{r.title}</strong>
                <small>{r.content}</small>
              </span>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                aria-label={`Change ${r.title}`}
                onClick={() => setEdit(r)}
              >
                Change
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-label={`Delete ${r.title}`}
                disabled={del.isPending}
                onClick={() =>
                  void confirmed(`Delete ${r.title}?`, {
                    body: "Nobody on the team can use it any more.",
                    confirmLabel: "Delete reply",
                    danger: true,
                  }).then((ok) => ok && del.mutate(r.id))
                }
              >
                Delete
              </button>
            </div>
          ))}
        </div>
      )}
      <button
        type="button"
        className="btn btn-light reply-new"
        onClick={() => {
          run.reset();
          setEdit({ id: null, title: "", content: "" });
        }}
      >
        New reply
      </button>
    </div>
  );
}
