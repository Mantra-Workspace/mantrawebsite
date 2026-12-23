import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import { toast } from "sonner";
import { useChat } from "./chat-context";
import { Select } from "./controls";
import { Field, Modal, Toggle } from "./ui";
import {
  MAX_OWN_BYTES,
  playSound,
  SOUND_EVENTS,
  TONES,
  type NoiseMode,
  type SoundChoice,
  type SoundEvent,
} from "@/lib/mantra/sounds";

const EVENTS = Object.keys(SOUND_EVENTS) as SoundEvent[];

function MicPicker() {
  const { settings: s, setSettings, voice } = useChat();
  const [mics, setMics] = useState<{ value: string; label: string }[]>([]);
  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media) return;
    let on = true;
    // Browsers only give the names once the microphone has been allowed.
    const read = () =>
      void media.enumerateDevices().then(
        (all) =>
          on &&
          setMics(
            all
              .filter((d) => d.kind === "audioinput" && d.deviceId && d.label)
              .filter((d) => d.deviceId !== "default" && d.deviceId !== "communications")
              .map((d) => ({ value: d.deviceId, label: d.label })),
          ),
        () => {},
      );
    read();
    media.addEventListener("devicechange", read);
    return () => {
      on = false;
      media.removeEventListener("devicechange", read);
    };
  }, []);
  return (
    <Field
      label="Microphone"
      {...(mics.length ? {} : { hint: "Join a voice channel once to see your microphones here." })}
      block
    >
      <Select
        label="Microphone"
        value={mics.some((m) => m.value === s.mic) ? s.mic : ""}
        searchable={false}
        onChange={(mic) => {
          setSettings({ ...s, mic });
          void voice.setMic(mic);
        }}
        options={[{ value: "", label: "Your computer's choice" }, ...mics]}
      />
    </Field>
  );
}

/** Everyone's own sounds and notifications. Saved on this device. */
export function SoundSettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings: s, setSettings, voice } = useChat();
  const picker = useRef<HTMLInputElement>(null);
  const forEvent = useRef<SoundEvent>("message");

  const addOwn = async (file: File | undefined) => {
    const event = forEvent.current;
    if (!file) return;
    if (!file.type.startsWith("audio/")) return void toast.error("Pick a sound file, like an MP3.");
    if (file.size > MAX_OWN_BYTES)
      return void toast.error("Pick a sound under 300 KB. A few seconds is enough.");
    const url = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error("That file could not be read."));
      r.readAsDataURL(file);
    }).catch(() => "");
    if (!url.startsWith("data:audio/")) return void toast.error("That file could not be read.");
    const next = {
      ...s,
      sounds: { ...s.sounds, [event]: "own" as const },
      own: { ...s.own, [event]: { name: file.name.slice(0, 60), url } },
    };
    if (setSettings(next)) playSound(event, next);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Voice and sounds"
      description="Only for you, on this device."
    >
      <div className="form sound-form">
        <input
          ref={picker}
          type="file"
          accept="audio/*"
          hidden
          onChange={(e) => {
            void addOwn(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <MicPicker />
        <Field
          label="Noise removal in voice"
          hint="Krisp takes out keyboards, fans and people in the background. Where it can't run, like in Safari, the browser's own is used."
          block
        >
          <Select
            label="Noise removal in voice"
            value={s.noise}
            searchable={false}
            onChange={(v) => {
              setSettings({ ...s, noise: v as NoiseMode });
              void voice.setNoise(v as NoiseMode);
            }}
            options={[
              { value: "krisp", label: "Krisp", hint: "Best" },
              { value: "basic", label: "Browser's own", hint: "Lighter on your computer" },
              { value: "off", label: "Off", hint: "For music or a good microphone" },
            ]}
          />
        </Field>
        <Field label="Sounds" block>
          <div className="sound-list">
            {EVENTS.map((event) => (
              <div key={event} className="sound-row">
                <span>{SOUND_EVENTS[event].label}</span>
                <Select
                  size="sm"
                  label={SOUND_EVENTS[event].label}
                  value={s.sounds[event]}
                  searchable={false}
                  onChange={(v: SoundChoice | "add") => {
                    if (v === "add") {
                      forEvent.current = event;
                      picker.current?.click();
                      return;
                    }
                    const next = { ...s, sounds: { ...s.sounds, [event]: v } };
                    if (setSettings(next)) playSound(event, next);
                  }}
                  options={[
                    ...Object.entries(TONES).map(([value, t]) => ({
                      value: value as SoundChoice,
                      label: t.label,
                    })),
                    ...(s.own[event] ? [{ value: "own" as const, label: s.own[event]!.name }] : []),
                    { value: "none" as const, label: "No sound" },
                    { value: "add" as const, label: "Add your own…" },
                  ]}
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Play: ${SOUND_EVENTS[event].label}`}
                  title="Play"
                  onClick={() => playSound(event, s)}
                >
                  <Play size={15} />
                </button>
              </div>
            ))}
          </div>
        </Field>
        <Field label="Volume of these sounds">
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(s.volume * 100)}
            onChange={(e) => setSettings({ ...s, volume: Number(e.target.value) / 100 })}
            onPointerUp={() => playSound("message", s)}
          />
        </Field>
        <div className="switch-line">
          <span>
            <strong>Pop-ups</strong>
            <small>New messages slide in while you're on another page.</small>
          </span>
          <Toggle
            label="Pop-ups"
            checked={s.popups}
            onChange={(popups) => setSettings({ ...s, popups })}
          />
        </div>
        <div className="switch-line">
          <span>
            <strong>Desktop notifications</strong>
            <small>When Mantra is open in another tab or behind another window.</small>
          </span>
          <Toggle
            label="Desktop notifications"
            checked={s.desktop}
            onChange={(on) => {
              if (!on) return void setSettings({ ...s, desktop: false });
              if (!("Notification" in window))
                return void toast.error("This browser doesn't have desktop notifications.");
              void Notification.requestPermission().then((p) => {
                if (p === "granted") setSettings({ ...s, desktop: true });
                else toast.error("Your browser blocked it. Allow notifications for Mantra first.");
              });
            }}
          />
        </div>
      </div>
    </Modal>
  );
}
