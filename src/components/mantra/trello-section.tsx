import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUpRight, Check } from "lucide-react";
import { toast } from "@/lib/toast";
import { Checkbox, confirmed } from "./blocks";
import { Select } from "./controls";
import { ErrorNote, Field, Spinner } from "./ui";
import {
  connectTrello,
  disconnectTrello,
  getTrello,
  setTrelloTarget,
  testTrello,
} from "@/lib/mantra/workspace.functions";
import type { WorkspaceSummary } from "@/lib/mantra/types";
import { GlassButton, GlassCard } from "@/components/liquid-glass";

type TrelloEvent = "sessions" | "leave" | "actions" | "announcements";
const EVENTS: { key: TrelloEvent; label: string; hint: string }[] = [
  { key: "sessions", label: "New sessions", hint: "With the start time as the due date" },
  { key: "leave", label: "Leave requests", hint: "When someone asks for time off" },
  { key: "actions", label: "Promotions & warnings", hint: "Every new staff record entry" },
  { key: "announcements", label: "Announcements", hint: "When a manager posts an update" },
];

/** Connect a Trello board: Mantra adds a card to the chosen list when things happen. */
export function TrelloSection({ ws }: { ws: WorkspaceSummary }) {
  const load = useServerFn(getTrello);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["trello", ws.id], queryFn: () => load({ data: { id: ws.id } }) });
  const refresh = () => client.invalidateQueries({ queryKey: ["trello", ws.id] });

  return (
    <GlassCard className="card section-card trello rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>
            <TrelloMark /> Trello
          </h2>
          <p>
            Mantra adds a card to a Trello list when something happens in your workspace, so your
            team board stays up to date without copying anything over.
          </p>
        </div>
        {q.data?.connected && <span className="chip chip-active">Connected</span>}
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : q.isPending ? (
        <Spinner />
      ) : q.data.connected ? (
        <TrelloSetup ws={ws} data={q.data} onChange={refresh} />
      ) : (
        <TrelloConnect ws={ws} onDone={refresh} />
      )}
    </GlassCard>
  );
}

function TrelloConnect({ ws, onDone }: { ws: WorkspaceSummary; onDone: () => void }) {
  const connect = useServerFn(connectTrello);
  const [key, setKey] = useState("");
  const [token, setToken] = useState("");
  const m = useMutation({
    mutationFn: () => connect({ data: { id: ws.id, key: key.trim(), token: token.trim() } }),
    onSuccess: (r) => {
      toast.success(`Connected to Trello as ${r.member}.`);
      onDone();
    },
  });
  const keyOk = /^[a-f0-9]{32}$/i.test(key.trim());
  const authorize = `https://trello.com/1/authorize?expiration=never&scope=read,write&response_type=token&name=Mantra&key=${encodeURIComponent(key.trim())}`;
  return (
    <form
      className="form trello-steps"
      onSubmit={(e) => {
        e.preventDefault();
        m.mutate();
      }}
    >
      <ol>
        <li>
          <strong>Get an API key.</strong> On Trello's Power-Ups page, make a new Power-Up (any
          name, for example Mantra), open its API key tab and generate a key.{" "}
          <a href="https://trello.com/power-ups/admin" target="_blank" rel="noreferrer noopener">
            Open Trello <ArrowUpRight size={12} />
          </a>
          <Field label="API key">
            <input
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="32 letters and numbers"
              autoComplete="off"
              spellCheck={false}
            />
          </Field>
        </li>
        <li>
          <strong>Allow Mantra.</strong> Open this link, click Allow, and copy the token Trello
          shows you.{" "}
          {keyOk ? (
            <a href={authorize} target="_blank" rel="noreferrer noopener">
              Get my token <ArrowUpRight size={12} />
            </a>
          ) : (
            <span className="muted">(paste your API key first)</span>
          )}
          <Field label="Token">
            <input
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="A long token from Trello"
              autoComplete="off"
              spellCheck={false}
            />
          </Field>
        </li>
      </ol>
      {m.error && <ErrorNote error={m.error} />}
      <p className="field-hint">
        Your key and token are stored encrypted and only used to add cards. Remove the connection
        any time.
      </p>
      <div className="form-actions">
        <GlassButton material="tinted" type="submit"
          className="btn btn-light"
          disabled={!keyOk || token.trim().length < 40 || m.isPending}
        >
          {m.isPending ? "Connecting…" : "Connect Trello"}
        </GlassButton>
      </div>
    </form>
  );
}

type Connected = Extract<Awaited<ReturnType<typeof getTrello>>, { connected: true }>;

