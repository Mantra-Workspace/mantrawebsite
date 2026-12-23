import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import {
  ArrowLeft,
  Bot,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  CreditCard,
  Flag,
  KeyRound,
  LayoutGrid,
} from "lucide-react";
import { SiteFooter, SiteNav } from "@/components/mantra/site-chrome";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { Select } from "@/components/mantra/controls";
import { ErrorNote, Field, Spinner } from "@/components/mantra/ui";
import { TicketList, TicketThread } from "@/components/mantra/support";
import { listMyWorkspaces } from "@/lib/mantra/api.functions";
import {
  listSupportTickets,
  openSupportTicket,
  submitGuestSupport,
} from "@/lib/mantra/support.functions";
import {
  SUPPORT_TOPICS,
  topicAnswers,
  topicInfo,
  type SupportTopic,
} from "@/lib/mantra/support-topics";
import { canonicalLink, socialMeta } from "@/lib/seo";

export const Route = createFileRoute("/support")({
  validateSearch: (search: Record<string, unknown>): { topic?: SupportTopic; ticket?: string } =>
    SUPPORT_TOPICS.includes(search["topic"] as SupportTopic)
      ? { topic: search["topic"] as SupportTopic }
      : typeof search["ticket"] === "string" && /^[0-9a-f-]{36}$/i.test(search["ticket"])
        ? { ticket: search["ticket"] }
        : {},
  head: () => ({
    links: [canonicalLink("/support")],
    meta: [
      { title: "Mantra Support" },
      { name: "description", content: "Get help with Mantra." },
      ...socialMeta("Mantra Support", "Get help with Mantra from the Mantra team.", "/support"),
    ],
  }),
  component: SupportPage,
});

const topicIcons: Record<SupportTopic, typeof KeyRound> = {
  account: KeyRound,
  workspace: LayoutGrid,
  bot: Bot,
  report: Flag,
  billing: CreditCard,
  general: CircleHelp,
};

