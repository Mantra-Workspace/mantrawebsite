import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { songArtwork } from "@/lib/mantra/music.functions";
import { ArrowDown, ArrowUp, ExternalLink, Music, Plus, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Field, Toggle } from "./ui";
import { SaveBar } from "./blocks";
import { useUpdateWorkspace } from "@/lib/mantra/hooks";
import type { MusicTrack, WorkspaceSummary } from "@/lib/mantra/types";
import { GlassButton, GlassCard } from "@/components/liquid-glass";

/** The song for today: everyone sees the same one, and it changes at midnight. */
function todays(tracks: MusicTrack[]) {
  if (!tracks.length) return null;
  const day = Math.floor(Date.now() / 86400000);
  return tracks[day % tracks.length] ?? null;
}

function linkFor(t: MusicTrack) {
  return t.url || `https://open.spotify.com/search/${encodeURIComponent(`${t.title} ${t.artist}`)}`;
}

/** Used until a workspace adds its own songs: well-known, feel-good picks. */
export const STARTER_SONGS: MusicTrack[] = [
  ["Lush Life", "Zara Larsson"],
  ["Blinding Lights", "The Weeknd"],
  ["Levitating", "Dua Lipa"],
  ["Good as Hell", "Lizzo"],
  ["Uptown Funk", "Mark Ronson"],
  ["Happy", "Pharrell Williams"],
  ["Can't Stop the Feeling!", "Justin Timberlake"],
  ["Shut Up and Dance", "WALK THE MOON"],
  ["Mr. Brightside", "The Killers"],
  ["Don't Stop Me Now", "Queen"],
  ["Walking on Sunshine", "Katrina and the Waves"],
  ["September", "Earth, Wind & Fire"],
  ["Shake It Off", "Taylor Swift"],
  ["As It Was", "Harry Styles"],
  ["Sunflower", "Post Malone"],
  ["Cheap Thrills", "Sia"],
  ["Counting Stars", "OneRepublic"],
  ["On Top of the World", "Imagine Dragons"],
  ["Classic", "MKTO"],
  ["Riptide", "Vance Joy"],
  ["Electric Feel", "MGMT"],
  ["Dancing Queen", "ABBA"],
  ["Shining Star", "Earth, Wind & Fire"],
  ["Feel It Still", "Portugal. The Man"],
  ["Pompeii", "Bastille"],
  ["Stereo Hearts", "Gym Class Heroes"],
  ["Dynamite", "BTS"],
  ["Firework", "Katy Perry"],
  ["Good Life", "OneRepublic"],
  ["Viva La Vida", "Coldplay"],
].map(([title, artist]) => ({
  title: title!,
  artist: artist!,
  url: null,
  line: null,
  cover: null,
}));

/** Home page card: today's song, with a line from it and a link to play it. */
export function MusicCornerCard({ ws }: { ws: WorkspaceSummary }) {
  const own = ws.music_tracks.length > 0;
  const t = todays(own ? ws.music_tracks : STARTER_SONGS);
  const art = useServerFn(songArtwork);
  const cover = useQuery({
    queryKey: ["song-art", t?.title, t?.artist],
    queryFn: () => art({ data: { title: t!.title, artist: t!.artist } }),
    enabled: !!t && !t.cover && ws.music_enabled,
    staleTime: Infinity,
  });
  if (!ws.music_enabled || !t) return null;
  const url = linkFor(t);
  const spotify = url.includes("spotify");
  const pic = t.cover ?? cover.data?.cover ?? null;
  return (
    <GlassCard className="card music-card rounded-[20px]">
      <span className="eyebrow">
        <Music size={13} /> Music Corner, today's song
      </span>
      {t.line && <blockquote className="music-line">{t.line}</blockquote>}
      <div className="music-row">
        {pic ? (
          <img className="music-art" src={pic} alt="" />
        ) : (
          <span className="music-art">
            <Music size={22} />
          </span>
        )}
        <div className="list-grow">
          <strong>{t.title}</strong>
          <small>{t.artist}</small>
        </div>
        <GlassButton asChild material="tinted" className="btn btn-light btn-sm"><a className="btn btn-light btn-sm" href={url} target="_blank" rel="noreferrer">
          {spotify ? "Play on Spotify" : "Listen"} <ExternalLink size={13} />
        </a></GlassButton>
      </div>
      {!own && ws.my_perms.admin && (
        <small className="muted">
          This is Mantra's starter playlist.{" "}
          <Link to="/w/$workspaceId/settings" params={{ workspaceId: ws.id }} className="link">
            Pick your own songs
          </Link>
          .
        </small>
      )}
    </GlassCard>
  );
}

const blank: MusicTrack = { title: "", artist: "", url: null, line: null, cover: null };

