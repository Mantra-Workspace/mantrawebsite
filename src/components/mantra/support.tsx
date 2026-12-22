import { Fragment, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  Check,
  LifeBuoy,
  Lightbulb,
  MessageSquareText,
  Send,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { Avatar, ErrorNote, Field, Modal, Spinner, timeAgo } from "./ui";
import { Select } from "./controls";
import {
  getSupportTicket,
  openSupportTicket,
  replySupportTicket,
  setSupportTicketStatus,
  type SupportTicket,
} from "@/lib/mantra/support.functions";
import { AccountSheet } from "./account-sheet";
import {
  SUPPORT_TOPICS,
  topicInfo,
  topicTips,
  type SupportTopic,
} from "@/lib/mantra/support-topics";

export const statusLabel: Record<SupportTicket["status"], string> = {
  open: "Waiting on staff",
  answered: "Staff replied",
  closed: "Finished",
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
            </small>
          </div>
          <span className={`chip chip-${statusTone[t.status]}`}>{statusLabel[t.status]}</span>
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
    "Please open Integrations in your workspace, make a new link code and run /setup with it in your server. Let us know if that doesn't fix it.",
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

/** Where a ticket is: sent, answered, finished. */
function TicketSteps({ status }: { status: SupportTicket["status"] }) {
  const at = status === "closed" ? 2 : status === "answered" ? 1 : 0;
  return (
    <ol className="ticket-steps" aria-label={statusLabel[status]}>
      {["Sent", "Staff replied", "Finished"].map((label, i) => (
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
      if (close) toast.success("Replied and closed.");
      refresh();
    },
  });
  const status = useMutation({
    mutationFn: (s: "open" | "closed") => setStatus({ data: { id, status: s } }),
    onSuccess: (_r, s) => {
      toast.success(s === "closed" ? "Ticket closed." : "Ticket reopened.");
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
            Opened by {ticket.opener_name} {timeAgo(ticket.created_at)}
          </p>
        </div>
        <div className="page-actions">
          {asStaff && accounts && (
            <button className="btn btn-outline btn-sm" onClick={() => setAccount(ticket.user_id)}>
              <UserRound size={14} /> View account
            </button>
          )}
          <button
            className={`btn ${closed ? "btn-outline" : "btn-light"} btn-sm`}
            disabled={status.isPending}
            onClick={() => status.mutate(closed ? "open" : "closed")}
          >
            {closed ? "Reopen" : asStaff ? "Close ticket" : "Mark as solved"}
          </button>
        </div>
      </div>
      {!asStaff && <TicketSteps status={ticket.status} />}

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
        <p className="muted">This ticket is finished. Reopen it if you still need help.</p>
      ) : (
        <form
          className="card composer"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) send.mutate(false);
          }}
        >
          {asStaff && (
            <div className="quick-replies" role="group" aria-label="Quick replies">
              <MessageSquareText size={15} aria-hidden="true" />
              {QUICK_REPLIES.map(([label, body]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setText((t) => (t.trim() ? `${t.trimEnd()}\n\n${body}` : body))}
                >
                  {label}
                </button>
              ))}
            </div>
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
            {asStaff && !closed && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={!text.trim() || send.isPending}
                onClick={() => send.mutate(true)}
              >
                <Check size={14} /> Send and close
              </button>
            )}
            <button className="btn btn-light btn-sm" disabled={!text.trim() || send.isPending}>
              <Send size={14} /> Send
            </button>
          </div>
        </form>
      )}
      {send.error ? <ErrorNote error={send.error} /> : null}
      {accounts && <AccountSheet userId={account} {...accounts} onClose={() => setAccount(null)} />}
    </div>
  );
}

export function NewTicketModal({
  open,
  onClose,
  topic,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  topic: SupportTopic;
  onCreated: (id: string) => void;
}) {
  const create = useServerFn(openSupportTicket);
  const client = useQueryClient();
  const [picked, setPicked] = useState<SupportTopic>(topic);
  useEffect(() => setPicked(topic), [topic, open]);
  const run = useMutation({
    mutationFn: (v: { subject: string; message: string }) =>
      create({ data: { topic: picked, ...v } }),
    onSuccess: ({ id }) => {
      client.invalidateQueries({ queryKey: ["support-tickets"] });
      toast.success("Sent. We'll reply here.");
      onClose();
      onCreated(id);
    },
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      pill={
        <>
          <LifeBuoy size={16} /> Request
        </>
      }
      title="New ticket"
      description="Tell us what's going on."
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          run.mutate({ subject: String(f.get("subject")), message: String(f.get("message")) });
        }}
      >
        <Field label="Topic">
          <Select
            label="Topic"
            value={picked}
            onChange={setPicked}
            options={SUPPORT_TOPICS.map((t) => ({
              value: t,
              label: topicInfo[t].label,
              hint: topicInfo[t].text,
            }))}
          />
        </Field>
        <p className="topic-tip" key={picked}>
          <Lightbulb size={16} aria-hidden="true" />
          <span>
            {topicTips[picked]}{" "}
            <Link to="/help" className="link">
              Open the Docs
            </Link>
          </span>
        </p>
        <Field label="Subject">
          <input
            name="subject"
            required
            minLength={2}
            maxLength={120}
            placeholder="Short summary"
          />
        </Field>
        <Field label="Message" hint="Include your workspace name or group ID if it's about one.">
          <textarea name="message" rows={5} required minLength={5} maxLength={4000} />
        </Field>
        {run.error && <ErrorNote error={run.error} />}
        <div className="form-actions">
          <button className="btn btn-light" disabled={run.isPending}>
            {run.isPending ? "Sending…" : "Send ticket"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
