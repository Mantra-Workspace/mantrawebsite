import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { ReactNode } from "react";
import { getSitePage, type LegalSlug } from "@/lib/mantra/platform.functions";

/**
 * Shows the version of a legal page an admin published in the portal, or the built-in one
 * when nothing has been published. The text is rendered as plain React text (never as HTML):
 * "# " starts a heading, "## " a subheading, "- " a list item, blank lines split paragraphs.
 */
export function EditableLegal({ slug, fallback }: { slug: LegalSlug; fallback: ReactNode }) {
  const load = useServerFn(getSitePage);
  const q = useQuery({
    queryKey: ["site-page", slug],
    queryFn: () => load({ data: { slug } }),
    staleTime: 300000,
  });
  const page = q.data;
  if (!page || !page.body.trim()) return <>{fallback}</>;
  return (
    <article className="prose">
      <span className="eyebrow">
        Last updated{" "}
        {new Date(page.updated_at ?? Date.now()).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "long",
          year: "numeric",
        })}
      </span>
      <h1>{page.title}</h1>
      {renderBlocks(page.body)}
    </article>
  );
}

function renderBlocks(text: string) {
  const out: ReactNode[] = [];
  let list: string[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push(<p key={out.length}>{para.join(" ")}</p>);
    if (list.length)
      out.push(
        <ul key={out.length}>
          {list.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>,
      );
    para = [];
    list = [];
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      flush();
    } else if (line.startsWith("## ")) {
      flush();
      out.push(<h3 key={out.length}>{line.slice(3)}</h3>);
    } else if (line.startsWith("# ")) {
      flush();
      out.push(<h2 key={out.length}>{line.slice(2)}</h2>);
    } else if (line.startsWith("- ")) {
      if (para.length) {
        out.push(<p key={out.length}>{para.join(" ")}</p>);
        para = [];
      }
      list.push(line.slice(2));
    } else {
      if (list.length) flush();
      para.push(line);
    }
  }
  flush();
  return out;
}