function SupportPage() {
  const { user, ready } = useMantraAuth();
  const { topic = null, ticket: linked } = Route.useSearch();
  const navigate = Route.useNavigate();
  const load = useServerFn(listSupportTickets);
  const list = useQuery({
    queryKey: ["support-tickets", "mine", user?.id],
    queryFn: () => load({ data: { scope: "mine" } }),
    enabled: !!user,
    refetchInterval: 20000,
  });
  const [picked, setOpenId] = useState<string | null>(null);
  // Notifications link straight to a ticket.
  const openId = picked ?? (user && linked ? linked : null);
  const active = (list.data ?? []).filter((t) => t.status !== "closed");
  const solved = (list.data ?? []).filter((t) => t.status === "closed");

  return (
    <div className="site">
      <SiteNav />
      <main className="dash-main">
        {openId ? (
          <TicketThread
            key={openId}
            id={openId}
            onBack={() => {
              setOpenId(null);
              if (linked) void navigate({ search: {}, replace: true });
            }}
          />
        ) : topic ? (
          <TopicHelp
            key={topic}
            topic={topic}
            onSent={(id) => {
              setOpenId(id);
              void navigate({ search: {}, replace: true });
            }}
          />
        ) : (
          <div className="help-page">
            <header>
              <h1>How can we help?</h1>
              <p>Pick what it's about. You'll see the usual fixes, and you can write to us.</p>
            </header>
            {list.error && <ErrorNote error={list.error} />}
            {active.length > 0 && (
              <section>
                <h2>Your open tickets</h2>
                <TicketList tickets={active} onOpen={setOpenId} />
              </section>
            )}
            <section>
              {active.length > 0 && <h2>Need help with something else?</h2>}
              <div className="card help-topics">
                {SUPPORT_TOPICS.map((t) => {
                  const Icon = topicIcons[t];
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => void navigate({ search: { topic: t } })}
                    >
                      <Icon size={19} strokeWidth={1.8} aria-hidden="true" />
                      <span>
                        <strong>{topicInfo[t].label}</strong>
                        <small>{topicInfo[t].text}</small>
                      </span>
                      <ChevronRight size={17} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </section>
            {solved.length > 0 && (
              <details className="help-done">
                <summary>
                  {solved.length === 1 ? "1 solved ticket" : `${solved.length} solved tickets`}
                </summary>
                <TicketList tickets={solved} onOpen={setOpenId} />
              </details>
            )}
            <p className="muted">
              Looking for a guide?{" "}
              <Link to="/help" className="link">
                Read the Docs
              </Link>
              {ready && !user && (
                <>
                  . Have a ticket already?{" "}
                  <Link to="/auth" search={{ next: "/support" }} className="link">
                    Log in to see it
                  </Link>
                </>
              )}
            </p>
          </div>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

/** One topic: the usual fixes first, then the message form. */
function TopicHelp({ topic, onSent }: { topic: SupportTopic; onSent: (id: string) => void }) {
  const { user, ready } = useMantraAuth();
  const answers = topicAnswers[topic];
  return (
    <div className="help-page">
      <Link to="/support" search={{}} className="text-link back-link">
        <ArrowLeft size={14} /> All topics
      </Link>
      <header>
        <h1>{topicInfo[topic].label}</h1>
      </header>
      {answers.length > 0 && (
        <section>
          <h2>{topic === "report" ? "Before you report" : "Try this first"}</h2>
          <div className="card help-answers">
            {answers.map((x) => (
              <details key={x.q} open={answers.length === 1}>
                <summary>
                  {x.q} <ChevronDown size={17} aria-hidden="true" />
                </summary>
                <p>
                  {x.a}{" "}
                  {x.link && (
                    <Link to={x.link.to} className="link">
                      {x.link.label}
                    </Link>
                  )}
                </p>
              </details>
            ))}
          </div>
        </section>
      )}
      <section>
        <h2>{topic === "report" ? "Send your report" : "Write to us"}</h2>
        {!ready ? (
          <Spinner />
        ) : user ? (
          <TicketForm topic={topic} onSent={onSent} />
        ) : (
          <GuestForm topic={topic} />
        )}
      </section>
    </div>
  );
}

/** Subject and message, the same for everyone. */
function MessageFields({ topic }: { topic: SupportTopic }) {
  return (
    <>
      <Field label="In a few words">
        <input
          name="subject"
          required
          minLength={2}
          maxLength={120}
          placeholder={topic === "report" ? "Who or what is it about?" : "What's going wrong?"}
        />
      </Field>
      <Field label="Tell us more" hint="What did you do, and what happened? Never send a password.">
        <textarea name="message" rows={6} required minLength={5} maxLength={3800} />
      </Field>
    </>
  );
}

const read = (form: HTMLFormElement) => {
  const f = new FormData(form);
  return (key: string) => String(f.get(key) ?? "").trim();
};

function TicketForm({ topic, onSent }: { topic: SupportTopic; onSent: (id: string) => void }) {
  const create = useServerFn(openSupportTicket);
  const load = useServerFn(listMyWorkspaces);
  const client = useQueryClient();
  // Only to fill the picker: without it the form still works.
  const mine = useQuery({
    queryKey: ["workspaces", "support"],
    queryFn: () => load(),
    enabled: topic === "workspace" || topic === "bot" || topic === "billing",
    retry: false,
  });
  const [workspace, setWorkspace] = useState("");
  const run = useMutation({
    mutationFn: (v: { subject: string; message: string }) => {
      const ws = mine.data?.find((w) => w.id === workspace);
      return create({
        data: {
          topic,
          subject: v.subject,
          message: ws ? `${v.message}\n\nWorkspace: ${ws.name}` : v.message,
        },
      });
    },
    onSuccess: ({ id }) => {
      void client.invalidateQueries({ queryKey: ["support-tickets"] });
      onSent(id);
    },
  });
  return (
    <form
      className="card form help-form"
      onSubmit={(e) => {
        e.preventDefault();
        const get = read(e.currentTarget);
        run.mutate({ subject: get("subject"), message: get("message") });
      }}
    >
      {!!mine.data?.length && (
        <Field label="Which workspace?" block>
          <Select
            label="Which workspace?"
            value={workspace}
            onChange={setWorkspace}
            options={[
              { value: "", label: "Not about one workspace" },
              ...mine.data.map((w) => ({ value: w.id, label: w.name })),
            ]}
          />
        </Field>
      )}
      <MessageFields topic={topic} />
      {run.error && <ErrorNote error={run.error} />}
      <div className="form-actions">
        <button className="btn btn-light" disabled={run.isPending}>
          {run.isPending ? "Sending…" : "Send"}
        </button>
      </div>
      <p className="field-hint">We reply on this page, and you get a notification.</p>
    </form>
  );
}

/** For people who aren't logged in: we answer by email. */
function GuestForm({ topic }: { topic: SupportTopic }) {
  const submit = useServerFn(submitGuestSupport);
  const [sentTo, setSentTo] = useState("");
  const run = useMutation({
    mutationFn: (v: { name: string; email: string; subject: string; message: string }) =>
      submit({ data: { topic, ...v } }),
    onSuccess: (_r, v) => setSentTo(v.email),
  });
  if (sentTo)
    return (
      <div className="card help-form" role="status">
        <strong>We got your message</strong>
        <p className="muted">We'll reply to {sentTo}.</p>
      </div>
    );
  return (
    <form
      className="card form help-form"
      onSubmit={(e) => {
        e.preventDefault();
        const get = read(e.currentTarget);
        run.mutate({
          name: get("name"),
          email: get("email"),
          subject: get("subject"),
          message: get("message"),
        });
      }}
    >
      <p className="muted">
        We'll answer by email. Have an account?{" "}
        <Link to="/auth" search={{ next: `/support?topic=${topic}` }} className="link">
          Log in
        </Link>{" "}
        to get replies on Mantra instead.
      </p>
      <div className="form-row">
        <Field label="Your name">
          <input name="name" required minLength={2} maxLength={80} autoComplete="name" />
        </Field>
        <Field label="Your email">
          <input name="email" type="email" required maxLength={160} autoComplete="email" />
        </Field>
      </div>
      <MessageFields topic={topic} />
      {run.error && <ErrorNote error={run.error} />}
      <div className="form-actions">
        <button className="btn btn-light" disabled={run.isPending}>
          {run.isPending ? "Sending…" : "Send"}
        </button>
      </div>
    </form>
  );
}
