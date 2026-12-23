import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { CalendarClock, Plus } from "lucide-react";
import { Empty, ErrorNote, PageHeader, Spinner } from "@/components/mantra/ui";
import { ComingForm, ComingList, useComing } from "@/components/mantra/coming-up";
import type { ComingItem } from "@/lib/mantra/coming.functions";

export const Route = createFileRoute("/w/$workspaceId/coming-up")({
  head: () => ({ meta: [{ title: "Mantra Coming up" }, { name: "robots", content: "noindex" }] }),
  component: ComingPage,
});

function ComingPage() {
  const { workspaceId } = Route.useParams();
  const q = useComing(workspaceId);
  const [form, setForm] = useState<{ item: ComingItem | null } | null>(null);
  const [onlyMine, setOnlyMine] = useState(false);
  const items = (q.data?.items ?? []).filter((i) => !onlyMine || i.mine);
  return (
    <div className="page page-narrow">
      <PageHeader
        title="Coming up"
        text="The next 30 days: sessions, your tasks, polls and team news."
        actions={
          q.data?.canAdd && (
            <button className="btn btn-light" onClick={() => setForm({ item: null })}>
              <Plus size={16} /> Add something
            </button>
          )
        }
      />
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : q.isPending ? (
        <Spinner />
      ) : (
        <>
          <div className="segmented" role="tablist">
            {[false, true].map((m) => (
              <button
                key={String(m)}
                role="tab"
                aria-selected={onlyMine === m}
                className={onlyMine === m ? "is-active" : ""}
                onClick={() => setOnlyMine(m)}
              >
                {m ? "Only mine" : "Everything"}
              </button>
            ))}
          </div>
          {items.length ? (
            <section className="now-card">
              <ComingList
                workspaceId={workspaceId}
                items={items}
                {...(q.data.canAdd ? { onEdit: (item: ComingItem) => setForm({ item }) } : {})}
              />
            </section>
          ) : (
            <Empty
              icon={<CalendarClock size={22} />}
              title={onlyMine ? "Nothing for you yet" : "Nothing planned yet"}
              text="Sessions, tasks and polls show up here by themselves."
            />
          )}
        </>
      )}
      {form && (
        <ComingForm workspaceId={workspaceId} item={form.item} onClose={() => setForm(null)} />
      )}
    </div>
  );
}