function TrelloSetup({
  ws,
  data,
  onChange,
}: {
  ws: WorkspaceSummary;
  data: Connected;
  onChange: () => void;
}) {
  const save = useServerFn(setTrelloTarget);
  const test = useServerFn(testTrello);
  const remove = useServerFn(disconnectTrello);
  const [boardId, setBoardId] = useState(data.config.boardId ?? "");
  const [listId, setListId] = useState(data.config.listId ?? "");
  const [events, setEvents] = useState<TrelloEvent[]>(
    data.config.events ?? ["sessions", "leave", "actions"],
  );
  const board = data.boards.find((b) => b.id === boardId);
  useEffect(() => {
    if (board && !board.lists.some((l) => l.id === listId)) setListId(board.lists[0]?.id ?? "");
  }, [board, listId]);
  const list = board?.lists.find((l) => l.id === listId);
  const saveM = useMutation({
    mutationFn: () =>
      save({
        data: {
          id: ws.id,
          boardId,
          boardName: board?.name ?? "",
          listId,
          listName: list?.name ?? "",
          events,
        },
      }),
    onSuccess: () => {
      toast.success("Saved. New cards go to that list.");
      onChange();
    },
    onError: (e) => toast.error(e.message),
  });
  const testM = useMutation({
    mutationFn: () => test({ data: { id: ws.id } }),
    onSuccess: () => toast.success("Sent a test card to Trello."),
    onError: (e) => toast.error(e.message),
  });
  const removeM = useMutation({
    mutationFn: () => remove({ data: { id: ws.id } }),
    onSuccess: onChange,
    onError: (e) => toast.error(e.message),
  });
  const dirty =
    boardId !== (data.config.boardId ?? "") ||
    listId !== (data.config.listId ?? "") ||
    [...events].sort().join() !== [...(data.config.events ?? [])].sort().join();

  return (
    <div className="form">
      <p className="muted">
        Connected as <strong>{data.member ?? "your Trello account"}</strong>
        {data.config.listName ? (
          <>
            . Cards go to <strong>{data.config.listName}</strong> on{" "}
            <strong>{data.config.boardName}</strong>.
          </>
        ) : (
          ". Pick where cards should go."
        )}
      </p>
      {!data.reachable && (
        <div className="note note-warn">
          <span>
            Trello didn't answer. The token may have been revoked; connect again if it keeps
            happening.
          </span>
        </div>
      )}
      <div className="form-row">
        <Field label="Board" block>
          <Select
            value={boardId || null}
            onChange={setBoardId}
            placeholder="Pick a board"
            searchable
            options={data.boards.map((b) => ({ value: b.id, label: b.name }))}
          />
        </Field>
        <Field label="List" block>
          <Select
            value={listId || null}
            onChange={setListId}
            placeholder={board ? "Pick a list" : "Pick a board first"}
            disabled={!board}
            options={(board?.lists ?? []).map((l) => ({ value: l.id, label: l.name }))}
          />
        </Field>
      </div>
      <div className="trello-events">
        <span className="field-label">Add a card for</span>
        {EVENTS.map((e) => (
          <Checkbox
            key={e.key}
            checked={events.includes(e.key)}
            onChange={(v) =>
              setEvents((cur) => (v ? [...cur, e.key] : cur.filter((x) => x !== e.key)))
            }
            label={e.label}
            hint={e.hint}
          />
        ))}
      </div>
      <div className="form-actions trello-actions">
        <GlassButton material="clear"
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() =>
            void confirmed("Disconnect Trello?", {
              body: "Mantra stops adding cards. Cards already on your board stay there.",
              confirmLabel: "Disconnect",
              danger: true,
            }).then((ok) => ok && removeM.mutate())
          }
        >
          Disconnect
        </GlassButton>
        <span className="grow" />
        <GlassButton material="clear"
          type="button"
          className="btn btn-outline btn-sm"
          disabled={!data.config.listId || testM.isPending || dirty}
          title={dirty ? "Save first" : undefined}
          onClick={() => testM.mutate()}
        >
          {testM.isSuccess ? <Check size={14} /> : null} Send a test card
        </GlassButton>
        <GlassButton material="tinted"
          type="button"
          className="btn btn-light btn-sm"
          disabled={!listId || !dirty || saveM.isPending}
          onClick={() => saveM.mutate()}
        >
          {saveM.isPending ? "Saving…" : "Save"}
        </GlassButton>
      </div>
    </div>
  );
}

function TrelloMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <rect width="24" height="24" rx="5" fill="#0c66e4" />
      <rect x="4.5" y="4.5" width="6" height="13.5" rx="1.3" fill="#fff" />
      <rect x="13.5" y="4.5" width="6" height="8.5" rx="1.3" fill="#fff" />
    </svg>
  );
}
