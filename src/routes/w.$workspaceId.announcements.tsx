import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Check, Eye, Megaphone, Pin, PinOff, Plus, Send, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import {
  Avatar,
  Empty,
  ErrorNote,
  Field,
  Modal,
  PageHeader,
  Spinner,
  Toggle,
  timeAgo,
} from "@/components/mantra/ui";
import { can, useWorkspace } from "@/lib/mantra/hooks";
import {
  listAnnouncements,
  markAnnouncementRead,
  saveAnnouncement,
  type Announcement,
} from "@/lib/mantra/workspace.functions";
import { confirmed } from "@/components/mantra/blocks";
import { GlassButton, GlassCard } from "@/components/liquid-glass";

export const Route = createFileRoute("/w/$workspaceId/announcements")({
  head: () => ({ meta: [{ title: "Mantra Announcements" }, { name: "robots", content: "noindex" }] }),
  component: AnnouncementsPage,
});

function AnnouncementsPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const load = useServerFn(listAnnouncements);
  const save = useServerFn(saveAnnouncement);
  const read = useServerFn(markAnnouncementRead);
  const client = useQueryClient();
  const key = ["announcements", workspaceId];
  const q = useQuery({
    queryKey: key,
    queryFn: () => load({ data: { id: workspaceId } }),
    refetchInterval: 30000,
  });
  const [open, setOpen] = useState(false);
  const [requireAck, setRequireAck] = useState(false);
  const [toDiscord, setToDiscord] = useState(false);
  const manager = !!ws?.my_perms.announce;
  const refresh = () => client.invalidateQueries({ queryKey: key });

  const post = useMutation({
    mutationFn: (v: { title: string; body: string }) =>
      save({ data: { id: workspaceId, ...v, requireAck, postToDiscord: toDiscord } }),
    onSuccess: () => {
      toast.success(toDiscord ? "Posted, and sent to Discord." : "Posted.");
      setOpen(false);
      setRequireAck(false);
      setToDiscord(false);
      refresh();
    },
  });
  const update = useMutation({
    mutationFn: (v: { announcementId: string; pinned?: boolean; remove?: boolean }) =>
      save({ data: { id: workspaceId, ...v } }),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });
  const ack = useMutation({
    mutationFn: (announcementId: string) => read({ data: { announcementId } }),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });

  const list = q.data ?? [];
  const unread = list.filter((a) => !a.read_by_me).length;

  return (
    <div className="page page-narrow">
      <PageHeader
        eyebrow="Announcements"
        title="Team updates"
        text={unread ? `${unread} you haven't read yet.` : "You're all caught up."}
        actions={
          manager && (
            <GlassButton material="tinted" type="submit" className="btn btn-light" onClick={() => setOpen(true)}>
              <Plus size={16} /> New announcement
            </GlassButton>
          )
        }
      />

      {q.error ? (
        <ErrorNote error={q.error} />
      ) : q.isPending ? (
        <Spinner />
      ) : !list.length ? (
        <Empty
          icon={<Megaphone size={22} />}
          title="No announcements yet"
          text={
            manager
              ? "Post your first update for the team. You can pin it, ask staff to confirm they read it, and send it to Discord."
              : "Updates from your managers show up here."
          }
          action={
            manager ? (
              <GlassButton material="tinted" type="submit" className="btn btn-light btn-sm" onClick={() => setOpen(true)}>
                <Plus size={14} /> Post first announcement
              </GlassButton>
            ) : undefined
          }
        />
      ) : (
        <div className="feed">
          {list.map((a) => (
            <AnnouncementCard
              key={a.id}
              a={a}
              manager={manager}
              onPin={() => update.mutate({ announcementId: a.id, pinned: !a.pinned })}
              onDelete={() =>
                void confirmed("Delete this announcement?", {
                  confirmLabel: "Delete",
                  danger: true,
                }).then((ok) => ok && update.mutate({ announcementId: a.id, remove: true }))
              }
              onAck={() => ack.mutate(a.id)}
              acking={ack.isPending && ack.variables === a.id}
            />
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="New announcement">
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            post.mutate({ title: String(f.get("title")), body: String(f.get("body")) });
          }}
        >
          <Field label="Title">
            <input
              name="title"
              required
              minLength={2}
              maxLength={120}
              placeholder="New shift rules"
            />
          </Field>
          <Field label="Message">
            <textarea name="body" rows={6} required maxLength={5000} />
          </Field>
          <div className="setting">
            <div>
              <strong>Ask staff to confirm</strong>
              <p>They'll see an "I've read this" button, and you'll see who has.</p>
            </div>
            <Toggle label="Ask staff to confirm" checked={requireAck} onChange={setRequireAck} />
          </div>
          <div className="setting">
            <div>
              <strong>Post in Discord too</strong>
              <p>
                {ws?.announce_channel_id
                  ? "The bot posts it in your announcement channel."
                  : "Pick an announcement channel on the Bot page first."}
              </p>
            </div>
            <Toggle
              label="Post in Discord"
              checked={toDiscord}
              disabled={!ws?.announce_channel_id || !ws.bot_connected_at}
              onChange={setToDiscord}
            />
          </div>
          {post.error && <ErrorNote error={post.error} />}
          <div className="form-actions">
            <GlassButton material="tinted" type="submit" className="btn btn-light" disabled={post.isPending}>
              <Send size={15} /> {post.isPending ? "Posting…" : "Post"}
            </GlassButton>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function AnnouncementCard({
  a,
  manager,
  onPin,
  onDelete,
  onAck,
  acking,
}: {
  a: Announcement;
  manager: boolean;
  onPin: () => void;
  onDelete: () => void;
  onAck: () => void;
  acking: boolean;
}) {
  return (
    <GlassCard
      className={`card post announcement ${a.pinned ? "is-pinned" : ""} ${a.read_by_me ? "" : "is-unread"} rounded-[20px]`}
    >
      <div className="post-head">
        <Avatar name={a.author_name ?? "Staff"} src={a.author_avatar_url} size={34} />
        <div className="list-grow">
          <strong>{a.author_name ?? "Staff"}</strong>
          <small className="muted">{timeAgo(a.created_at)}</small>
        </div>
        {a.pinned && (
          <span className="chip">
            <Pin size={11} /> Pinned
          </span>
        )}
        {a.posted_to_discord && <span className="chip">In Discord</span>}
        {manager && (
          <span className="post-actions">
            <button className="icon-btn" aria-label={a.pinned ? "Unpin" : "Pin"} onClick={onPin}>
              {a.pinned ? <PinOff size={15} /> : <Pin size={15} />}
            </button>
            <button className="icon-btn bad" aria-label="Delete" onClick={onDelete}>
              <Trash2 size={15} />
            </button>
          </span>
        )}
      </div>
      <h3 className="announcement-title">{a.title}</h3>
      <p className="post-body">{a.body}</p>
      <div className="announcement-foot">
        {a.read_count !== null && (
          <span className="muted">
            <Eye size={14} /> Read by {a.read_count}
          </span>
        )}
        <span className="grow" />
        {a.read_by_me ? (
          <span className="chip chip-active">
            <Check size={12} /> Read
          </span>
        ) : (
          <GlassButton material="clear" type="submit"
            className={`btn ${a.require_ack ? "btn-light" : "btn-outline"} btn-sm`}
            disabled={acking}
            onClick={onAck}
          >
            <Check size={14} /> {a.require_ack ? "I've read this" : "Mark as read"}
          </GlassButton>
        )}
      </div>
    </GlassCard>
  );
}
