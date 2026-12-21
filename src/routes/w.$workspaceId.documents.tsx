import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getWorkspacePlan } from "@/lib/mantra/workspace.functions";
import { useEffect, useState } from "react";
import { FileText, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Empty, ErrorNote, Field, PageHeader, Spinner, timeAgo } from "@/components/mantra/ui";
import { can, useDeleteRecord, useRecords, useSaveRecord, useWorkspace } from "@/lib/mantra/hooks";
import type { MantraDocument, Session, StaffMember } from "@/lib/mantra/types";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import { confirmed } from "@/components/mantra/blocks";

export const Route = createFileRoute("/w/$workspaceId/documents")({
  head: () => ({ meta: [{ title: "Mantra Documents" }, { name: "robots", content: "noindex" }] }),
  component: DocumentsPage,
});

function DocumentsPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const docs = useRecords<MantraDocument>("documents", workspaceId);
  // Pro: live documents fill {{placeholders}} with current workspace data when read.
  const loadPlan = useServerFn(getWorkspacePlan);
  const plan = useQuery({
    queryKey: ["workspace-plan", workspaceId],
    queryFn: () => loadPlan({ data: { id: workspaceId } }),
  });
  const live = !!plan.data?.limits?.auto_docs;
  const staff = useRecords<StaffMember>("staff_members", workspaceId);
  const sessions = useRecords<Session>("sessions", workspaceId);
  const fillLive = (text: string) => {
    const active = (staff.data ?? []).filter((m) => m.status !== "inactive");
    const ranks = [...new Map(active.map((m) => [m.rank_name, m.rank_number])).entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);
    const next = (sessions.data ?? [])
      .filter((x) => Date.parse(x.starts_at) > Date.now() && x.status !== "cancelled")
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
    const values: Record<string, string> = {
      staff_count: String(active.length),
      ranks: ranks.join(", ") || "No ranks synced yet",
      next_session: next
        ? `${next.title}, ${new Date(next.starts_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`
        : "Nothing scheduled",
      quota_hours: String(Math.round(((ws?.activity_quota_minutes ?? 0) / 60) * 10) / 10),
      group_name: ws?.roblox_group_name ?? "your group",
      workspace_name: ws?.name ?? "",
      today: new Date().toLocaleDateString([], { dateStyle: "long" }),
    };
    return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => values[k] ?? m);
  };
  const save = useSaveRecord("documents", workspaceId);
  const remove = useDeleteRecord("documents", workspaceId);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Partial<MantraDocument> | null>(null);
  const [search, setSearch] = useState("");
  const manager = !!ws?.my_perms.documents;

  useEffect(() => {
    if (!selected && docs.data?.[0]) setSelected(docs.data[0].id);
  }, [docs.data, selected]);

  const current = docs.data?.find((d) => d.id === selected);
  const needle = search.trim().toLowerCase();
  const groups = new Map<string, MantraDocument[]>();
  for (const d of docs.data ?? []) {
    if (
      needle &&
      !`${d.title} ${d.category} ${d.content}`.toLowerCase().includes(needle)
    )
      continue;
    groups.set(d.category, [...(groups.get(d.category) ?? []), d]);
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="Documents"
        title="Handbooks & guides"
        text="Your handbook, training guides and rules, in one place staff can always find."
        actions={
          manager && (
            <GlassButton material="tinted" type="submit"
              className="btn btn-light"
              onClick={() => setEditing({ title: "", category: "General", content: "" })}
            >
              <Plus size={16} /> New document
            </GlassButton>
          )
        }
      />
      {docs.error ? (
        <ErrorNote error={docs.error} />
      ) : docs.isPending ? (
        <Spinner />
      ) : editing ? (
        <form
          className="card form"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(
              {
                ...(editing.id ? { recordId: editing.id } : {}),
                values: {
                  title: editing.title,
                  category: editing.category,
                  content: editing.content ?? "",
                },
              },
              {
                onSuccess: (row) => {
                  toast.success("Document saved.");
                  setSelected(String(row["id"]));
                  setEditing(null);
                },
              },
            );
          }}
        >
          <div className="form-row">
            <Field label="Title">
              <input
                value={editing.title ?? ""}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                required
                minLength={2}
                maxLength={100}
              />
            </Field>
            <Field label="Category">
              <input
                value={editing.category ?? ""}
                onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                required
                minLength={2}
                maxLength={40}
              />
            </Field>
          </div>
          <Field
            label="Content"
            hint={
              live
                ? "Plain text. Lines starting with # are headings. Live values: {{staff_count}}, {{ranks}}, {{next_session}}, {{quota_hours}}, {{group_name}}, {{workspace_name}}, {{today}}."
                : "Plain text. Blank lines start new paragraphs; lines starting with # become headings. Pro adds live values like {{staff_count}}."
            }
          >
            <textarea
              className="doc-editor"
              value={editing.content ?? ""}
              onChange={(e) => setEditing({ ...editing, content: e.target.value })}
              rows={18}
            />
          </Field>
          <div className="form-actions">
            <GlassButton material="clear" type="button" className="btn btn-ghost" onClick={() => setEditing(null)}>
              Cancel
            </GlassButton>
            <GlassButton material="tinted" type="submit" className="btn btn-light" disabled={save.isPending}>
              Save document
            </GlassButton>
          </div>
        </form>
      ) : !docs.data.length ? (
        <Empty
          icon={<FileText size={22} />}
          title="No documents yet"
          text={
            manager
              ? "Write your first staff handbook, training guide or rules page. Staff can read it any time."
              : "When a manager writes a handbook, guide or rules page, it shows up here."
          }
          action={
            manager ? (
              <GlassButton material="tinted" type="submit"
                className="btn btn-light btn-sm"
                onClick={() => setEditing({ title: "", category: "General", content: "" })}
              >
                <Plus size={14} /> Write first document
              </GlassButton>
            ) : undefined
          }
        />
      ) : (
        <div className="docs">
          <nav className="card docs-nav">
            <label className="docs-nav-search">
              <Search size={14} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search documents…"
                aria-label="Search documents"
              />
            </label>
            {!groups.size && <p className="muted">No documents match.</p>}
            {[...groups.entries()].map(([cat, items]) => (
              <div key={cat}>
                <span className="side-label">{cat}</span>
                {items.map((d) => (
                  <button
                    key={d.id}
                    className={`side-item ${d.id === selected ? "is-active" : ""}`}
                    onClick={() => setSelected(d.id)}
                  >
                    <FileText size={14} /> <span>{d.title}</span>
                  </button>
                ))}
              </div>
            ))}
          </nav>
          {current && (
            <GlassCard className="card doc rounded-[20px]">
              <div className="doc-head">
                <div>
                  <span className="chip">{current.category}</span>
                  <h2>{current.title}</h2>
                  <small className="muted">Updated {timeAgo(current.updated_at)}</small>
                </div>
                {manager && (
                  <div className="page-actions">
                    <GlassButton material="clear" type="submit" className="btn btn-outline btn-sm" onClick={() => setEditing(current)}>
                      <Pencil size={14} /> Edit
                    </GlassButton>
                    <button
                      className="icon-btn"
                      aria-label="Delete"
                      onClick={() =>
                        void confirmed(`Delete ${current.title}?`, {
                          confirmLabel: "Delete",
                          danger: true,
                        }).then((ok) => {
                          if (!ok) return;
                          remove.mutate(current.id);
                          setSelected(null);
                        })
                      }
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                )}
              </div>
              <div className="doc-body">
                {(() => {
                  const text = live ? fillLive(current.content) : current.content;
                  const out: React.ReactNode[] = [];
                  let list: string[] = [];
                  const flush = (key: string) => {
                    if (!list.length) return;
                    out.push(
                      <ul key={key}>
                        {list.map((li, j) => (
                          <li key={j}>{li}</li>
                        ))}
                      </ul>,
                    );
                    list = [];
                  };
                  text.split(/\n/).forEach((raw, i) => {
                    const line = raw.trimEnd();
                    if (!line.trim()) {
                      flush(`ul-${i}`);
                      return;
                    }
                    if (line.startsWith("#")) {
                      flush(`ul-${i}`);
                      out.push(<h3 key={`h-${i}`}>{line.replace(/^#+\s*/, "")}</h3>);
                    } else if (/^\s*[-*]\s+/.test(line)) {
                      list.push(line.replace(/^\s*[-*]\s+/, ""));
                    } else {
                      flush(`ul-${i}`);
                      out.push(<p key={`p-${i}`}>{line}</p>);
                    }
                  });
                  flush("ul-end");
                  return out;
                })()}
              </div>
            </GlassCard>
          )}
        </div>
      )}
    </div>
  );
}
