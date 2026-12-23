import { createFileRoute } from "@tanstack/react-router";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  BellRing,
  CornerUpLeft,
  Hash,
  HeadphoneOff,
  Lock,
  MicOff,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Send,
  Settings2,
  Shield,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  Avatar,
  Empty,
  ErrorNote,
  Field,
  Modal,
  Spinner,
  Toggle,
  timeAgo,
} from "@/components/mantra/ui";
import { Select } from "@/components/mantra/controls";
import { confirmed } from "@/components/mantra/blocks";
import { useChat } from "@/components/mantra/chat-context";
import { ModerationModal, PersonSheet, type Who } from "@/components/mantra/channel-mod";
import { SoundSettingsModal } from "@/components/mantra/sound-settings";
import { pieces, typingName } from "@/lib/mantra/chat-text";
import {
  allDms,
  channelMessages,
  deleteChannel,
  deleteMessage,
  editMessage,
  markChannelRead,
  openDm,
  saveChannel,
  sendMessage,
  type ChannelLimit,
  type ChatChannel,
  type ChatMessage,
  type NotifyLevel,
} from "@/lib/mantra/chat.functions";
import { listPeople } from "@/lib/mantra/training.functions";

export const Route = createFileRoute("/w/$workspaceId/chat")({
  validateSearch: (s: Record<string, unknown>): { c?: string | undefined } =>
    typeof s["c"] === "string" ? { c: s["c"] } : {},
  head: () => ({ meta: [{ title: "Mantra Channels" }, { name: "robots", content: "noindex" }] }),
  component: ChatPage,
});

function usePeople(id: string) {
  const load = useServerFn(listPeople);
  return useQuery({
    queryKey: ["people", id],
    queryFn: () => load({ data: { id } }),
    staleTime: 60000,
  });
}

