import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BellRing,
  CheckCheck,
  Gavel,
  ImageIcon,
  Inbox as InboxIcon,
  LifeBuoy,
  Megaphone,
  Plane,
  Trash2,
} from "lucide-react";
import { Empty, ErrorNote, Spinner, timeAgo } from "./ui";
import {
  listNotifications,
  markNotifications,
  type Notification,
} from "@/lib/mantra/platform.functions";
import { GlassButton, GlassCard } from "@/components/liquid-glass";

const ICONS: Record<string, typeof BellRing> = {
  support: LifeBuoy,
  announcement: Megaphone,
  notice: Plane,
  action: Gavel,
  picture: ImageIcon,
};

export function useInbox(enabled = true) {
  const load = useServerFn(listNotifications);
  return useQuery({
    queryKey: ["inbox"],
    queryFn: () => load(),
    enabled,
    refetchInterval: 30000,
  });
}

/** Everything that happened to you across Mantra: support replies, announcements, leave and staff actions. */
export function Inbox() {
  const q = useInbox();
  const mark = useServerFn(markNotifications);
  const client = useQueryClient();
  const run = useMutation({
    mutationFn: (args: { ids?: string[]; remove?: boolean }) => mark({ data: args }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["inbox"] }),
  });
  if (q.error) return <ErrorNote error={q.error} />;
  if (q.isPending) return <Spinner />;
  const items = q.data;
  const unread = items.filter((n) => !n.read_at).length;
  if (!items.length)
    return (
      <Empty
        icon={<InboxIcon size={22} />}
        title="Nothing here yet"
        text="Support replies, announcements, leave decisions and promotions show up here."
      />
    );
  return (
    <GlassCard className="card inbox rounded-[20px]">
      <div className="card-head">
        <div>
          <h2>Inbox</h2>
          <p>{unread ? `${unread} unread` : "All caught up"}</p>
        </div>
        <div className="page-actions">
          {unread > 0 && (
            <GlassButton material="clear" type="submit" className="btn btn-outline btn-sm" onClick={() => run.mutate({})}>
              <CheckCheck size={14} /> Mark all read
            </GlassButton>
          )}
          <GlassButton material="clear" type="submit"
            className="btn btn-ghost btn-sm"
            onClick={() =>
              run.mutate({ ids: items.filter((n) => n.read_at).map((n) => n.id), remove: true })
            }
            disabled={!items.some((n) => n.read_at)}
          >
            <Trash2 size={14} /> Clear read
          </GlassButton>
        </div>
      </div>
      <div className="inbox-list">
        {items.map((n, i) => (
          <InboxRow
            key={n.id}
            n={n}
            index={i}
            onOpen={() => !n.read_at && run.mutate({ ids: [n.id] })}
          />
        ))}
      </div>
    </GlassCard>
  );
}

export const STYLE_LABEL = {
  info: "Info",
  update: "Update",
  warning: "Heads up",
  success: "Good news",
};

function InboxRow({ n, index, onOpen }: { n: Notification; index: number; onOpen: () => void }) {
  const Icon = ICONS[n.kind] ?? BellRing;
  const broadcast = n.kind === "broadcast";
  const body = (
    <>
      {!broadcast && (
        <span className={`inbox-icon inbox-${n.kind}`}>
          <Icon size={15} />
        </span>
      )}
      <span className="list-grow">
        {broadcast && (
          <span className="broadcast-tag">
            <span className="style-dot" /> {STYLE_LABEL[n.style ?? "info"]}, {n.sender ?? "Mantra"}
          </span>
        )}
        <strong>{n.title}</strong>
        {n.body && <small>{n.body}</small>}
      </span>
      <small className="muted inbox-time">{timeAgo(n.created_at)}</small>
      {!n.read_at && <span className="inbox-dot" aria-label="Unread" />}
    </>
  );
  const cls = `inbox-row ${n.read_at ? "" : "is-unread"} ${broadcast ? `is-broadcast style-${n.style ?? "info"}` : ""}`;
  const style = { animationDelay: `${Math.min(index, 12) * 35}ms` };
  return n.link ? (
    <Link to={n.link as "/"} className={cls} style={style} onClick={onOpen}>
      {body}
    </Link>
  ) : (
    <button type="button" className={cls} style={style} onClick={onOpen}>
      {body}
    </button>
  );
}
