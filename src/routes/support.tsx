import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState, type FormEvent } from "react";
import {
  BellRing,
  BookOpen,
  Bot,
  CheckCheck,
  CircleHelp,
  CreditCard,
  Flag,
  Headphones,
  KeyRound,
  LayoutGrid,
  LifeBuoy,
  Plus,
  Send,
} from "lucide-react";
import { SiteFooter, SiteNav } from "@/components/mantra/site-chrome";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { useDisplayName } from "@/components/mantra/user-menu";
import { Avatar, Empty, ErrorNote, Field, Spinner } from "@/components/mantra/ui";
import { NewTicketModal, TicketList, TicketThread } from "@/components/mantra/support";
import { listSupportTickets, submitGuestSupport } from "@/lib/mantra/support.functions";
import { SUPPORT_TOPICS, topicInfo, type SupportTopic } from "@/lib/mantra/support-topics";
import { canonicalLink, socialMeta } from "@/lib/seo";

export const Route = createFileRoute("/support")({
  validateSearch: (search: Record<string, unknown>): { topic?: SupportTopic } =>
    typeof search["topic"] === "string" && search["topic"] in topicInfo
      ? { topic: search["topic"] as SupportTopic }
      : {},
  head: () => ({
    links: [canonicalLink("/support")],
    meta: [
      { title: "Mantra Support" },
      { name: "description", content: "Get help with Mantra." },
      ...socialMeta("Mantra Support", "Get help with Mantra from the Mantra team.", "/support"),
    ],
  }),
  component: SupportCentral,
});

