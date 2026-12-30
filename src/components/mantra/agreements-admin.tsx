import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, ChevronRight, FileSignature, Plus } from "lucide-react";
import { toast } from "sonner";
import {
  adminAgreements,
  adminAskToSign,
  adminChangeAgreement,
  adminSaveAgreement,
  adminSignedAgreement,
  type AgreementRow,
} from "@/lib/mantra/agreements.functions";
import { onePerPerson, type AgreementDoc } from "@/lib/mantra/agreements";
import { siteRankInfo } from "@/lib/mantra/site-ranks";
import { AccountPicker } from "./admin-site";
import { DocBody } from "./agree-sheet";
import { SignedPaper } from "./agreements";
import { confirmed, SaveBar } from "./blocks";
import { Chips } from "./mod-kit";
import { Avatar, Empty, ErrorNote, Field, Modal, Spinner, timeAgo } from "./ui";

const KEY = ["admin-agreements"];
export function useAgreements() {
  const load = useServerFn(adminAgreements);
  return useQuery({ queryKey: KEY, queryFn: () => load(), refetchInterval: 15000 });
}

/** Admin portal: who signed the team agreement, their signed copy, and the text itself. */
export function AgreementsTab() {
  const q = useAgreements();
  const [view, setView] = useState<"people" | "text">("people");
  const [openId, setOpenId] = useState<string | null>(null);
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <Spinner />;
  const { agreements, doc, notAsked } = q.data;
  const open = agreements.find((a) => a.id === openId);
  const people = onePerPerson(agreements);
  if (open)
    return (
      <OneAgreement
        key={open.id}
        a={open}
        newest={doc.version}
        latest={people.includes(open)}
        others={agreements.filter(
          (a) => a.user_id === open.user_id && a.status === "signed" && a.id !== open.id,
        )}
        onOpen={setOpenId}
        onBack={() => setOpenId(null)}
      />
    );
  return (
    <div className="portal-stack">
      <div className="mp-page admin-switch">
        <Chips
          value={view}
          onChange={setView}
          options={[
            { key: "people", label: "People" },
            { key: "text", label: "The agreement" },
          ]}
        />
      </div>
      {view === "people" ? (
        <People agreements={people} notAsked={notAsked} onOpen={setOpenId} />
      ) : (
        <TextEditor saved={doc} />
      )}
    </div>
  );
}

function useAsk(onDone?: () => void) {
  const askFn = useServerFn(adminAskToSign);
  const client = useQueryClient();
  return useMutation({
    mutationFn: (userIds: string[]) => askFn({ data: { userIds } }),
    onSuccess: (_, ids) => {
      toast.success(
        ids.length === 1 ? "Asked. They get a message now." : `Asked ${ids.length} people.`,
      );
      void client.invalidateQueries({ queryKey: KEY });
      onDone?.();
    },
    onError: (e) => toast.error(e.message),
  });
}

const GROUPS: { label: string; has: AgreementRow["status"] }[] = [
  { label: "Not signed yet", has: "waiting" },
  { label: "Didn't want to sign", has: "declined" },
  { label: "Signed", has: "signed" },
  { label: "Taken back", has: "cancelled" },
];

function what(a: AgreementRow) {
  const when = a.answered_at ? timeAgo(a.answered_at) : "";
  if (a.status === "signed") return `Signed ${when}`;
  if (a.status === "declined") return `Said no ${when}`;
  if (a.status === "cancelled") return `Taken back ${when}`;
  return `Asked ${timeAgo(a.created_at)}`;
}
const MESSAGE = {
  waiting: "The bot is sending them a message.",
  sent: "The bot sent them a message.",
  closed: "The bot couldn't message them, so they only see it on Mantra.",
  none: "They haven't connected Discord, so they only see it on Mantra.",
};

