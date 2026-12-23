import { Fragment, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Check, Send, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Avatar, ErrorNote, Spinner, timeAgo } from "./ui";
import {
  getSupportTicket,
  replySupportTicket,
  setSupportTicketStatus,
  type SupportTicket,
} from "@/lib/mantra/support.functions";
import { AccountSheet } from "./account-sheet";
import { useSiteRanks } from "./team-ranks";
import { ClaimBar, QuickReplies, RateTicket, StaffNotes } from "./ticket-tools";
import { topicInfo } from "@/lib/mantra/support-topics";

/** The same three states, in the words that fit who is reading. */
const statusLabel: Record<SupportTicket["status"], string> = {
  open: "We'll reply soon",
  answered: "We replied",
  closed: "Solved",
};
const staffStatusLabel: Record<SupportTicket["status"], string> = {
  open: "Needs a reply",
  answered: "Replied",
  closed: "Solved",
};
const statusTone: Record<SupportTicket["status"], string> = {
  open: "pending",
  answered: "active",
  closed: "",
};

export function TicketList({
  tickets,
  onOpen,
  showOpener = false,
}: {
  tickets: SupportTicket[];
  onOpen: (id: string) => void;
  showOpener?: boolean;
}) {
  return (
    <div className="card list">
      {tickets.map((t) => (
        <button key={t.id} className="list-row ticket-row" onClick={() => onOpen(t.id)}>
          <Avatar name={t.opener_name} src={t.opener_avatar_url} size={36} />
          <div className="list-grow">
            <strong>{t.subject}</strong>
            <small>
              #{t.number}, {topicInfo[t.topic]?.label ?? t.topic}
              {showOpener ? `, ${t.opener_name}` : ""}
              {showOpener && t.claimed_name && t.status !== "closed"
                ? `, handled by ${t.claimed_name}`
                : ""}
              {showOpener && t.rating ? (t.rating > 0 ? ", it helped" : ", it didn't help") : ""}
            </small>
          </div>
          <span className={`chip chip-${statusTone[t.status]}`}>
            {(showOpener ? staffStatusLabel : statusLabel)[t.status]}
          </span>
          <small className="muted hide-sm">{timeAgo(t.updated_at)}</small>
        </button>
      ))}
    </div>
  );
}

/** Replies staff send all the time. They land in the box, so they can still be edited. */
const QUICK_REPLIES: [string, string][] = [
  [
    "Need more info",
    "Thanks for reaching out! Could you send your workspace name or group ID, and what you see when it goes wrong?",
  ],
  [
    "Looking into it",
    "Thanks, we're looking into this now. We'll reply here as soon as we know more.",
  ],
  [
    "Reconnect the bot",
    "Please open the Admin portal in your workspace, then Discord bot, and run the /setup command shown there in your server. Let us know if that doesn't fix it.",
  ],
  ["PIN reset", "Your PIN is removed. You can sign in again now and set a new one in Settings."],
  [
    "All fixed",
    "This should be fixed now. Reply here if it happens again and we'll take another look.",
  ],
];

const dayOf = (iso: string) => new Date(iso).toDateString();
function dayLabel(iso: string) {
  const d = new Date(iso);
  if (d.toDateString() === new Date().toDateString()) return "Today";
  if (d.toDateString() === new Date(Date.now() - 86400000).toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });
}

/** Where a ticket is: sent, answered, solved. */
function TicketSteps({ status }: { status: SupportTicket["status"] }) {
  const at = status === "closed" ? 2 : status === "answered" ? 1 : 0;
  return (
    <ol className="ticket-steps" aria-label={statusLabel[status]}>
      {["Sent", "We replied", "Solved"].map((label, i) => (
        <li
          key={label}
          className={i < at || at === 2 ? "is-done" : i === at ? "is-now" : ""}
          aria-current={i === at ? "step" : undefined}
        >
          <span>{(i < at || at === 2) && <Check size={12} strokeWidth={3.5} />}</span>
          {label}
        </li>
      ))}
    </ol>
  );
}