function ChatPage() {
  const { workspaceId } = Route.useParams();
  const { c } = Route.useSearch();
  const navigate = Route.useNavigate();
  const chat = useChat();
  const o = chat.overview;
  const [editing, setEditing] = useState<Partial<ChatChannel> | null>(null);
  const [writing, setWriting] = useState(false);
  const [sounds, setSounds] = useState(false);
  const [moderating, setModerating] = useState(false);
  const [person, setPerson] = useState<Who | null>(null);
  const [peek, setPeek] = useState(false);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 860px)");
    const on = () => setNarrow(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);

  const loadAll = useServerFn(allDms);
  const all = useQuery({
    queryKey: ["all-dms", workspaceId],
    queryFn: () => loadAll({ data: { id: workspaceId } }),
    enabled: peek && !!o?.canReadAll,
  });
  if (chat.error) return <ErrorNote error={chat.error} />;
  if (!o) return <Spinner />;

  const pick = (id: string | undefined) => void navigate({ search: id ? { c: id } : {} });
  const mine = [...o.channels, ...o.dms];
  const current =
    mine.find((x) => x.id === c) ??
    (c || narrow ? undefined : o.channels.find((x) => x.kind === "text"));
  const peeked = !current && c ? all.data?.find((d) => d.id === c) : undefined;
  const text = o.channels.filter((x) => x.kind === "text");
  const voice = o.channels.filter((x) => x.kind === "voice");
  const showList = !narrow || (!current && !peeked);

  return (
    <div className="page talk-page">
      <h1 className="sr-only">Channels and messages</h1>
      <div className={`talk ${narrow ? "is-narrow" : ""}`}>
        {showList && (
          <aside className="talk-side" aria-label="Channels">
            <div className="talk-side-scroll">
              <SideHead
                label="Text channels"
                {...(o.canManage ? { add: () => setEditing({ kind: "text" }) } : {})}
              />
              {!text.length && (
                <p className="talk-none">
                  {o.canManage ? "Make the first one with the plus." : "None yet."}
                </p>
              )}
              {text.map((ch) => (
                <ChannelRow
                  key={ch.id}
                  ch={ch}
                  active={current?.id === ch.id}
                  onPick={() => pick(ch.id)}
                  {...(o.canManage ? { onEdit: () => setEditing(ch) } : {})}
                />
              ))}
              <SideHead
                label="Voice channels"
                {...(o.canManage ? { add: () => setEditing({ kind: "voice" }) } : {})}
              />
              {!voice.length && (
                <p className="talk-none">
                  {o.canManage ? "Make one to talk together." : "None yet."}
                </p>
              )}
              {voice.map((ch) => (
                <VoiceRow
                  key={ch.id}
                  ch={ch}
                  active={current?.id === ch.id}
                  onPick={() => pick(ch.id)}
                  {...(o.canManage ? { onEdit: () => setEditing(ch) } : {})}
                />
              ))}
              <SideHead
                label="Private messages"
                {...(o.canMessage ? { add: () => setWriting(true) } : {})}
              />
              {!o.dms.length && (
                <p className="talk-none">
                  {o.canMessage ? "Write to someone with the plus." : "Nobody has written yet."}
                </p>
              )}
              {o.dms.map((ch) => (
                <ChannelRow
                  key={ch.id}
                  ch={ch}
                  active={current?.id === ch.id}
                  onPick={() => pick(ch.id)}
                />
              ))}
              {o.canReadAll && (
                <>
                  <button
                    type="button"
                    className="talk-peek"
                    aria-expanded={peek}
                    onClick={() => setPeek(!peek)}
                  >
                    {peek ? "Hide everyone's messages" : "Everyone's private messages"}
                  </button>
                  {peek &&
                    (all.isPending ? (
                      <Spinner />
                    ) : !all.data?.length ? (
                      <p className="talk-none">Nobody has written privately yet.</p>
                    ) : (
                      all.data.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className={`talk-row ${c === d.id ? "is-active" : ""}`}
                          onClick={() => pick(d.id)}
                        >
                          <span className="talk-row-name">{d.names.join(" and ")}</span>
                          <small>{timeAgo(d.lastAt)}</small>
                        </button>
                      ))
                    ))}
                </>
              )}
            </div>
            {o.canManage && (
              <button type="button" className="talk-sounds" onClick={() => setModerating(true)}>
                <Shield size={16} /> Moderation
                {o.limits.length > 0 && <span className="talk-count">{o.limits.length}</span>}
              </button>
            )}
            <button type="button" className="talk-sounds" onClick={() => setSounds(true)}>
              <BellRing size={16} /> Voice and sounds
            </button>
          </aside>
        )}
        {(!narrow || !showList) && (
          <section className="talk-main">
            {current?.kind === "voice" ? (
              <VoiceRoom
                ch={current}
                ready={o.voiceReady}
                until={o.myLimit?.until ?? null}
                onPerson={setPerson}
                onBack={() => pick(undefined)}
              />
            ) : current || peeked ? (
              <Conversation
                key={current?.id ?? peeked!.id}
                channelId={current?.id ?? peeked!.id}
                ch={current ?? null}
                title={current?.name ?? peeked!.names.join(" and ")}
                me={o.me}
                tidy={o.canManage}
                limit={o.myLimit}
                onPerson={setPerson}
                onBack={() => pick(undefined)}
              />
            ) : (
              <Empty
                icon={<MessageCircle size={22} />}
                title={c ? "You can't open that one" : "Pick a channel"}
                text={
                  c
                    ? "It was deleted, or it isn't open to your role."
                    : o.canManage
                      ? "Or make the first one with the plus next to Text channels."
                      : "A host or admin can make channels here."
                }
              />
            )}
          </section>
        )}
      </div>
      {editing && (
        <ChannelForm
          key={editing.id ?? "new"}
          start={editing}
          onClose={() => setEditing(null)}
          onSaved={(id) => {
            setEditing(null);
            pick(id);
          }}
          onDeleted={() => {
            setEditing(null);
            pick(undefined);
          }}
        />
      )}
      {writing && (
        <PickPerson
          onClose={() => setWriting(false)}
          onOpened={(id) => {
            setWriting(false);
            pick(id);
          }}
        />
      )}
      {moderating && (
        <ModerationModal
          onClose={() => setModerating(false)}
          onPerson={(who) => {
            setModerating(false);
            setPerson(who);
          }}
        />
      )}
      {person && <PersonSheet key={person.id} who={person} onClose={() => setPerson(null)} />}
      <SoundSettingsModal open={sounds} onClose={() => setSounds(false)} />
    </div>
  );
}