function People({
  agreements,
  notAsked,
  onOpen,
}: {
  agreements: AgreementRow[];
  notAsked: { user_id: string; name: string; avatar_url: string | null; role: string }[];
  onOpen: (id: string) => void;
}) {
  const [picking, setPicking] = useState(false);
  const ask = useAsk(() => setPicking(false));
  const lock = "They can't open their portal again until they've signed.";
  // The server takes 50 at a time; the rest stays in this list for the next round.
  const batch = notAsked.slice(0, 50);
  return (
    <>
      <div className="section-row">
        <p className="muted">
          Everyone who passes their training is asked automatically. They get their rank once they
          sign.
        </p>
        <button className="btn btn-light btn-sm" onClick={() => setPicking(true)}>
          <Plus size={14} /> Ask someone
        </button>
      </div>
      {!agreements.length && !notAsked.length && (
        <Empty
          icon={<FileSignature size={22} />}
          title="Nobody has been asked yet"
          text="When someone passes their training, they show up here."
        />
      )}
      {GROUPS.map((g) => {
        const list = agreements.filter((a) => a.status === g.has);
        return (
          !!list.length && (
            <section key={g.has} className="iv-list">
              <h2>{g.label}</h2>
              {list.map((a) => (
                <button key={a.id} type="button" onClick={() => onOpen(a.id)}>
                  <Avatar name={a.name} src={a.avatar_url} size={38} />
                  <span className="list-grow">
                    <strong>{a.name}</strong>
                    <small>
                      {a.role}. {what(a)}
                    </small>
                    {a.status === "waiting" && a.dm_state === "closed" && (
                      <small className="bad">{MESSAGE.closed}</small>
                    )}
                    {a.status === "signed" && a.rank_after && <RankMissing a={a} />}
                  </span>
                  <ChevronRight size={17} aria-hidden="true" />
                </button>
              ))}
            </section>
          )
        );
      })}
      {!!notAsked.length && (
        <section className="sign-missing">
          <div className="section-row">
            <h2>On the team, never asked</h2>
            <button
              className="btn btn-outline btn-sm"
              disabled={ask.isPending}
              onClick={() =>
                void confirmed(
                  batch.length === 1
                    ? `Ask ${batch[0]!.name} to sign?`
                    : `Ask ${batch.length} people to sign?`,
                  { body: `The bot sends the message. ${lock}`, confirmLabel: "Ask them" },
                ).then((ok) => ok && ask.mutate(batch.map((p) => p.user_id)))
              }
            >
              Ask {batch.length === 1 ? "them" : `all ${batch.length}`}
            </button>
          </div>
          {notAsked.map((p) => (
            <div key={p.user_id} className="sign-person">
              <Avatar name={p.name} src={p.avatar_url} size={38} />
              <span className="list-grow">
                <strong>{p.name}</strong>
                <small>{p.role}</small>
              </span>
            </div>
          ))}
        </section>
      )}
      <Modal
        open={picking}
        onClose={() => setPicking(false)}
        title="Who has to sign?"
        description="They get a message from the bot, and see it on their dashboard."
      >
        <AccountPicker
          exclude={new Set(agreements.filter((a) => a.status === "waiting").map((a) => a.user_id))}
          onPick={(p) =>
            void confirmed(`Ask ${p.display_name ?? "this person"} to sign?`, {
              body: `The bot sends the message. If they're on the team: ${lock.toLowerCase()}`,
              confirmLabel: "Ask them",
            }).then((ok) => ok && ask.mutate([p.id]))
          }
        />
      </Modal>
    </>
  );
}

const RankMissing = ({ a }: { a: AgreementRow }) => (
  <small className="bad">
    They didn't get {siteRankInfo(a.rank_after!).label} yet. Give it to them in Team ranks.
  </small>
);

