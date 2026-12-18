import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import {
  BellRing,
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
} from "lucide-react";
import { SiteFooter, SiteNav } from "@/components/mantra/site-chrome";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { useDisplayName } from "@/components/mantra/user-menu";
import { Avatar, Empty, ErrorNote, Spinner } from "@/components/mantra/ui";
import { NewTicketModal, TicketList, TicketThread } from "@/components/mantra/support";
import { listSupportTickets } from "@/lib/mantra/support.functions";
import { topicInfo, type SupportTopic } from "@/lib/mantra/support-topics";

export const Route = createFileRoute("/support")({
  validateSearch: (search: Record<string, unknown>): { topic?: SupportTopic } =>
    typeof search["topic"] === "string" && search["topic"] in topicInfo
      ? { topic: search["topic"] as SupportTopic }
      : {},
  head: () => ({
    meta: [
      { title: "Mantra Support" },
      { name: "description", content: "Get help with Mantra." },
      { property: "og:title", content: "Mantra support" },
      { property: "og:description", content: "Get help with Mantra." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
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
const featured: SupportTopic[] = ["account", "workspace", "bot", "report"];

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

  const all = list.data ?? [];
  const active = all.filter((t) => t.status !== "closed");
  const finished = all.filter((t) => t.status === "closed");
  const shown = tab === "active" ? active : finished;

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
                  <p>Pick a topic below and the Mantra team will take it from there.</p>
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
                  <Link key={t} to="/auth" search={{ next: "/support" }} className="topic">
                    {body}
                  </Link>
                );
              })}
            </div>

            {!ready ? (
              <Spinner />
            ) : !user ? (
              <div className="note note-info">
                <strong>Log in to open a ticket</strong>
                <span>
                  We use your Roblox or Discord login so we know who we're talking to.{" "}
                  <Link to="/auth" search={{ next: "/support" }} className="link">
                    Log in
                  </Link>
                </span>
              </div>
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
