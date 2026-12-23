import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { HeadphoneOff, Headphones, Mic, MicOff, PhoneOff } from "lucide-react";
import { toast } from "sonner";
import { useChat } from "./chat-context";
import { Select } from "./controls";
import { Avatar, ErrorNote, Field, Modal, Spinner, timeAgo } from "./ui";
import {
  channelLog,
  limitVoice,
  moveInVoice,
  removeFromVoice,
  timeoutPerson,
} from "@/lib/mantra/chat.functions";

export interface Who {
  id: string;
  name: string;
  avatar?: string | null;
}

const LENGTHS = [
  { value: "5", label: "5 minutes" },
  { value: "10", label: "10 minutes" },
  { value: "60", label: "1 hour" },
  { value: "1440", label: "1 day" },
  { value: "10080", label: "1 week" },
  { value: "40320", label: "4 weeks" },
];
const untilText = (iso: string) =>
  new Date(iso).toLocaleString([], {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

function useLimits() {
  const { workspaceId, refresh } = useChat();
  const client = useQueryClient();
  const limitFn = useServerFn(limitVoice);
  const outFn = useServerFn(removeFromVoice);
  const moveFn = useServerFn(moveInVoice);
  const timeFn = useServerFn(timeoutPerson);
  return useMutation({
    mutationFn: async (v: {
      userId: string;
      done: string;
      what:
        | { do: "mute" | "deafen"; on: boolean }
        | { do: "out" }
        | { do: "move"; channelId: string }
        | { do: "timeout"; minutes: number; reason: string };
    }) => {
      const ids = { id: workspaceId, userId: v.userId };
      const w = v.what;
      if (w.do === "out") await outFn({ data: ids });
      else if (w.do === "move") await moveFn({ data: { ...ids, channelId: w.channelId } });
      else if (w.do === "timeout")
        await timeFn({ data: { ...ids, minutes: w.minutes, reason: w.reason } });
      else await limitFn({ data: { ...ids, what: w.do, on: w.on } });
    },
    onSuccess: (_r, v) => void toast.success(v.done),
    onError: (e) => void toast.error(e.message),
    onSettled: () => {
      refresh();
      void client.invalidateQueries({ queryKey: ["channel-log", workspaceId] });
    },
  });
}

/** One person: how loud they are for you, and what a host can do. */
export function PersonSheet({ who, onClose }: { who: Who; onClose: () => void }) {
  const { overview: o, settings, setSettings, voice } = useChat();
  const run = useLimits();
  const [minutes, setMinutes] = useState("10");
  const [reason, setReason] = useState("");
  if (!o) return null;
  const at = o.channels.find((c) => c.voice.some((v) => v.id === who.id));
  const limit = o.limits.find((l) => l.userId === who.id);
  const withMe = voice.state.people.some((p) => p.id === who.id && !p.me);
  const host = o.canManage && who.id !== o.me;
  const others = o.channels.filter((c) => c.kind === "voice" && c.id !== at?.id);
  const act = (what: Parameters<typeof run.mutate>[0]["what"], done: string) =>
    run.mutate({ userId: who.id, what, done });
  const volume = Math.round((settings.volumes[who.id] ?? 1) * 100);
  return (
    <Modal
      open
      onClose={onClose}
      title={who.name}
      description={at ? `In ${at.name}` : "Not in voice right now"}
    >
      <div className="form person-sheet">
        {withMe && (
          <Field label={`Volume, only for you: ${volume}%`}>
            <input
              type="range"
              min={0}
              max={100}
              value={volume}
              onChange={(e) => {
                const v = Number(e.target.value) / 100;
                const { [who.id]: _old, ...rest } = settings.volumes;
                setSettings({ ...settings, volumes: v < 1 ? { ...rest, [who.id]: v } : rest });
                voice.setVolume(who.id, v);
              }}
            />
          </Field>
        )}
        {host && (
          <>
            <Field label="In voice, for everyone" block>
              <div className="person-buttons">
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={run.isPending}
                  onClick={() =>
                    act(
                      { do: "mute", on: !limit?.voiceMuted },
                      limit?.voiceMuted ? `${who.name} can talk again.` : `${who.name} is muted.`,
                    )
                  }
                >
                  {limit?.voiceMuted ? <Mic size={16} /> : <MicOff size={16} />}
                  {limit?.voiceMuted ? "Unmute" : "Mute"}
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={run.isPending}
                  onClick={() =>
                    act(
                      { do: "deafen", on: !limit?.voiceDeafened },
                      limit?.voiceDeafened
                        ? `${who.name} can hear again.`
                        : `${who.name} is deafened.`,
                    )
                  }
                >
                  {limit?.voiceDeafened ? <Headphones size={16} /> : <HeadphoneOff size={16} />}
                  {limit?.voiceDeafened ? "Undeafen" : "Deafen"}
                </button>
                {at && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={run.isPending}
                    onClick={() => act({ do: "out" }, `${who.name} was taken out of voice.`)}
                  >
                    <PhoneOff size={16} /> Take out
                  </button>
                )}
              </div>
            </Field>
            {at && others.length > 0 && (
              <Field label="Move to" block>
                <Select
                  label="Move to"
                  value=""
                  placeholder="Pick a voice channel"
                  disabled={run.isPending}
                  onChange={(channelId) =>
                    act({ do: "move", channelId }, `${who.name} is being moved.`)
                  }
                  options={others.map((c) => ({ value: c.id, label: c.name }))}
                />
              </Field>
            )}
            {limit?.until ? (
              <Field label="Timed out" block>
                <p className="person-note">
                  Until {untilText(limit.until)}. {limit.reason}
                </p>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={run.isPending}
                  onClick={() =>
                    act({ do: "timeout", minutes: 0, reason: "" }, "The timeout is over.")
                  }
                >
                  End the timeout
                </button>
              </Field>
            ) : (
              <form
                className="person-timeout"
                onSubmit={(e) => {
                  e.preventDefault();
                  act(
                    { do: "timeout", minutes: Number(minutes), reason: reason.trim() },
                    `${who.name} is timed out.`,
                  );
                }}
              >
                <Field label="Time out" hint="They can't write in channels or join voice." block>
                  <Select
                    label="How long"
                    value={minutes}
                    searchable={false}
                    onChange={setMinutes}
                    options={LENGTHS}
                  />
                </Field>
                <Field label="Why? They'll see this.">
                  <input
                    value={reason}
                    maxLength={300}
                    placeholder="Spamming in #general"
                    onChange={(e) => setReason(e.target.value)}
                  />
                </Field>
                <div className="form-actions">
                  <button className="btn btn-light" disabled={!reason.trim() || run.isPending}>
                    Time out
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

/** For hosts: who is limited right now, and what hosts did. */
export function ModerationModal({
  onClose,
  onPerson,
}: {
  onClose: () => void;
  onPerson: (who: Who) => void;
}) {
  const { workspaceId, overview: o } = useChat();
  const load = useServerFn(channelLog);
  const log = useQuery({
    queryKey: ["channel-log", workspaceId],
    queryFn: () => load({ data: { id: workspaceId } }),
  });
  const limits = o?.limits ?? [];
  return (
    <Modal
      open
      onClose={onClose}
      title="Moderation"
      description="Press someone in voice, or the shield on a message, to act on them."
    >
      <div className="mod-lists">
        <h3>Limited right now</h3>
        {!limits.length && <p className="person-note">Nobody.</p>}
        {limits.map((l) => (
          <div key={l.userId} className="mod-line">
            <Avatar name={l.name} size={30} />
            <span>
              <strong>{l.name}</strong>
              <small>
                {[
                  l.until && `Timed out until ${untilText(l.until)}`,
                  l.voiceMuted && "Muted in voice",
                  l.voiceDeafened && "Deafened in voice",
                ]
                  .filter(Boolean)
                  .join(", ")}
                {l.by && `, by ${l.by}`}
              </small>
            </span>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => onPerson({ id: l.userId, name: l.name })}
            >
              Change
            </button>
          </div>
        ))}
        <h3>What hosts did</h3>
        {log.error ? (
          <ErrorNote error={log.error} />
        ) : log.isPending ? (
          <Spinner />
        ) : !log.data.length ? (
          <p className="person-note">Nothing yet.</p>
        ) : (
          log.data.map((a) => (
            <div key={a.id} className="mod-line">
              <span>
                <strong>
                  {a.name}: {a.action}
                </strong>
                {a.detail && <small className="mod-detail">{a.detail}</small>}
                <small>
                  By {a.by_name}, {timeAgo(a.created_at)}
                </small>
              </span>
            </div>
          ))
        )}
      </div>
    </Modal>
  );
}
