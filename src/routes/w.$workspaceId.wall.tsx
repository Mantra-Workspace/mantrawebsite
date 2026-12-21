import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { MessagesSquare, Pin, Send, Trash2 } from "lucide-react";
import { Avatar, Empty, ErrorNote, PageHeader, Spinner, timeAgo } from "@/components/mantra/ui";
import { useDisplayName } from "@/components/mantra/user-menu";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { can, useDeleteRecord, useRecords, useSaveRecord, useWorkspace } from "@/lib/mantra/hooks";
import type { WallPost } from "@/lib/mantra/types";
import { confirmed } from "@/components/mantra/blocks";
import { GlassButton, GlassCard } from "@/components/liquid-glass";

export const Route = createFileRoute("/w/$workspaceId/wall")({
  head: () => ({ meta: [{ title: "Mantra Wall" }, { name: "robots", content: "noindex" }] }),
  component: WallPage,
});

function WallPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const { user } = useMantraAuth();
  const posts = useRecords<WallPost>("wall_posts", workspaceId, { refetchInterval: 30000 });
  const save = useSaveRecord("wall_posts", workspaceId);
  const remove = useDeleteRecord("wall_posts", workspaceId);
  const { name, avatar } = useDisplayName();
  const [text, setText] = useState("");
  const manager = !!ws?.my_perms.announce;
  const sorted = [...(posts.data ?? [])].sort((a, b) => Number(b.pinned) - Number(a.pinned));

  return (
    <div className="page page-narrow">
      <PageHeader
        eyebrow="Wall"
        title="Team wall"
        text="A relaxed space for your staff to post updates, wins and questions. For official news, use Announcements."
      />
      <form
        className="card composer"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          save.mutate(
            { values: { author_name: name, content: text, pinned: false } },
            { onSuccess: () => setText("") },
          );
        }}
      >
        <Avatar name={name} src={avatar} size={36} />
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Share something with your team…"
          rows={2}
          maxLength={2000}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey))
              e.currentTarget.form?.requestSubmit();
          }}
        />
        <GlassButton material="tinted" type="submit" className="btn btn-light btn-sm" disabled={!text.trim() || save.isPending}>
          <Send size={14} /> Post
        </GlassButton>
      </form>

      {posts.error ? (
        <ErrorNote error={posts.error} />
      ) : posts.isPending ? (
        <Spinner />
      ) : !sorted.length ? (
        <Empty
          icon={<MessagesSquare size={22} />}
          title="Quiet in here"
          text="Be the first to post on the wall."
        />
      ) : (
        <div className="feed">
          {sorted.map((p) => (
            <GlassCard key={p.id} className={`card post ${p.pinned ? "is-pinned" : ""} rounded-[20px]`}>
              <div className="post-head">
                <Avatar name={p.author_name} size={32} />
                <strong>{p.author_name}</strong>
                <small className="muted">{timeAgo(p.created_at)}</small>
                {p.pinned && (
                  <span className="chip">
                    <Pin size={11} /> Pinned
                  </span>
                )}
                <span className="grow" />
                <span className="post-actions">
                  {manager && (
                    <button
                      className="icon-btn"
                      aria-label={p.pinned ? "Unpin" : "Pin"}
                      onClick={() => save.mutate({ recordId: p.id, values: { pinned: !p.pinned } })}
                    >
                      <Pin size={14} />
                    </button>
                  )}
                  {(manager || p.author_id === user?.id) && (
                    <button
                      className="icon-btn"
                      aria-label="Delete post"
                      onClick={() =>
                        void confirmed("Delete this post?", {
                          confirmLabel: "Delete",
                          danger: true,
                        }).then((ok) => ok && remove.mutate(p.id))
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </span>
              </div>
              <p className="post-body">{p.content}</p>
            </GlassCard>
          ))}
        </div>
      )}
    </div>
  );
}