function SideHead({ label, add }: { label: string; add?: () => void }) {
  return (
    <div className="talk-head">
      <span>{label}</span>
      {add && (
        <button
          type="button"
          className="icon-btn"
          aria-label={`Add to ${label.toLowerCase()}`}
          onClick={add}
        >
          <Plus size={16} />
        </button>
      )}
    </div>
  );
}

function ChannelRow({
  ch,
  active,
  onPick,
  onEdit,
}: {
  ch: ChatChannel;
  active: boolean;
  onPick: () => void;
  onEdit?: () => void;
}) {
  const loud = ch.unread > 0 && ch.notify !== "none";
  return (
    <div className="talk-line">
      <button
        type="button"
        className={`talk-row ${active ? "is-active" : ""} ${loud ? "is-new" : ""}`}
        aria-current={active ? "page" : undefined}
        onClick={onPick}
      >
        {ch.kind === "dm" ? (
          <Avatar name={ch.name} size={22} />
        ) : ch.minRole === "staff" ? (
          <Hash size={16} />
        ) : (
          <Lock size={15} />
        )}
        <span className="talk-row-name">{ch.name}</span>
        {loud && (ch.mentioned || ch.notify === "all") && (
          <span className={`talk-count ${ch.mentioned ? "is-you" : ""}`}>
            {ch.unread > 99 ? "99+" : ch.unread}
          </span>
        )}
      </button>
      {onEdit && (
        <button
          type="button"
          className="icon-btn talk-edit"
          aria-label={`Change ${ch.name}`}
          onClick={onEdit}
        >
          <Settings2 size={14} />
        </button>
      )}
    </div>
  );
}

function VoiceRow({
  ch,
  active,
  onPick,
  onEdit,
}: {
  ch: ChatChannel;
  active: boolean;
  onPick: () => void;
  onEdit?: () => void;
}) {
  return (
    <>
      <div className="talk-line">
        <button
          type="button"
          className={`talk-row ${active ? "is-active" : ""}`}
          aria-current={active ? "page" : undefined}
          onClick={onPick}
        >
          <Volume2 size={16} />
          <span className="talk-row-name">{ch.name}</span>
          {ch.userLimit > 0 && (
            <small>
              {ch.voice.length}/{ch.userLimit}
            </small>
          )}
        </button>
        {onEdit && (
          <button
            type="button"
            className="icon-btn talk-edit"
            aria-label={`Change ${ch.name}`}
            onClick={onEdit}
          >
            <Settings2 size={14} />
          </button>
        )}
      </div>
      {ch.voice.map((v) => (
        <div key={v.id} className="talk-in-voice">
          <Avatar name={v.name} src={v.avatar} size={20} />
          <span>{v.name}</span>
          <VoiceMarks v={v} size={13} />
        </div>
      ))}
    </>
  );
}

// ------------------------------------------------------------------ voice
/** Muted or deafened. Red when a host did it. */
function VoiceMarks({
  v,
  size,
}: {
  v: { muted: boolean; deafened: boolean; hostMuted: boolean; hostDeafened: boolean };
  size: number;
}) {
  const deaf = v.deafened || v.hostDeafened;
  return (
    <>
      {(v.muted || v.hostMuted) && (
        <MicOff
          size={size}
          className={v.hostMuted ? "bad-text" : ""}
          aria-label={v.hostMuted ? "Muted by a host" : "Muted"}
        />
      )}
      {deaf && (
        <HeadphoneOff
          size={size}
          className={v.hostDeafened ? "bad-text" : ""}
          aria-label={v.hostDeafened ? "Deafened by a host" : "Deafened"}
        />
      )}
    </>
  );
}