function OneAgreement({
  a,
  newest,
  latest,
  others,
  onOpen,
  onBack,
}: {
  a: AgreementRow;
  newest: number;
  /** False for a copy they signed before and that a later one replaced. */
  latest: boolean;
  others: AgreementRow[];
  onOpen: (id: string) => void;
  onBack: () => void;
}) {
  const changeFn = useServerFn(adminChangeAgreement);
  const loadFn = useServerFn(adminSignedAgreement);
  const client = useQueryClient();
  const ask = useAsk(onBack);
  const copy = useQuery({
    queryKey: ["signed-agreement", a.id],
    queryFn: () => loadFn({ data: { agreementId: a.id } }),
    enabled: a.status === "signed",
    staleTime: Infinity,
  });
  const change = useMutation({
    mutationFn: (what: "remind" | "cancel") => changeFn({ data: { agreementId: a.id, do: what } }),
    onSuccess: (_, what) => {
      toast.success(what === "remind" ? "Reminder sent." : "Taken back.");
      void client.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => toast.error(e.message),
  });
  const old = latest && a.status === "signed" && a.version !== newest;
  return (
    <div className="portal-stack iv-one">
      <button className="text-link back-link" onClick={onBack}>
        <ArrowLeft size={14} /> All agreements
      </button>
      <section className="card iv-who">
        <Avatar name={a.name} src={a.avatar_url} size={52} />
        <div className="list-grow">
          <h2>{a.name}</h2>
          <p className="muted">
            {a.role}. {what(a)}.{a.asked_by_name && ` Asked by ${a.asked_by_name}.`}
          </p>
          {a.status === "waiting" && (
            <p className={a.dm_state === "closed" ? "bad" : "muted"}>{MESSAGE[a.dm_state]}</p>
          )}
          {a.status === "waiting" && a.rank_after && (
            <p className="muted">They become {siteRankInfo(a.rank_after).label} once they sign.</p>
          )}
          {!latest && <p className="muted">This isn't their latest agreement.</p>}
          {old && <p className="muted">There's a newer version of the agreement.</p>}
          {a.status === "signed" && a.rank_after && <RankMissing a={a} />}
        </div>
        <div className="row-actions">
          {a.status === "waiting" ? (
            <>
              <button
                className="btn btn-ghost btn-sm bad"
                disabled={change.isPending}
                onClick={() =>
                  void confirmed(`Take back ${a.name}'s agreement?`, {
                    body: `They don't have to sign anymore.${a.rank_after ? ` They won't get ${siteRankInfo(a.rank_after).label} either.` : ""} You can ask them again later.`,
                    confirmLabel: "Take it back",
                    danger: true,
                  }).then((ok) => ok && change.mutate("cancel"))
                }
              >
                Take it back
              </button>
              <button
                className="btn btn-light btn-sm"
                disabled={change.isPending}
                onClick={() => change.mutate("remind")}
              >
                Send a reminder
              </button>
            </>
          ) : (
            latest &&
            (a.status !== "signed" || old) && (
              <button
                className="btn btn-light btn-sm"
                disabled={ask.isPending}
                onClick={() => ask.mutate([a.user_id])}
              >
                {old ? "Ask to sign the new version" : "Ask again"}
              </button>
            )
          )}
        </div>
      </section>
      {!!others.length && (
        <section className="iv-list">
          <h2>Other copies they signed</h2>
          {others.map((o) => (
            <button key={o.id} type="button" onClick={() => onOpen(o.id)}>
              <span className="list-grow">
                <strong>Version {o.version}</strong>
                <small>
                  {o.role}. {what(o)}
                </small>
              </span>
              <ChevronRight size={17} aria-hidden="true" />
            </button>
          ))}
        </section>
      )}
      {a.status === "signed" &&
        (copy.error ? (
          <ErrorNote error={copy.error} />
        ) : copy.data ? (
          <SignedPaper a={copy.data} />
        ) : (
          <Spinner />
        ))}
    </div>
  );
}

function TextEditor({ saved }: { saved: AgreementDoc }) {
  const saveFn = useServerFn(adminSaveAgreement);
  const client = useQueryClient();
  // The list refreshes by itself; edits stay until they are saved or reset.
  const [edit, setEdit] = useState<AgreementDoc | null>(null);
  const [look, setLook] = useState(false);
  const d = edit ?? saved;
  const save = useMutation({
    mutationFn: () => saveFn({ data: { after: d.version, title: d.title, body: d.body } }),
    onSuccess: async (r) => {
      toast.success(`Saved as version ${r.version}. Everyone who signs from now on gets this one.`);
      await client.invalidateQueries({ queryKey: KEY });
      setEdit(null);
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="iv-editor">
      <p className="muted">
        This is version {saved.version}. Saving makes a new one. People who already signed keep the
        text they agreed to, and you can ask them to sign the new version.
      </p>
      <section className="card form">
        <Field label="Title">
          <input
            maxLength={100}
            value={d.title}
            onChange={(e) => setEdit({ ...d, title: e.target.value })}
          />
        </Field>
        <Field label="Text" hint="Start a line with # for a heading, or with * for a list.">
          <textarea
            rows={24}
            maxLength={30000}
            value={d.body}
            onChange={(e) => setEdit({ ...d, body: e.target.value })}
          />
        </Field>
        <div className="form-actions">
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setLook(true)}>
            See how it looks
          </button>
        </div>
      </section>
      <Modal open={look} onClose={() => setLook(false)} title={d.title || "No title yet"} wide>
        <DocBody text={d.body} />
      </Modal>
      <SaveBar
        dirty={!!edit}
        saving={save.isPending}
        onSave={() => save.mutate()}
        onDiscard={() => setEdit(null)}
      />
    </div>
  );
}