/** Settings: switch the Music Corner on or off and pick its songs. */
export function MusicCornerSettings({ ws }: { ws: WorkspaceSummary }) {
  const update = useUpdateWorkspace(ws.id);
  const [on, setOn] = useState(ws.music_enabled);
  const [tracks, setTracks] = useState<MusicTrack[]>(ws.music_tracks);
  useEffect(() => {
    setOn(ws.music_enabled);
    setTracks(ws.music_tracks);
  }, [ws.music_enabled, ws.music_tracks]);
  const dirty =
    on !== ws.music_enabled || JSON.stringify(tracks) !== JSON.stringify(ws.music_tracks);
  const patch = (i: number, p: Partial<MusicTrack>) =>
    setTracks((t) => t.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const move = (i: number, by: number) =>
    setTracks((t) => {
      const next = [...t];
      const [item] = next.splice(i, 1);
      if (item) next.splice(Math.max(0, Math.min(next.length, i + by)), 0, item);
      return next;
    });
  const clean = (v: string) => v.trim() || null;
  const isUrl = (v: string | null) => !v || /^https?:\/\/\S+$/.test(v);

  function save() {
    const list = tracks
      .map((t) => ({
        title: t.title.trim(),
        artist: t.artist.trim(),
        url: clean(t.url ?? ""),
        line: clean(t.line ?? ""),
        cover: clean(t.cover ?? ""),
      }))
      .filter((t) => t.title || t.artist);
    const bad = list.find((t) => !t.title || !t.artist);
    if (bad) {
      toast.error("Every song needs a title and an artist.");
      return;
    }
    if (list.some((t) => !isUrl(t.url) || !isUrl(t.cover))) {
      toast.error("Links have to start with https://");
      return;
    }
    update.mutate({ music_enabled: on, music_tracks: list } as never);
  }

  return (
    <GlassCard className="card section-card rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>
            <Music size={18} /> Music Corner
          </h2>
          <p>
            One song a day on everyone's home page. Until you add your own, it picks from Mantra's
            starter playlist of feel-good songs.
          </p>
        </div>
        <Toggle label="Music Corner" checked={on} onChange={setOn} />
      </div>
      <div className={`music-list ${on ? "" : "is-dim"}`}>
        {tracks.map((t, i) => (
          <div key={i} className="music-edit">
            <div className="form-row">
              <Field label="Song">
                <input
                  value={t.title}
                  maxLength={100}
                  placeholder="Song title"
                  onChange={(e) => patch(i, { title: e.target.value })}
                />
              </Field>
              <Field label="Artist">
                <input
                  value={t.artist}
                  maxLength={100}
                  placeholder="Artist"
                  onChange={(e) => patch(i, { artist: e.target.value })}
                />
              </Field>
            </div>
            <Field label="A line from it (optional)" hint="Shown big on the home page.">
              <input
                value={t.line ?? ""}
                maxLength={200}
                onChange={(e) => patch(i, { line: e.target.value })}
              />
            </Field>
            <div className="form-row">
              <Field label="Link (optional)" hint="Spotify, YouTube… Empty searches Spotify.">
                <input
                  value={t.url ?? ""}
                  maxLength={500}
                  placeholder="https://open.spotify.com/track/…"
                  onChange={(e) => patch(i, { url: e.target.value })}
                />
              </Field>
              <Field label="Cover image link (optional)">
                <input
                  value={t.cover ?? ""}
                  maxLength={500}
                  placeholder="https://…"
                  onChange={(e) => patch(i, { cover: e.target.value })}
                />
              </Field>
            </div>
            <div className="row-actions">
              <button
                type="button"
                className="icon-btn"
                aria-label="Move up"
                disabled={i === 0}
                onClick={() => move(i, -1)}
              >
                <ArrowUp size={14} />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label="Move down"
                disabled={i === tracks.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown size={14} />
              </button>
              <button
                type="button"
                className="icon-btn bad"
                aria-label="Remove song"
                onClick={() => setTracks((x) => x.filter((_, j) => j !== i))}
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        ))}
        {!tracks.length && <p className="muted">No songs yet.</p>}
        <GlassButton material="clear"
          type="button"
          className="btn btn-outline btn-sm"
          disabled={tracks.length >= 60}
          onClick={() => setTracks((t) => [...t, { ...blank }])}
        >
          <Plus size={14} /> Add a song
        </GlassButton>
      </div>
      <SaveBar
        dirty={dirty}
        saving={update.isPending}
        label="Music Corner changed"
        onSave={save}
        onDiscard={() => {
          setOn(ws.music_enabled);
          setTracks(ws.music_tracks);
        }}
      />
    </GlassCard>
  );
}
