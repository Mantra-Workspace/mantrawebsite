import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, CheckCheck, Headphones, LifeBuoy, MessageSquare, Send } from "lucide-react";
import { toast } from "sonner";
import { Avatar, Empty, ErrorNote, Spinner, timeAgo } from "@/components/mantra/ui";
import { useDisplayName } from "@/components/mantra/user-menu";
import { useRecords, useSaveRecord, useWorkspace } from "@/lib/mantra/hooks";
import type { Ticket, TicketMessage } from "@/lib/mantra/types";

export const Route = createFileRoute("/w/$workspaceId/support")({ component: SupportPage });

const statusLabel: Record<Ticket["status"], string> = {
  open: "Waiting on staff",
  answered: "Waiting on member",
  closed: "Closed",
};
const statusTone: Record<Ticket["status"], string> = {
  open: "pending",
  answered: "active",
  closed: "",
};

function SupportPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const tickets = useRecords<Ticket>("tickets", workspaceId, { refetchInterval: 15000 });
  const [tab, setTab] = useState<"active" | "finished">("active");
  const [openId, setOpenId] = useState<string | null>(null);
  const { name, avatar } = useDisplayName();
  const all = tickets.data ?? [];
  const active = all.filter((t) => t.status !== "closed");
  const finished = all.filter((t) => t.status === "closed");
  const list = tab === "active" ? active : finished;
  const current = all.find((t) => t.id === openId) ?? null;

  if (current) return <TicketView ticket={current} onBack={() => setOpenId(null)} />;

  return (
    <div className="page">
      <section className="portal-hero">
        <div className="portal-hero-top">
          <Avatar name={name} src={avatar} size={64} />
          <div>
            <span className="eyebrow">Support</span>
            <h1>
              Hey, <span className="grad-name">{name.split(" ")[0]}</span>
            </h1>
            <p>
              Tickets from {ws?.discord_guild_name ?? "your Discord server"}. Reply here or in
              Discord.
            </p>
          </div>
        </div>
        <div className="portal-stats">
          <div className="portal-stat">
            <Headphones size={17} />
            <strong>{all.filter((t) => t.status === "open").length}</strong>
            <span>Waiting on staff</span>
          </div>
          <div className="portal-stat">
            <MessageSquare size={17} />
            <strong>{all.filter((t) => t.status === "answered").length}</strong>
            <span>Waiting on member</span>
          </div>
          <div className="portal-stat">
            <CheckCheck size={17} />
            <strong>{finished.length}</strong>
            <span>Finished</span>
          </div>
        </div>
      </section>

      {!ws?.support_channel_id && (
        <div className="note note-info">
          <strong>Turn on tickets</strong>
          <span>
            Pick a support channel on the Bot page. Members then open tickets with /ticket and get a
            private thread there.
          </span>
        </div>
      )}

      <div className="section-row">
        <h2>Tickets</h2>
        <div className="segmented" role="tablist">
          <button
            role="tab"
            aria-selected={tab === "active"}
            className={tab === "active" ? "is-active" : ""}
            onClick={() => setTab("active")}
          >
            Active <span className="muted">{active.length}</span>
          </button>
          <button
            role="tab"
            aria-selected={tab === "finished"}
            className={tab === "finished" ? "is-active" : ""}
            onClick={() => setTab("finished")}
          >
            Finished <span className="muted">{finished.length}</span>
          </button>
        </div>
      </div>

      {tickets.error ? (
        <ErrorNote error={tickets.error} />
      ) : tickets.isPending ? (
        <Spinner />
      ) : !list.length ? (
        <Empty
          icon={<LifeBuoy size={22} />}
          title={tab === "active" ? "No open tickets" : "No finished tickets yet"}
          text={tab === "active" ? "You're all caught up." : "Closed tickets end up here."}
        />
      ) : (
        <div className="card list">
          {list.map((t) => (
            <button key={t.id} className="list-row ticket-row" onClick={() => setOpenId(t.id)}>
              <Avatar name={t.opener_name} src={t.opener_avatar_url} size={36} />
              <div className="list-grow">
                <strong>{t.subject}</strong>
                <small>
                  #{t.number} · {t.opener_name} · {t.category}
                </small>
              </div>
              <span className={`chip chip-${statusTone[t.status]}`}>{statusLabel[t.status]}</span>
              <small className="muted hide-sm">{timeAgo(t.updated_at)}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function TicketView({ ticket, onBack }: { ticket: Ticket; onBack: () => void }) {
  const { workspaceId } = Route.useParams();
  const { name, avatar } = useDisplayName();
  const messages = useRecords<TicketMessage>("ticket_messages", workspaceId, {
    refetchInterval: 5000,
  });
  const send = useSaveRecord("ticket_messages", workspaceId);
  const update = useSaveRecord("tickets", workspaceId);
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const thread = (messages.data ?? []).filter((m) => m.ticket_id === ticket.id);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [thread.length]);

  return (
    <div className="page page-narrow">
      <button className="text-link back-link" onClick={onBack}>
        <ArrowLeft size={14} /> All tickets
      </button>
      <div className="ticket-head">
        <div>
          <span className="eyebrow">
            Ticket #{ticket.number} · {ticket.category}
          </span>
          <h1>{ticket.subject}</h1>
          <p className="muted ticket-opener">
            <Avatar name={ticket.opener_name} src={ticket.opener_avatar_url} size={22} />
            Opened by {ticket.opener_name} {timeAgo(ticket.created_at)}
          </p>
        </div>
        <button
          className={`btn ${ticket.status === "closed" ? "btn-outline" : "btn-light"} btn-sm`}
          disabled={update.isPending}
          onClick={() =>
            update.mutate(
              {
                recordId: ticket.id,
                values: { status: ticket.status === "closed" ? "open" : "closed" },
              },
              {
                onSuccess: () =>
                  toast.success(ticket.status === "closed" ? "Ticket reopened." : "Ticket closed."),
              },
            )
          }
        >
          {ticket.status === "closed" ? "Reopen" : "Close ticket"}
        </button>
      </div>

      <div className="card chat">
        {messages.isPending ? (
          <Spinner />
        ) : !thread.length ? (
          <p className="muted pad">No messages yet.</p>
        ) : (
          thread.map((m) => (
            <div key={m.id} className={`msg ${m.from_staff ? "is-staff" : ""}`}>
              <Avatar name={m.author_name} src={m.author_avatar_url} size={34} />
              <div>
                <div className="msg-head">
                  <strong>{m.author_name}</strong>
                  {m.from_staff && <span className="chip chip-active">Staff</span>}
                  <small className="muted">
                    {timeAgo(m.created_at)}
                    {m.source === "dashboard" ? " · from dashboard" : ""}
                  </small>
                </div>
                <p>{m.content}</p>
              </div>
            </div>
          ))
        )}
        <div ref={end} />
      </div>

      {ticket.status !== "closed" && (
        <form
          className="card composer"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            send.mutate(
              {
                values: {
                  ticket_id: ticket.id,
                  author_name: name,
                  author_avatar_url: avatar,
                  content: text,
                  from_staff: true,
                  source: "dashboard",
                },
              },
              {
                onSuccess: () => {
                  setText("");
                  if (ticket.status === "open")
                    update.mutate({ recordId: ticket.id, values: { status: "answered" } });
                },
              },
            );
          }}
        >
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Write a reply. It's posted in the member's ticket thread."
            rows={2}
            maxLength={4000}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey))
                e.currentTarget.form?.requestSubmit();
            }}
          />
          <button className="btn btn-light btn-sm" disabled={!text.trim() || send.isPending}>
            <Send size={14} /> Reply
          </button>
        </form>
      )}
      {(send.error ?? update.error) ? <ErrorNote error={send.error ?? update.error} /> : null}
    </div>
  );
}
