import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import type { LocalAudioTrack, Room } from "livekit-client";
import { joinVoice, leaveVoice, voiceBeat } from "@/lib/mantra/chat.functions";
import { playSound, type NoiseMode, type SoundSettings } from "@/lib/mantra/sounds";

export interface VoiceMember {
  id: string;
  name: string;
  muted: boolean;
  speaking: boolean;
  me: boolean;
}
export interface VoiceState {
  status: "off" | "joining" | "on" | "reconnecting";
  channelId: string | null;
  channelName: string;
  muted: boolean;
  deaf: boolean;
  /** A host switched these off; only a host can switch them back on. */
  hostMuted: boolean;
  hostDeaf: boolean;
  /** What is cleaning up the microphone right now, which can differ from what was picked. */
  noise: NoiseMode;
  people: VoiceMember[];
}
const OFF: VoiceState = {
  status: "off",
  channelId: null,
  channelName: "",
  muted: false,
  deaf: false,
  hostMuted: false,
  hostDeaf: false,
  noise: "off",
  people: [],
};
const BEAT_MS = 15_000;

/**
 * One voice connection for the whole workspace, so it keeps going while you open other pages.
 * LiveKit carries the sound; it is only loaded when someone joins a channel.
 */
export function useVoice(workspaceId: string, settings: SoundSettings, onChange: () => void) {
  const [state, setState] = useState<VoiceState>(OFF);
  const room = useRef<Room | null>(null);
  const sounds = useRef(settings);
  sounds.current = settings;
  const changed = useRef(onChange);
  changed.current = onChange;
  const now = useRef(state);
  now.current = state;
  const audio = useRef<HTMLDivElement | null>(null);
  /** Goes up on every join and leave, so an answer that comes back late is ignored. */
  const turn = useRef(0);
  /** Whether the microphone was already off before deafening, to put it back the same way. */
  const wasMuted = useRef(false);
  const passFn = useServerFn(joinVoice);
  const leaveFn = useServerFn(leaveVoice);
  const beatFn = useServerFn(voiceBeat);

  const refresh = useCallback(() => {
    const r = room.current;
    if (!r) return;
    const all = [r.localParticipant, ...r.remoteParticipants.values()];
    setState((s) => ({
      ...s,
      muted: !r.localParticipant.isMicrophoneEnabled,
      hostMuted: r.localParticipant.permissions?.canPublish === false,
      hostDeaf: r.localParticipant.permissions?.canSubscribe === false,
      people: all.map((p) => ({
        id: p.identity,
        name: p.name || "Member",
        muted: !p.isMicrophoneEnabled,
        speaking: p.isSpeaking,
        me: p === r.localParticipant,
      })),
    }));
  }, []);

  /** Puts the picked noise removal on the microphone, and reports what is really running. */
  const cleanUp = useCallback(async (r: Room, want: NoiseMode) => {
    const { Track } = await import("livekit-client");
    const track = r.localParticipant.getTrackPublication(Track.Source.Microphone)?.track as
      LocalAudioTrack | undefined;
    if (!track) return;
    let got = want;
    if (track.getProcessor()) await track.stopProcessor();
    if (want === "krisp") {
      try {
        const { KrispNoiseFilter, isKrispNoiseFilterSupported } =
          await import("@livekit/krisp-noise-filter");
        if (!isKrispNoiseFilterSupported()) throw new Error("not in this browser");
        const krisp = KrispNoiseFilter();
        await track.setProcessor(
          // Same thing at run time; the two packages only type an optional field differently.
          krisp as unknown as Parameters<LocalAudioTrack["setProcessor"]>[0],
        );
        await krisp.setEnabled(true);
        if (!krisp.isEnabled()) throw new Error("not on this voice server");
      } catch {
        if (track.getProcessor()) await track.stopProcessor().catch(() => {});
        got = "basic";
      }
    }
    if (got !== "krisp")
      await track.restartTrack({
        echoCancellation: true,
        autoGainControl: true,
        noiseSuppression: got === "basic",
        ...(sounds.current.mic ? { deviceId: sounds.current.mic } : {}),
      });
    if (room.current === r) setState((s) => ({ ...s, noise: got }));
  }, []);

  const drop = useCallback((quiet = false) => {
    turn.current += 1;
    const r = room.current;
    const was = now.current.channelId;
    room.current = null;
    if (audio.current) audio.current.replaceChildren();
    setState(OFF);
    if (r) {
      r.removeAllListeners();
      void r.disconnect();
      if (!quiet) playSound("leave", sounds.current);
    }
    return was;
  }, []);

  const leave = useCallback(
    async (quiet = false) => {
      const was = drop(quiet);
      if (!was) return;
      await leaveFn({ data: { id: workspaceId, channelId: was } }).catch(() => {});
      changed.current();
    },
    [drop, leaveFn, workspaceId],
  );

  const join = useCallback(
    async (channel: { id: string; name: string }) => {
      if (now.current.channelId === channel.id) return;
      drop(true);
      const mine = ++turn.current;
      const stale = () => turn.current !== mine;
      setState({ ...OFF, status: "joining", channelId: channel.id, channelName: channel.name });
      try {
        const [pass, lk] = await Promise.all([
          passFn({ data: { id: workspaceId, channelId: channel.id } }),
          import("livekit-client"),
        ]);
        if (stale()) return;
        const want = sounds.current.noise;
        const r = new lk.Room({
          audioCaptureDefaults: {
            echoCancellation: true,
            autoGainControl: true,
            noiseSuppression: want !== "off",
            ...(sounds.current.mic ? { deviceId: sounds.current.mic } : {}),
          },
        });
        const E = lk.RoomEvent;
        r.on(E.TrackSubscribed, (track, _publication, who) => {
          if (track.kind !== lk.Track.Kind.Audio) return;
          const el = track.attach();
          el.muted = now.current.deaf;
          audio.current?.append(el);
          who.setVolume(sounds.current.volumes[who.identity] ?? 1);
        })
          .on(E.TrackUnsubscribed, (track) => track.detach().forEach((el) => el.remove()))
          .on(E.ParticipantConnected, () => {
            playSound("join", sounds.current);
            refresh();
            changed.current();
          })
          .on(E.ParticipantDisconnected, () => {
            playSound("leave", sounds.current);
            refresh();
            changed.current();
          })
          .on(E.ActiveSpeakersChanged, refresh)
          .on(E.TrackMuted, refresh)
          .on(E.TrackUnmuted, refresh)
          .on(E.TrackPublished, refresh)
          .on(E.TrackUnpublished, refresh)
          .on(E.LocalTrackUnpublished, refresh)
          .on(E.ParticipantPermissionsChanged, (before, who) => {
            if (who !== r.localParticipant) return;
            const now = r.localParticipant.permissions;
            const talk = now?.canPublish !== false;
            const hear = now?.canSubscribe !== false;
            if (talk !== (before?.canPublish !== false)) {
              playSound(talk ? "unmute" : "mute", sounds.current);
              // Their microphone stays off until they switch it on themselves.
              if (talk) toast.success("A host unmuted you. Switch your microphone on to talk.");
              else toast.error("A host muted you.");
            }
            if (hear !== (before?.canSubscribe !== false)) {
              playSound(hear ? "undeafen" : "deafen", sounds.current);
              if (hear) toast.success("A host undeafened you.");
              else toast.error("A host deafened you.");
            }
            refresh();
            changed.current();
          })
          .on(E.Reconnecting, () => setState((s) => ({ ...s, status: "reconnecting" })))
          .on(E.Reconnected, () => setState((s) => ({ ...s, status: "on" })))
          .on(E.Disconnected, (reason) => {
            if (room.current !== r) return;
            void leave();
            toast.error(
              reason === lk.DisconnectReason.DUPLICATE_IDENTITY
                ? "You joined voice somewhere else."
                : reason === lk.DisconnectReason.PARTICIPANT_REMOVED
                  ? "A host took you out of voice."
                  : "The voice connection was lost.",
            );
          });
        await r.connect(pass.url, pass.token);
        if (stale()) {
          void r.disconnect();
          return;
        }
        room.current = r;
        setState((s) => ({ ...s, status: "on", noise: want === "off" ? "off" : "basic" }));
        refresh();
        playSound("join", sounds.current);
        changed.current();
        void r.startAudio().catch(() => {});
        try {
          if (r.localParticipant.permissions?.canPublish === false)
            toast.error("A host muted you. You can only listen.");
          else await r.localParticipant.setMicrophoneEnabled(true);
          if (want === "krisp" && !stale()) await cleanUp(r, want);
        } catch {
          toast.error(
            "Mantra can't use your microphone. Allow it in your browser. You can still listen.",
          );
        }
        if (!stale()) refresh();
      } catch (e) {
        if (stale()) return;
        drop(true);
        toast.error(e instanceof Error ? e.message : "You could not join.");
      }
    },
    [cleanUp, drop, leave, passFn, refresh, workspaceId],
  );

  const setMuted = useCallback(
    async (muted: boolean, quiet = false) => {
      const r = room.current;
      if (!r) return;
      if (!muted && r.localParticipant.permissions?.canPublish === false)
        return void toast.error("A host muted you. Only a host can undo that.");
      const first = !r.localParticipant.audioTrackPublications.size;
      try {
        await r.localParticipant.setMicrophoneEnabled(!muted);
        // After listening in without a microphone, it still needs its noise removal.
        if (!muted && first && sounds.current.noise === "krisp")
          await cleanUp(r, "krisp");
        // Unmuting also means you want to hear people again.
        if (!muted && now.current.deaf) {
          audio.current?.querySelectorAll("audio").forEach((el) => (el.muted = false));
          now.current = { ...now.current, deaf: false };
          setState((s) => ({ ...s, deaf: false }));
        }
        if (!quiet) playSound(muted ? "mute" : "unmute", sounds.current);
      } catch {
        toast.error("Mantra can't use your microphone. Allow it in your browser.");
      }
      refresh();
      const id = now.current.channelId;
      if (id)
        void beatFn({
          data: {
            id: workspaceId,
            channelId: id,
            muted: !r.localParticipant.isMicrophoneEnabled,
            deafened: now.current.deaf,
          },
        })
          .then(() => changed.current())
          .catch(() => {});
    },
    [beatFn, cleanUp, refresh, workspaceId],
  );

  /** Deafen: hear nobody, and nobody hears you. Undoing it puts your microphone back as it was. */
  const setDeaf = useCallback(
    async (deaf: boolean) => {
      const r = room.current;
      if (!r) return;
      if (deaf) wasMuted.current = !r.localParticipant.isMicrophoneEnabled;
      audio.current?.querySelectorAll("audio").forEach((el) => (el.muted = deaf));
      now.current = { ...now.current, deaf };
      setState((s) => ({ ...s, deaf }));
      playSound(deaf ? "deafen" : "undeafen", sounds.current);
      const listenOnly = r.localParticipant.permissions?.canPublish === false;
      await setMuted(deaf || wasMuted.current || listenOnly, true);
    },
    [setMuted],
  );

  const setMic = useCallback(async (deviceId: string) => {
    try {
      await room.current?.switchActiveDevice("audioinput", deviceId || "default");
    } catch {
      toast.error("That microphone could not be used.");
    }
  }, []);

  /** Only changes how loud someone is for you. */
  const setVolume = useCallback((who: string, volume: number) => {
    room.current?.remoteParticipants.get(who)?.setVolume(volume);
  }, []);

  const setNoise = useCallback(
    async (mode: NoiseMode) => {
      if (room.current) await cleanUp(room.current, mode).catch(() => {});
    },
    [cleanUp],
  );

  // Tell the workspace we're still here. Two refusals in a row mean we lost access.
  const live = state.status === "on" ? state.channelId : null;
  useEffect(() => {
    if (!live) return;
    let missed = 0;
    const t = window.setInterval(() => {
      const muted = !room.current?.localParticipant.isMicrophoneEnabled;
      beatFn({
        data: { id: workspaceId, channelId: live, muted, deafened: now.current.deaf },
      }).then(
        () => (missed = 0),
        () => ++missed >= 2 && void leave(),
      );
    }, BEAT_MS);
    return () => window.clearInterval(t);
  }, [live, beatFn, leave, workspaceId]);

  // Sound elements live outside React, and everything stops when the workspace closes.
  useEffect(() => {
    const box = document.createElement("div");
    box.hidden = true;
    document.body.append(box);
    audio.current = box;
    return () => {
      void leave(true);
      box.remove();
      audio.current = null;
    };
  }, [leave]);

  return { state, join, leave, setMuted, setDeaf, setNoise, setMic, setVolume };
}
export type Voice = ReturnType<typeof useVoice>;