/** One ticket's conversation, with a reply box. Used by Support Central and the admin portal. */
export function TicketThread({
  id,
  onBack,
  asStaff = false,
  accounts,
}: {
  id: string;
  onBack: () => void;
  asStaff?: boolean;
  /** Set for moderators and admins: lets them open the account behind the ticket. */
  accounts?: { myId: string; isAdmin: boolean } | undefined;
}) {
  const [account, setAccount] = useState<string | null>(null);
  const { can, myId } = useSiteRanks();
  // Junior Staff answer tickets; Staff and up close them.
  const maySolve = !asStaff || can("solve");
  const load = useServerFn(getSupportTicket);
  const reply = useServerFn(replySupportTicket);
  const setStatus = useServerFn(setSupportTicketStatus);
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["support-ticket", id],
    queryFn: () => load({ data: { id } }),
    refetchInterval: 8000,
  });
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const refresh = () => {
    client.invalidateQueries({ queryKey: ["support-ticket", id] });
    client.invalidateQueries({ queryKey: ["support-tickets"] });
  };
  const send = useMutation({
    mutationFn: async (close: boolean) => {
      await reply({ data: { id, content: text } });
      if (close) await setStatus({ data: { id, status: "closed" } });
      return close;
    },
    onSuccess: (close) => {
      setText("");
      if (close) toast.success("Replied and marked as solved.");
      refresh();
    },
  });
  const status = useMutation({
    mutationFn: (s: "open" | "closed") => setStatus({ data: { id, status: s } }),
    onSuccess: (_r, s) => {
      toast.success(s === "closed" ? "Marked as solved." : "Ticket reopened.");
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });

  const count = q.data?.messages.length ?? 0;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [count]);

  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <Spinner />;
  const { ticket, messages } = q.data;
  const closed = ticket.status === "closed";
  // Staff can write first; then nobody "opened" it.
  const wroteFirst = !!messages[0]?.from_staff;
  // Missing before the v16 database update, and on your own ticket.
  const teamTools = asStaff && ticket.claimed_by !== undefined && ticket.user_id !== myId;
  const taken = teamTools && !!ticket.claimed_by && ticket.claimed_by !== myId;

  return (
    <div className="page page-narrow ticket-view">
      <button className="text-link back-link" onClick={onBack}>
        <ArrowLeft size={14} /> All tickets
      </button>
      <div className="ticket-head">
        <div>
          <span className="eyebrow">
            Ticket #{ticket.number}, {topicInfo[ticket.topic]?.label ?? ticket.topic}
          </span>
          <h1>{ticket.subject}</h1>
          <p className="muted ticket-opener">
            <Avatar name={ticket.opener_name} src={ticket.opener_avatar_url} size={22} />
            {!wroteFirst
              ? `Opened by ${ticket.opener_name}`
              : asStaff
                ? `Mantra staff wrote to ${ticket.opener_name}`
                : "Mantra staff wrote to you"}{" "}
            {timeAgo(ticket.created_at)}
          </p>
        </div>
        <div className="page-actions">
          {asStaff && accounts && (
            <button className="btn btn-outline btn-sm" onClick={() => setAccount(ticket.user_id)}>
              <UserRound size={14} /> View account
            </button>
          )}
          {maySolve && (
            <button
              className={`btn ${closed ? "btn-outline" : "btn-light"} btn-sm`}
              disabled={status.isPending}
              onClick={() => status.mutate(closed ? "open" : "closed")}
            >
              {closed ? "Reopen" : "Mark as solved"}
            </button>
          )}
        </div>
      </div>
      {!asStaff && !wroteFirst && <TicketSteps status={ticket.status} />}

      {teamTools && !closed && <ClaimBar ticket={ticket} />}

      <div className="card chat">
        {messages.map((m, i) => {
          // Your own side sits on the right, the other side on the left.
          const own = m.from_staff === asStaff;
          return (
            <Fragment key={m.id}>
              {(i === 0 || dayOf(messages[i - 1]!.created_at) !== dayOf(m.created_at)) && (
                <span className="chat-day">{dayLabel(m.created_at)}</span>
              )}
              <div className={`msg ${m.from_staff ? "is-staff" : ""} ${own ? "is-own" : ""}`}>
                <Avatar name={m.author_name} src={m.author_avatar_url} size={34} />
                <div>
                  <div className="msg-head">
                    <strong>{m.author_name}</strong>
                    {m.from_staff && <span className="chip chip-active">Mantra staff</span>}
                    <small className="muted">
                      {new Date(m.created_at).toLocaleTimeString([], {
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </small>
                  </div>
                  <p>{m.content}</p>
                </div>
              </div>
            </Fragment>
          );
        })}
        <div ref={end} />
      </div>

      {closed && !asStaff ? (
        <RateTicket ticket={ticket} />
      ) : taken ? (
        <p className="muted">
          {closed
            ? `${ticket.claimed_name ?? "Someone"} solved this one.`
            : "Take it over to reply."}
        </p>
      ) : (
        <form
          className="card composer"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) send.mutate(false);
          }}
        >
          {asStaff && (
            <QuickReplies
              builtIn={QUICK_REPLIES}
              onPick={(body) => setText((t) => (t.trim() ? `${t.trimEnd()}\n\n${body}` : body))}
            />
          )}
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={asStaff ? "Reply as Mantra staff…" : "Write a reply…"}
            rows={2}
            maxLength={4000}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey))
                e.currentTarget.form?.requestSubmit();
            }}
          />
          <div className="composer-actions">
            {asStaff && maySolve && !closed && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={!text.trim() || send.isPending}
                onClick={() => send.mutate(true)}
              >
                <Check size={14} /> Send and mark solved
              </button>
            )}
            <button className="btn btn-light btn-sm" disabled={!text.trim() || send.isPending}>
              <Send size={14} /> Send
            </button>
          </div>
        </form>
      )}
      {send.error ? <ErrorNote error={send.error} /> : null}
      {teamTools && (
        <section className="card ticket-notes">
          <h2>Private notes</h2>
          <p className="muted">Only the Mantra team sees these.</p>
          <StaffNotes about={{ ticketId: ticket.id }} />
        </section>
      )}
      {accounts && <AccountSheet userId={account} {...accounts} onClose={() => setAccount(null)} />}
    </div>
  );
}