function VoiceRoom({
  ch,
  ready,
  until,
  onPerson,
  onBack,
}: {
  ch: ChatChannel;
  ready: boolean;
  until: string | null;
  onPerson: (who: Who) => void;
  onBack: () => void;
}) {
  const { voice, overview } = useChat();
  const s = voice.state;
  const here = s.channelId === ch.id;
  const people =
    here && s.people.length ? s.people : ch.voice.map((v) => ({ ...v, speaking: false }));
  const known = new Map(ch.voice.map((v) => [v.id, v]));
  const full = !here && ch.userLimit > 0 && ch.voice.length >= ch.userLimit;
  return (
    <>
      <header className="talk-top">
        <button type="button" className="icon-btn talk-back" aria-label="Back" onClick={onBack}>
          <ArrowLeft size={18} />
        </button>
        <div>
          <h2>{ch.name}</h2>
          {ch.topic && <p>{ch.topic}</p>}
        </div>
      </header>
      <div className="voice-room">
        {people.length ? (
          <ul className="voice-people">
            {people.map((p) => {
              const k = known.get(p.id);
              const own = p.id === overview?.me;
              const marks = {
                muted: p.muted,
                deafened: own && here ? s.deaf : !!k?.deafened,
                hostMuted: own && here ? s.hostMuted : !!k?.hostMuted,
                hostDeafened: own && here ? s.hostDeaf : !!k?.hostDeafened,
              };
              return (
                <li key={p.id} className={p.speaking ? "is-speaking" : ""}>
                  <button
                    type="button"
                    disabled={own || (!here && !overview?.canManage)}
                    onClick={() => onPerson({ id: p.id, name: p.name, avatar: k?.avatar ?? null })}
                  >
                    <Avatar name={p.name} src={k?.avatar ?? null} size={72} />
                    <span>
                      <b title={p.name}>{p.name}</b>
                      <VoiceMarks v={marks} size={14} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="voice-quiet">Nobody is here yet.</p>
        )}
        {!ready ? (
          <p className="voice-note">
            Voice isn't switched on yet. It works as soon as the Mantra team connects it.
          </p>
        ) : until ? (
          <p className="voice-note">A host timed you out until {dayAndClock(until)}.</p>
        ) : here ? (
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => void voice.leave()}
            disabled={s.status === "joining"}
          >
            {s.status === "joining" ? "Connecting…" : "Leave"}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-light"
            disabled={full}
            onClick={() => void voice.join({ id: ch.id, name: ch.name })}
          >
            {full ? "This channel is full" : s.channelId ? "Switch to this channel" : "Join voice"}
          </button>
        )}
      </div>
    </>
  );
}

// ------------------------------------------------------------------ text
const dayOf = (iso: string) => new Date(iso).toDateString();
const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });
};
const dayAndClock = (iso: string) =>
  dayLabel(iso) === "Today" ? clock(iso) : `${clock(iso)} on ${dayLabel(iso)}`;
