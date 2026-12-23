import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { Select } from "./controls";
import { Avatar, Empty, ErrorNote, Field, Modal, Spinner } from "./ui";
import { SUPPORT_TOPICS, topicInfo, type SupportTopic } from "@/lib/mantra/support-topics";
import { contactPerson, findToContact, type ContactPerson } from "@/lib/mantra/support.functions";

type To = Pick<ContactPerson, "id" | "name">;

/** Write to one person as Mantra staff. They get a notification and can answer. */
export function ContactForm({
  to,
  onSent,
  onCancel,
  cancelLabel = "Cancel",
}: {
  to: To;
  onSent: (ticketId: string) => void;
  onCancel: () => void;
  cancelLabel?: string;
}) {
  const send = useServerFn(contactPerson);
  const client = useQueryClient();
  const [topic, setTopic] = useState<SupportTopic>("general");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const run = useMutation({
    mutationFn: () => send({ data: { userId: to.id, topic, subject, message } }),
    onSuccess: (r) => {
      toast.success(`Sent to ${to.name}.`);
      void client.invalidateQueries({ queryKey: ["support-tickets"] });
      onSent(r.id);
    },
  });
  const ready = subject.trim().length >= 2 && message.trim().length >= 5;
  return (
    <form
      className="contact-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) run.mutate();
      }}
    >
      <div className="contact-row">
        <Field label="Subject">
          <input
            value={subject}
            maxLength={120}
            required
            autoFocus
            placeholder="About your workspace"
            onChange={(e) => setSubject(e.target.value)}
          />
        </Field>
        <Field label="Topic" block>
          <Select
            label="Topic"
            value={topic}
            onChange={setTopic}
            options={SUPPORT_TOPICS.map((t) => ({ value: t, label: topicInfo[t].label }))}
          />
        </Field>
      </div>
      <Field
        label="Message"
        hint="They get a notification and can answer you on the Support page. They see your name."
      >
        <textarea
          value={message}
          rows={5}
          maxLength={4000}
          required
          onChange={(e) => setMessage(e.target.value)}
        />
      </Field>
      {run.error && <ErrorNote error={run.error} />}
      <div className="contact-foot">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          {cancelLabel}
        </button>
        <button className="btn btn-light" disabled={!ready || run.isPending}>
          {run.isPending ? "Sending…" : "Send message"}
        </button>
      </div>
    </form>
  );
}

/** The "Message someone" button: find a person, then write to them. */
export function ContactButton({ onSent }: { onSent: (ticketId: string) => void }) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState<To | null>(null);
  const close = () => {
    setOpen(false);
    setTo(null);
  };
  return (
    <>
      <button type="button" className="btn btn-light btn-sm" onClick={() => setOpen(true)}>
        Message someone
      </button>
      <Modal
        open={open}
        onClose={close}
        title={to ? `Message ${to.name}` : "Message someone"}
        {...(to ? {} : { description: "Find anyone with a Mantra account." })}
      >
        {to ? (
          <ContactForm
            to={to}
            cancelLabel="Back"
            onCancel={() => setTo(null)}
            onSent={(id) => {
              close();
              onSent(id);
            }}
          />
        ) : (
          <FindPerson onPick={setTo} />
        )}
      </Modal>
    </>
  );
}

function FindPerson({ onPick }: { onPick: (p: To) => void }) {
  const find = useServerFn(findToContact);
  const [search, setSearch] = useState("");
  const [asked, setAsked] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setAsked(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);
  const found = useQuery({
    queryKey: ["contact-find", asked],
    queryFn: () => find({ data: { search: asked } }),
    enabled: asked.length >= 2,
    placeholderData: (previous) => previous,
  });
  return (
    <div className="rank-add">
      <label className="search">
        <Search size={15} />
        <input
          value={search}
          maxLength={40}
          autoFocus
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search a name or Roblox username…"
          aria-label="Search people to message"
        />
      </label>
      {asked.length < 2 ? null : found.error ? (
        <ErrorNote error={found.error} />
      ) : !found.data ? (
        <Spinner />
      ) : !found.data.length ? (
        <Empty title="Nobody found" text="They need to log in to Mantra once first." />
      ) : (
        <div className="rank-found">
          {found.data.map((p) => (
            <button key={p.id} type="button" className="contact-person" onClick={() => onPick(p)}>
              <Avatar name={p.name} src={p.avatar_url} size={34} />
              <span>
                <strong>{p.name}</strong>
                {p.roblox && <small>@{p.roblox}</small>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