const topicIcons: Record<SupportTopic, typeof KeyRound> = {
  account: KeyRound,
  workspace: LayoutGrid,
  bot: Bot,
  report: Flag,
  billing: CreditCard,
  general: CircleHelp,
};
const featured: SupportTopic[] = [...SUPPORT_TOPICS];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Help that works without an account: a message form saved by the server, plus Docs links. */
function GuestSupport({ initialTopic }: { initialTopic: SupportTopic | null }) {
  const submit = useServerFn(submitGuestSupport);
  const [topic, setTopic] = useState<SupportTopic>(initialTopic ?? "general");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const run = useMutation({
    mutationFn: () =>
      submit({
        data: {
          name: name.trim(),
          email: email.trim(),
          topic,
          subject: subject.trim(),
          message: message.trim(),
        },
      }),
    onSuccess: () => {
      setDone(true);
      setError("");
    },
    onError: (e) => setError(e.message),
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (name.trim().length < 2) return setError("Enter your name.");
    if (!EMAIL_RE.test(email.trim())) return setError("Enter a valid email address.");
    if (subject.trim().length < 2) return setError("Add a short subject.");
    if (message.trim().length < 5) return setError("Tell us a bit more.");
    run.mutate();
  }

  return (
    <section className="card section-card support-guest" id="guest-support">
      <div className="card-head">
        <div>
          <h2>Send us a message</h2>
          <p>
            No account needed. Tell us what is wrong and we will reply to your email. If you can log
            in, a ticket in Support Central is faster.
          </p>
        </div>
      </div>
      {done ? (
        <div className="support-success" role="status">
          <strong>Thanks, we got your message.</strong>
          <p className="muted">
            We will reply to <strong>{email.trim()}</strong>. You can also read the{" "}
            <Link to="/help" className="link">
              Docs
            </Link>{" "}
            while you wait.
          </p>
        </div>
      ) : (
        <form className="form" noValidate onSubmit={onSubmit}>
          <div className="support-guest form-row">
            <Field label="Your name">
              <input
                className="auth__input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                autoComplete="name"
                required
              />
            </Field>
            <Field label="Email">
              <input
                className="auth__input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                type="email"
                inputMode="email"
                autoComplete="email"
                maxLength={160}
                required
              />
            </Field>
          </div>
          <div className="support-guest form-row">
            <Field label="Topic">
              <select
                aria-label="Topic"
                value={topic}
                onChange={(e) => setTopic(e.target.value as SupportTopic)}
              >
                {SUPPORT_TOPICS.map((t) => (
                  <option key={t} value={t}>
                    {topicInfo[t].label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Subject">
              <input
                className="auth__input"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                maxLength={120}
                placeholder="Short summary"
                required
              />
            </Field>
          </div>
          <Field label="Message" hint="Include your workspace name or group ID if it is about one.">
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={5}
              maxLength={4000}
              required
            />
          </Field>
          {error && <ErrorNote error={new Error(error)} />}
          <div className="form-actions">
            <button className="btn btn-light" disabled={run.isPending}>
              <Send size={15} /> {run.isPending ? "Sending…" : "Send message"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function SupportCentral() {
  const { user, ready } = useMantraAuth();
  const { name, avatar } = useDisplayName();
  const load = useServerFn(listSupportTickets);
  const list = useQuery({
    queryKey: ["support-tickets", "mine", user?.id],
    queryFn: () => load({ data: { scope: "mine" } }),
    enabled: !!user,
    refetchInterval: 20000,
  });
  const [tab, setTab] = useState<"active" | "finished">("active");
  const [openId, setOpenId] = useState<string | null>(null);
  const asked = Route.useSearch().topic ?? null;
  const [newTopic, setNewTopic] = useState<SupportTopic | null>(asked);
  const [guestTopic, setGuestTopic] = useState<SupportTopic | null>(asked);
  const guestRef = useRef<HTMLDivElement>(null);

  const all = list.data ?? [];
  const active = all.filter((t) => t.status !== "closed");
  const finished = all.filter((t) => t.status === "closed");
  const shown = tab === "active" ? active : finished;

  function askGuest(topic: SupportTopic) {
    setGuestTopic(topic);
    window.setTimeout(
      () => guestRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      30,
    );
  }

  return (
    <div className="site">
      <SiteNav />
      <main className="dash-main">
        {openId ? (
          <TicketThread id={openId} onBack={() => setOpenId(null)} />
        ) : (
          <div className="page">
            <section className="portal-hero">
              <div className="portal-hero-top">
                {user ? (
                  <Avatar name={name} src={avatar} size={64} />
                ) : (
                  <span className="ic" style={{ width: 64, height: 64 }}>
                    <LifeBuoy size={28} />
                  </span>
                )}
                <div>
                  <span className="eyebrow">Support Central</span>
                  <h1>{user ? <>Hey, {name.split(" ")[0]}</> : "How can we help?"}</h1>
                  <p>
                    {user
                      ? "Pick a topic below and the Mantra team will take it from there."
                      : "Pick a topic, read the Docs, or send us a message without logging in."}
                  </p>
                </div>
                {user && (
                  <div className="page-actions">
                    <button className="btn btn-light" onClick={() => setNewTopic("general")}>
                      <Plus size={16} /> New ticket
                    </button>
                  </div>
                )}
              </div>
              {user && (
                <div className="portal-stats">
                  <div className="portal-stat">
                    <Headphones size={17} />
                    <strong>{all.filter((t) => t.status === "open").length}</strong>
                    <span>Open tickets</span>
                  </div>
                  <div className="portal-stat">
                    <BellRing size={17} />
                    <strong>{all.filter((t) => t.status === "answered").length}</strong>
                    <span>Staff replied</span>
                  </div>
                  <div className="portal-stat">
                    <CheckCheck size={17} />
                    <strong>{finished.length}</strong>
                    <span>Finished</span>
                  </div>
                </div>
              )}
            </section>

            <div className="topic-grid">
              {featured.map((t) => {
                const Icon = topicIcons[t];
                const body = (
                  <>
                    <span className="ic">
                      <Icon size={18} />
                    </span>
                    <strong>{topicInfo[t].label}</strong>
                    <p>{topicInfo[t].text}</p>
                  </>
                );
                return user ? (
                  <button key={t} className="topic" onClick={() => setNewTopic(t)}>
                    {body}
                  </button>
                ) : (
                  <button key={t} className="topic" onClick={() => askGuest(t)}>
                    {body}
                  </button>
                );
              })}
            </div>

            {!ready ? (
              <Spinner />
            ) : !user ? (
              <>
                <div className="note note-info">
                  <strong>Help without logging in</strong>
                  <span>
                    Read the{" "}
                    <Link to="/help" className="link">
                      Docs
                    </Link>{" "}
                    for setup guides, or use the message form below and we will reply by email.{" "}
                    <Link to="/auth" search={{ next: "/support" }} className="link">
                      Log in
                    </Link>{" "}
                    to open a ticket and track replies.
                  </span>
                </div>
                <div ref={guestRef}>
                  <GuestSupport initialTopic={guestTopic ?? asked} />
                </div>
                <section className="card section-card">
                  <div className="card-head">
                    <div>
                      <h2>Common fixes</h2>
                      <p>Most problems have a quick answer.</p>
                    </div>
                  </div>
                  <div className="list">
                    {[
                      [
                        "Cannot log in",
                        "Use email and password, or check that both Roblox and Discord are linked to your account. Read the Docs for sign-in help.",
                        "/help",
                      ],
                      [
                        "Workspace limit reached",
                        "Your plan sets how many workspaces you can own. Ask here for more, and an admin can raise the limit.",
                        "/help",
                      ],
                      [
                        "Bot not responding",
                        "Open Bot in your workspace and check it is connected. Run /setup with your workspace code again if needed.",
                        "/help",
                      ],
                    ].map(([title, text, to]) => (
                      <Link key={title} to={to as "/help"} className="list-row">
                        <BookOpen size={17} />
                        <div className="list-grow">
                          <strong>{title}</strong>
                          <small>{text}</small>
                        </div>
                      </Link>
                    ))}
                  </div>
                </section>
              </>
            ) : (
              <>
                <div className="section-row">
                  <h2>Your tickets</h2>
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
                {list.error ? (
                  <ErrorNote error={list.error} />
                ) : list.isPending ? (
                  <Spinner />
                ) : !shown.length ? (
                  <Empty
                    icon={<LifeBuoy size={22} />}
                    title={tab === "active" ? "No open tickets" : "Nothing finished yet"}
                    text={
                      tab === "active"
                        ? "Pick a topic above if you need a hand."
                        : "Solved tickets end up here."
                    }
                  />
                ) : (
                  <TicketList tickets={shown} onOpen={setOpenId} />
                )}
              </>
            )}
          </div>
        )}
      </main>
      <SiteFooter />
      <NewTicketModal
        open={!!newTopic && !!user}
        topic={newTopic ?? "general"}
        onClose={() => setNewTopic(null)}
        onCreated={setOpenId}
      />
    </div>
  );
}