const slowText = (s: number) =>
  s < 60 ? `${s} seconds` : s === 60 ? "minute" : s < 3600 ? `${s / 60} minutes` : "hour";
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function Conversation({
  channelId,
  ch,
  title,
  me,
  tidy,
  limit,
  onPerson,
  onBack,
}: {
  channelId: string;
  /** Empty when an admin is reading somebody else's private messages. */
  ch: ChatChannel | null;
  title: string;
  me: string;
  tidy: boolean;
  limit: ChannelLimit | null;
  onPerson: (who: Who) => void;
  onBack: () => void;
}) {
  const chat = useChat();
  const id = chat.workspaceId;
  const client = useQueryClient();
  const loadFn = useServerFn(channelMessages);
  const readFn = useServerFn(markChannelRead);
  const editFn = useServerFn(editMessage);
  const removeFn = useServerFn(deleteMessage);
  const people = usePeople(id);
  const key = useMemo(() => ["chat-messages", channelId], [channelId]);
  const q = useQuery({
    queryKey: key,
    queryFn: () => loadFn({ data: { id, channelId } }),
    refetchInterval: 3000,
  });
  const [older, setOlder] = useState<ChatMessage[]>([]);
  const [more, setMore] = useState<boolean | null>(null);
  const [replying, setReplying] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const isDm = !ch || ch.kind === "dm";

  const newest = q.data?.messages;
  const list = useMemo(() => {
    const first = newest?.[0]?.created_at;
    return [...older.filter((m) => !first || m.created_at < first), ...(newest ?? [])];
  }, [older, newest]);
  const lastId = list.at(-1)?.id;

  // Stay at the newest message, unless they scrolled up to read.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lastId, q.isPending]);

  const { setOpen, refresh } = chat;
  const readable = !!ch;
  useEffect(() => {
    setOpen(channelId);
    return () => setOpen(null);
  }, [channelId, setOpen]);
  useEffect(() => {
    if (!readable || !lastId) return;
    const mark = () => {
      if (!document.hidden) void readFn({ data: { id, channelId } }).then(refresh, () => {});
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [readable, lastId, channelId, id, readFn, refresh]);

  const loadOlder = useMutation({
    mutationFn: () => loadFn({ data: { id, channelId, before: list[0]!.created_at } }),
    onSuccess: (r) => {
      const el = scroller.current;
      const from = el ? el.scrollHeight - el.scrollTop : 0;
      setOlder((o) => [...r.messages, ...o]);
      setMore(r.more);
      requestAnimationFrame(() => el && (el.scrollTop = el.scrollHeight - from));
    },
    onError: (e) => toast.error(e.message),
  });
  const again = () => client.invalidateQueries({ queryKey: key });
  const saveEdit = useMutation({
    mutationFn: (v: { id: string; text: string }) =>
      editFn({ data: { id, messageId: v.id, content: v.text } }),
    onSuccess: (_r, v) => {
      setEditing(null);
      setOlder((o) => o.map((m) => (m.id === v.id ? { ...m, content: v.text } : m)));
      void again();
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (messageId: string) => removeFn({ data: { id, messageId } }),
    onSuccess: (_r, gone) => {
      setOlder((o) => o.filter((m) => m.id !== gone));
      void again();
    },
    onError: (e) => toast.error(e.message),
  });
  const setNotify = (notify: NotifyLevel) =>
    void readFn({ data: { id, channelId, notify } }).then(refresh, (e: Error) =>
      toast.error(e.message),
    );
  const names = (people.data ?? []).map((p) => p.name);
  const avatars = new Map((people.data ?? []).map((p) => [p.userId, p.avatar]));
  const hasMore = more ?? q.data?.more ?? false;

  return (
    <>
      <header className="talk-top">
        <button type="button" className="icon-btn talk-back" aria-label="Back" onClick={onBack}>
          <ArrowLeft size={18} />
        </button>
        <div>
          <h2>{ch && ch.kind === "text" ? `#${title}` : title}</h2>
          {ch && (ch.topic || ch.slowSeconds > 0) && (
            <p>
              {[
                ch.topic,
                ch.slowSeconds > 0 && `Slow mode: one message every ${slowText(ch.slowSeconds)}`,
              ]
                .filter(Boolean)
                .join(". ")}
            </p>
          )}
          {isDm && (
            <p>
              {ch
                ? "Admins of this workspace can read private messages."
                : "You're reading this as an admin. You can't write here."}
            </p>
          )}
        </div>
        {ch && (
          <div className="talk-notify">
            <Select
              size="sm"
              label="Notify me about"
              value={ch.notify}
              searchable={false}
              onChange={(v) => setNotify(v as NotifyLevel)}
              options={[
                { value: "all", label: "All messages" },
                ...(isDm ? [] : [{ value: "mentions", label: "Only @mentions" }]),
                { value: "none", label: "Muted" },
              ]}
            />
          </div>
        )}
      </header>
      <div
        className="talk-scroll"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        {q.error ? (
          <ErrorNote error={q.error} />
        ) : q.isPending ? (
          <Spinner />
        ) : !list.length ? (
          <p className="talk-start">
            {isDm ? `Say hi to ${title}.` : `This is the start of #${title}.`}
          </p>
        ) : (
          <>
            {hasMore && (
              <button
                type="button"
                className="btn btn-ghost btn-sm talk-older"
                disabled={loadOlder.isPending}
                onClick={() => loadOlder.mutate()}
              >
                Show older messages
              </button>
            )}
            {list.map((m, i) => {
              const prev = list[i - 1];
              const newDay = !prev || dayOf(prev.created_at) !== dayOf(m.created_at);
              const together =
                !newDay &&
                !m.reply_text &&
                prev.author_id === m.author_id &&
                Date.parse(m.created_at) - Date.parse(prev.created_at) < 300_000;
              const mine = m.author_id === me;
              return (
                <Fragment key={m.id}>
                  {newDay && <div className="talk-day">{dayLabel(m.created_at)}</div>}
                  <article
                    className={`talk-msg ${together ? "is-together" : ""} ${m.mentions?.includes(me) ? "is-for-me" : ""}`}
                  >
                    {!together && (
                      <Avatar
                        name={m.author_name}
                        src={avatars.get(m.author_id) ?? null}
                        size={36}
                      />
                    )}
                    <div className="talk-msg-main">
                      {m.reply_text && (
                        <p className="talk-msg-reply">
                          <CornerUpLeft size={12} /> <b>{m.reply_name}</b> {m.reply_text}
                        </p>
                      )}
                      {!together && (
                        <div className="talk-msg-by">
                          <strong>{m.author_name}</strong>
                          <time dateTime={m.created_at}>{clock(m.created_at)}</time>
                        </div>
                      )}
                      {editing?.id === m.id ? (
                        <form
                          className="talk-msg-edit"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (editing.text.trim())
                              saveEdit.mutate({ id: m.id, text: editing.text.trim() });
                          }}
                        >
                          <input
                            autoFocus
                            aria-label="Change your message"
                            value={editing.text}
                            maxLength={2000}
                            onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
                            onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
                          />
                          <button className="btn btn-light btn-sm" disabled={saveEdit.isPending}>
                            Save
                          </button>
                        </form>
                      ) : (
                        <p className="talk-msg-text">
                          {pieces(m.content, names).map((p, j) =>
                            p.kind === "link" ? (
                              <a
                                key={j}
                                href={p.text}
                                target="_blank"
                                rel="noopener noreferrer nofollow"
                              >
                                {p.text}
                              </a>
                            ) : p.kind === "name" ? (
                              <mark key={j}>{p.text}</mark>
                            ) : (
                              <Fragment key={j}>{p.text}</Fragment>
                            ),
                          )}
                          {m.edited_at && <small className="talk-msg-edited"> (edited)</small>}
                        </p>
                      )}
                    </div>
                    {ch && editing?.id !== m.id && (
                      <div className="talk-msg-tools">
                        {ch.canWrite && (
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label="Reply"
                            title="Reply"
                            onClick={() => setReplying(m)}
                          >
                            <CornerUpLeft size={15} />
                          </button>
                        )}
                        {mine && ch.canWrite && (
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label="Edit"
                            title="Edit"
                            onClick={() => setEditing({ id: m.id, text: m.content })}
                          >
                            <Pencil size={14} />
                          </button>
                        )}
                        {tidy && !mine && m.author_id && (
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={`Moderate ${m.author_name}`}
                            title="Moderate"
                            onClick={() => onPerson({ id: m.author_id!, name: m.author_name })}
                          >
                            <Shield size={14} />
                          </button>
                        )}
                        {(mine || (tidy && !isDm)) && (
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label="Delete"
                            title="Delete"
                            onClick={() =>
                              void confirmed("Delete this message?", {
                                confirmLabel: "Delete",
                                danger: true,
                              }).then((ok) => ok && remove.mutate(m.id))
                            }
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                </Fragment>
              );
            })}
          </>
        )}
      </div>
      {ch &&
        (ch.canWrite ? (
          <Composer
            channelId={channelId}
            placeholder={isDm ? `Write to ${title}` : `Write in #${title}`}
            names={names}
            replying={replying}
            onCancelReply={() => setReplying(null)}
            onSent={(m) => {
              setReplying(null);
              stick.current = true;
              client.setQueryData<Awaited<ReturnType<typeof channelMessages>>>(key, (d) =>
                d && !d.messages.some((x) => x.id === m.id)
                  ? { ...d, messages: [...d.messages, m] }
                  : d,
              );
              void again();
            }}
          />
        ) : (
          <p className="talk-readonly">
            {limit?.until && !isDm
              ? `A host timed you out until ${dayAndClock(limit.until)}. ${limit.reason ?? ""}`
              : "Only hosts can write here."}
          </p>
        ))}
    </>
  );
}

function Composer({
  channelId,
  placeholder,
  names,
  replying,
  onCancelReply,
  onSent,
}: {
  channelId: string;
  placeholder: string;
  names: string[];
  replying: ChatMessage | null;
  onCancelReply: () => void;
  onSent: (m: ChatMessage) => void;
}) {
  const { workspaceId } = useChat();
  const sendFn = useServerFn(sendMessage);
  const [text, setText] = useState("");
  const [cursor, setCursor] = useState(0);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const send = useMutation({
    mutationFn: (content: string) =>
      sendFn({
        data: {
          id: workspaceId,
          channelId,
          content,
          ...(replying ? { replyTo: replying.id } : {}),
        },
      }),
    onSuccess: onSent,
    onError: (e, content) => {
      // Give them their words back.
      setText((now) => now || content);
      toast.error(e.message);
    },
  });
  useEffect(() => {
    if (replying) box.current?.focus();
  }, [replying]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  const typing = typingName(text, cursor);
  const matches = typing
    ? names.filter((n) => n.toLowerCase().includes(typing.query)).slice(0, 6)
    : [];
  const picked = Math.min(at, matches.length - 1);
  const insert = (name: string) => {
    if (!typing) return;
    const next = `${text.slice(0, typing.start)}@${name} `;
    setText(next + text.slice(cursor));
    setCursor(next.length);
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(next.length, next.length);
    });
  };
  const submit = () => {
    const content = text.trim();
    if (!content || send.isPending) return;
    setText("");
    setCursor(0);
    send.mutate(content);
  };
  return (
    <form
      className="talk-write"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {matches.length > 0 && (
        <ul className="talk-names" role="listbox" aria-label="People">
          {matches.map((n, i) => (
            <li key={n} role="option" aria-selected={i === picked}>
              <button
                type="button"
                className={i === picked ? "is-active" : ""}
                onMouseDown={(e) => {
                  e.preventDefault();
                  insert(n);
                }}
              >
                @{n}
              </button>
            </li>
          ))}
        </ul>
      )}
      {replying && (
        <div className="talk-replying">
          <span>
            Replying to <b>{replying.author_name}</b>
          </span>
          <button
            type="button"
            className="icon-btn"
            aria-label="Don't reply"
            onClick={onCancelReply}
          >
            <X size={14} />
          </button>
        </div>
      )}
      <div className="talk-box">
        <textarea
          ref={box}
          rows={1}
          value={text}
          maxLength={2000}
          placeholder={placeholder}
          aria-label={placeholder}
          onChange={(e) => {
            setText(e.target.value);
            setCursor(e.target.selectionStart);
            setAt(0);
          }}
          onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
          onKeyDown={(e) => {
            if (matches.length) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const step = e.key === "ArrowDown" ? 1 : -1;
                setAt((picked + step + matches.length) % matches.length);
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                insert(matches[picked]!);
                return;
              }
            }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <button className="icon-btn" aria-label="Send" disabled={!text.trim() || send.isPending}>
          <Send size={17} />
        </button>
      </div>
    </form>
  );
}

// ------------------------------------------------------------------ forms
function ChannelForm({
  start,
  onClose,
  onSaved,
  onDeleted,
}: {
  start: Partial<ChatChannel>;
  onClose: () => void;
  onSaved: (id: string) => void;
  onDeleted: () => void;
}) {
  const { workspaceId, refresh } = useChat();
  const saveFn = useServerFn(saveChannel);
  const removeFn = useServerFn(deleteChannel);
  const voice = start.kind === "voice";
  const [name, setName] = useState(start.name ?? "");
  const [topic, setTopic] = useState(start.topic ?? "");
  const [minRole, setMinRole] = useState(start.minRole ?? "staff");
  const [readOnly, setReadOnly] = useState(start.readOnly ?? false);
  const [limit, setLimit] = useState(String(start.userLimit ?? 0));
  const [slow, setSlow] = useState(String(start.slowSeconds ?? 0));
  const save = useMutation({
    mutationFn: () =>
      saveFn({
        data: {
          id: workspaceId,
          ...(start.id ? { channelId: start.id } : {}),
          kind: voice ? "voice" : "text",
          name,
          topic,
          minRole,
          readOnly,
          userLimit: Number(limit),
          slowSeconds: voice ? 0 : Number(slow),
        },
      }),
    onSuccess: (r) => {
      refresh();
      onSaved(r.id);
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: () => removeFn({ data: { id: workspaceId, channelId: start.id! } }),
    onSuccess: () => {
      refresh();
      onDeleted();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={start.id ? `Change ${start.name}` : voice ? "New voice channel" : "New text channel"}
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Name">
          <input
            autoFocus
            required
            maxLength={40}
            value={name}
            placeholder={voice ? "Staff lounge" : "general"}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="What it's for (optional)">
          <input value={topic} maxLength={200} onChange={(e) => setTopic(e.target.value)} />
        </Field>
        <Field label="Who can open it" block>
          <Select
            label="Who can open it"
            value={minRole}
            searchable={false}
            onChange={(v) => setMinRole(v as typeof minRole)}
            options={[
              { value: "staff", label: "Everyone on staff" },
              { value: "manager", label: "Managers and admins" },
              { value: "admin", label: "Only admins" },
            ]}
          />
        </Field>
        {voice ? (
          <Field label="How many people fit" block>
            <Select
              label="How many people fit"
              value={limit}
              searchable={false}
              onChange={setLimit}
              options={[
                { value: "0", label: "No limit" },
                ...[2, 5, 10, 15, 25, 50].map((n) => ({ value: String(n), label: `${n} people` })),
              ]}
            />
          </Field>
        ) : (
          <>
            <Field
              label="Slow mode"
              hint="How long people wait between messages. Not for hosts."
              block
            >
              <Select
                label="Slow mode"
                value={slow}
                searchable={false}
                onChange={setSlow}
                options={[
                  { value: "0", label: "Off" },
                  { value: "5", label: "5 seconds" },
                  { value: "10", label: "10 seconds" },
                  { value: "30", label: "30 seconds" },
                  { value: "60", label: "1 minute" },
                  { value: "300", label: "5 minutes" },
                  { value: "3600", label: "1 hour" },
                ]}
              />
            </Field>
            <div className="switch-line">
              <span>
                <strong>Only hosts can write</strong>
                <small>Everyone else can read. Good for rules or news.</small>
              </span>
              <Toggle label="Only hosts can write" checked={readOnly} onChange={setReadOnly} />
            </div>
          </>
        )}
        <div className="form-actions">
          {start.id && (
            <button
              type="button"
              className="btn btn-ghost bad"
              onClick={() =>
                void confirmed(`Delete ${start.name}?`, {
                  body: voice
                    ? "Everyone in it is taken out."
                    : "All its messages are deleted too. This can't be undone.",
                  confirmLabel: "Delete",
                  danger: true,
                }).then((ok) => ok && remove.mutate())
              }
            >
              Delete
            </button>
          )}
          <button className="btn btn-light" disabled={save.isPending || !name.trim()}>
            {start.id ? "Save" : "Make channel"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function PickPerson({
  onClose,
  onOpened,
}: {
  onClose: () => void;
  onOpened: (id: string) => void;
}) {
  const { workspaceId, refresh } = useChat();
  const people = usePeople(workspaceId);
  const openFn = useServerFn(openDm);
  const [find, setFind] = useState("");
  const start = useMutation({
    mutationFn: (userId: string) => openFn({ data: { id: workspaceId, userId } }),
    onSuccess: (r) => {
      refresh();
      onOpened(r.id);
    },
    onError: (e) => toast.error(e.message),
  });
  const list = (people.data ?? []).filter(
    (p) => p.userId && !p.me && p.name.toLowerCase().includes(find.trim().toLowerCase()),
  );
  return (
    <Modal
      open
      onClose={onClose}
      title="Write to someone"
      description="Only people who have joined this workspace on the website. Admins can read private messages."
    >
      <label className="copy-search team-search">
        <Search size={15} />
        <input
          autoFocus
          value={find}
          placeholder="Find a name"
          aria-label="Find a name"
          onChange={(e) => setFind(e.target.value)}
        />
      </label>
      {people.isPending ? (
        <Spinner />
      ) : !list.length ? (
        <p className="muted">Nobody found.</p>
      ) : (
        <div className="pick-list">
          {list.map((p) => (
            <button
              key={p.key}
              type="button"
              disabled={start.isPending}
              onClick={() => start.mutate(p.userId!)}
            >
              <Avatar name={p.name} src={p.avatar} size={32} />
              <span>
                <strong>{p.name}</strong>
                {p.rank && <small>{p.rank}</small>}
              </span>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}
