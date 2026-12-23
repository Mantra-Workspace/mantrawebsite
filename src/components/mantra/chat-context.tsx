import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Headphones, HeadphoneOff, Mic, MicOff, PhoneOff, X } from "lucide-react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useMantraAuth } from "./auth-context";
import { useVoice, type Voice } from "./use-voice";
import { chatOverview, type ChatChannel } from "@/lib/mantra/chat.functions";
import {
  loadSettings,
  playSound,
  START_SETTINGS,
  storeSettings,
  type SoundSettings,
} from "@/lib/mantra/sounds";

type Overview = Awaited<ReturnType<typeof chatOverview>>;
interface Chat {
  workspaceId: string;
  overview: Overview | undefined;
  error: unknown;
  refresh: () => void;
  voice: Voice;
  settings: SoundSettings;
  setSettings: (s: SoundSettings) => boolean;
  /** The conversation on screen, so it doesn't notify about itself. */
  setOpen: (channelId: string | null) => void;
  unread: number;
}
const Context = createContext<Chat | null>(null);

export function useChat() {
  const c = useContext(Context);
  if (!c) throw new Error("Chat only works inside a workspace.");
  return c;
}

interface Popup {
  id: string;
  channel: string;
  where: string;
  author: string;
  text: string;
}

/** Keeps up with every channel while a workspace is open: new messages, sounds and voice. */
export function ChatProvider({
  workspaceId,
  enabled,
  children,
}: {
  workspaceId: string;
  enabled: boolean;
  children: ReactNode;
}) {
  const { user } = useMantraAuth();
  const client = useQueryClient();
  const navigate = useNavigate();
  const load = useServerFn(chatOverview);
  const [settings, setLocal] = useState<SoundSettings>(START_SETTINGS);
  const [open, setOpen] = useState<string | null>(null);
  const [popups, setPopups] = useState<Popup[]>([]);
  useEffect(() => setLocal(loadSettings()), []);

  const key = useMemo(() => ["chat", workspaceId], [workspaceId]);
  const refresh = useCallback(() => {
    void client.invalidateQueries({ queryKey: key });
  }, [client, key]);
  const voice = useVoice(workspaceId, settings, refresh);
  const busy = !!open || voice.state.status !== "off";
  const q = useQuery({
    queryKey: key,
    queryFn: () => load({ data: { id: workspaceId } }),
    enabled: enabled && !!user,
    retry: 1,
    // Before the database update there is nothing to keep asking for.
    refetchInterval: (query) => (query.state.error ? false : busy ? 4000 : 15000),
    // Notifications are for when you're looking at something else.
    refetchIntervalInBackground: true,
  });

  const go = useCallback(
    (channelId: string) =>
      void navigate({
        to: "/w/$workspaceId/chat",
        params: { workspaceId },
        search: { c: channelId },
      }),
    [navigate, workspaceId],
  );

  // A host moved me to another voice channel: follow.
  const moveTo = q.data?.moveTo ?? null;
  const { join } = voice;
  const inVoice = voice.state.status === "on" ? voice.state.channelId : null;
  const moveName = q.data?.channels.find((c) => c.id === moveTo)?.name;
  useEffect(() => {
    if (!moveTo || !moveName || !inVoice || moveTo === inVoice) return;
    toast(`A host moved you to ${moveName}.`);
    void join({ id: moveTo, name: moveName });
  }, [moveTo, moveName, inVoice, join]);

  // Compare with what was there before: only messages that came in since then make a noise.
  const seen = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    if (!q.data) return;
    const all: ChatChannel[] = [...q.data.dms, ...q.data.channels];
    const before = seen.current;
    seen.current = new Map([
      ...(before ?? []),
      ...all.flatMap((c) => (c.latest ? [[c.id, c.latest.id] as const] : [])),
    ]);
    if (!before) return;
    const fresh = all.filter(
      (c) =>
        c.latest &&
        before.get(c.id) !== c.latest.id &&
        // Deleting the newest message shouldn't announce the one before it.
        Date.now() - Date.parse(c.latest.at) < 120_000 &&
        c.notify !== "none" &&
        (c.notify === "all" || c.latest.mentionsMe) &&
        !(c.id === open && !document.hidden),
    );
    if (!fresh.length) return;
    playSound(fresh.some((c) => c.latest!.mentionsMe) ? "mention" : "message", settings);
    const cards = fresh.slice(0, 3).map((c): Popup => ({
      id: c.latest!.id,
      channel: c.id,
      where: c.kind === "dm" ? "Private message" : `#${c.name}`,
      author: c.latest!.author,
      text: c.latest!.text,
    }));
    if (settings.popups) setPopups((p) => [...cards, ...p].slice(0, 3));
    if (settings.desktop && document.hidden && "Notification" in window) {
      if (Notification.permission === "granted")
        for (const c of cards) {
          try {
            const n = new Notification(`${c.author} · ${c.where}`, {
              body: c.text,
              tag: c.channel,
            });
            n.onclick = () => {
              window.focus();
              go(c.channel);
            };
          } catch {
            /* some phones only allow these from an installed app */
          }
        }
    }
  }, [q.data, open, settings, go]);
  useEffect(() => {
    if (!popups.length) return;
    const t = window.setTimeout(() => setPopups((p) => p.slice(0, -1)), 6000);
    return () => window.clearTimeout(t);
  }, [popups]);

  const setSettings = useCallback((s: SoundSettings) => {
    if (!storeSettings(s)) {
      toast.error("Your browser has no room left for that. Pick a smaller sound.");
      return false;
    }
    setLocal(s);
    return true;
  }, []);
  const unread = useMemo(
    () =>
      [...(q.data?.dms ?? []), ...(q.data?.channels ?? [])]
        .filter((c) => c.notify !== "none")
        .reduce((n, c) => n + (c.notify === "mentions" && !c.mentioned ? 0 : c.unread), 0),
    [q.data],
  );
  const value: Chat = {
    workspaceId,
    overview: q.data,
    error: q.error,
    refresh,
    voice,
    settings,
    setSettings,
    setOpen,
    unread,
  };
  return (
    <Context.Provider value={value}>
      {children}
      {popups.length > 0 &&
        createPortal(
          <div className="popups talk-popups" aria-live="polite">
            {popups.map((p) => (
              <div key={p.id} className="popup">
                <button
                  type="button"
                  className="popup-main"
                  onClick={() => {
                    setPopups((all) => all.filter((x) => x.id !== p.id));
                    go(p.channel);
                  }}
                >
                  <span className="popup-tag">{p.where}</span>
                  <strong>{p.author}</strong>
                  <small>{p.text}</small>
                </button>
                <button
                  type="button"
                  className="popup-close"
                  aria-label="Dismiss"
                  onClick={() => setPopups((all) => all.filter((x) => x.id !== p.id))}
                >
                  <X size={15} />
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </Context.Provider>
  );
}

const NOISE = { krisp: "Krisp on", basic: "Noise reduction on", off: "Noise reduction off" };

/** The voice controls, on every workspace page while you're in a channel. */
export function VoiceBar({ phone = false }: { phone?: boolean }) {
  const { voice, workspaceId } = useChat();
  const navigate = useNavigate();
  const s = voice.state;
  if (s.status === "off") return null;
  return (
    <div className={`voice-bar ${phone ? "is-phone" : ""}`} role="region" aria-label="Voice">
      <button
        type="button"
        className="voice-bar-where"
        onClick={() =>
          void navigate({
            to: "/w/$workspaceId/chat",
            params: { workspaceId },
            search: { c: s.channelId ?? undefined },
          })
        }
      >
        <strong className={s.status === "on" ? "is-on" : ""}>
          {s.status === "on"
            ? "Voice connected"
            : s.status === "joining"
              ? "Connecting…"
              : "Reconnecting…"}
        </strong>
        <small>
          {s.channelName}
          {s.status === "on" && `, ${NOISE[s.noise]}`}
        </small>
      </button>
      <div className="voice-bar-buttons">
        <button
          type="button"
          className={`icon-btn ${s.muted ? "is-cut" : ""}`}
          aria-pressed={s.muted}
          aria-label={s.muted ? "Unmute" : "Mute"}
          title={s.hostMuted ? "A host muted you" : s.muted ? "Unmute" : "Mute"}
          disabled={s.status !== "on" || s.hostMuted}
          onClick={() => void voice.setMuted(!s.muted)}
        >
          {s.muted ? <MicOff size={17} /> : <Mic size={17} />}
        </button>
        <button
          type="button"
          className={`icon-btn ${s.deaf || s.hostDeaf ? "is-cut" : ""}`}
          aria-pressed={s.deaf}
          aria-label={s.deaf ? "Undeafen" : "Deafen"}
          title={s.hostDeaf ? "A host deafened you" : s.deaf ? "Undeafen" : "Deafen"}
          disabled={s.status !== "on" || s.hostDeaf}
          onClick={() => void voice.setDeaf(!s.deaf)}
        >
          {s.deaf || s.hostDeaf ? <HeadphoneOff size={17} /> : <Headphones size={17} />}
        </button>
        <button
          type="button"
          className="icon-btn voice-leave"
          aria-label="Leave voice"
          title="Leave voice"
          onClick={() => void voice.leave()}
        >
          <PhoneOff size={17} />
        </button>
      </div>
    </div>
  );
}
