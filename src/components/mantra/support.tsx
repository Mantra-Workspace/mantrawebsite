import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Send } from "lucide-react";
import { toast } from "@/lib/toast";
import { Avatar, ErrorNote, Field, Modal, Spinner, timeAgo } from "./ui";
import { Select } from "./controls";
import {
  getSupportTicket,
  openSupportTicket,
  replySupportTicket,
  setSupportTicketStatus,
  type SupportTicket,
} from "@/lib/mantra/support.functions";
import { SUPPORT_TOPICS, topicInfo, type SupportTopic } from "@/lib/mantra/support-topics";
import { GlassButton, GlassCard } from "@/components/liquid-glass";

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
    <GlassCard className="card list rounded-[20px]">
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
    </GlassCard>
  );
}

/** One ticket's conversation, with a reply box. Used by Support Central and the admin portal. */
export function TicketThread({
  id,
  onBack,
  asStaff = false,
}: {
  id: string;
  onBack: () => void;
  asStaff?: boolean;
}) {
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
    mutationFn: () => reply({ data: { id, content: text } }),
    onSuccess: () => {
      setText("");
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
        <GlassButton material="clear" type="submit"
          className={`btn ${closed ? "btn-outline" : "btn-light"} btn-sm`}
          disabled={status.isPending}
          onClick={() => status.mutate(closed ? "open" : "closed")}
        >
          {closed ? "Reopen" : asStaff ? "Close ticket" : "Mark as solved"}
        </GlassButton>
      </div>

      <GlassCard className="card chat rounded-[20px]">
        {messages.map((m) => (
          <div key={m.id} className={`msg ${m.from_staff ? "is-staff" : ""}`}>
            <Avatar name={m.author_name} src={m.author_avatar_url} size={34} />
            <div>
              <div className="msg-head">
                <strong>{m.author_name}</strong>
                {m.from_staff && <span className="chip chip-active">Mantra staff</span>}
                <small className="muted">{timeAgo(m.created_at)}</small>
              </div>
              <p>{m.content}</p>
            </div>
          </div>
        ))}
        <div ref={end} />
      </GlassCard>

      {closed && !asStaff ? (
        <p className="muted">This ticket is finished. Reopen it if you still need help.</p>
      ) : (
        <form
          className="card composer"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) send.mutate();
          }}
        >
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
          <GlassButton material="tinted" type="submit" className="btn btn-light btn-sm" disabled={!text.trim() || send.isPending}>
            <Send size={14} /> Send
          </GlassButton>
        </form>
      )}
      {send.error ? <ErrorNote error={send.error} /> : null}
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
    <Modal open={open} onClose={onClose} title="New ticket" description="Tell us what's going on.">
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
          <GlassButton material="tinted" type="submit" className="btn btn-light" disabled={run.isPending}>
            {run.isPending ? "Sending…" : "Send ticket"}
          </GlassButton>
        </div>
      </form>
    </Modal>
  );
}
