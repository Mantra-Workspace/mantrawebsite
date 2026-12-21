import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Clock, ImagePlus, Trash2, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { confirmed } from "./blocks";
import { removeWorkspaceIcon, uploadWorkspaceIcon } from "@/lib/mantra/workspace.functions";
import type { WorkspaceSummary } from "@/lib/mantra/types";
import { GlassButton, GlassCard } from "@/components/liquid-glass";

/** Square-crop and shrink a picture in the browser so uploads stay small. */
async function toSquare(file: File, size = 512): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("That file couldn't be opened as a picture."));
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(size, side);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Your browser couldn't prepare the picture.");
    ctx.drawImage(
      img,
      (img.naturalWidth - side) / 2,
      (img.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    const webp = canvas.toDataURL("image/webp", 0.9);
    return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function WorkspacePicture({ ws }: { ws: WorkspaceSummary }) {
  const input = useRef<HTMLInputElement>(null);
  const upload = useServerFn(uploadWorkspaceIcon);
  const remove = useServerFn(removeWorkspaceIcon);
  const client = useQueryClient();
  const [preview, setPreview] = useState<string | null>(null);
  const refresh = () => {
    client.invalidateQueries({ queryKey: ["workspace", ws.id] });
    client.invalidateQueries({ queryKey: ["workspaces"] });
  };
  const send = useMutation({
    mutationFn: (dataUrl: string) => upload({ data: { id: ws.id, dataUrl } }),
    onSuccess: () => {
      toast.success("Sent for review. It shows once the Mantra team approves it.");
      refresh();
    },
    onError: (e) => {
      setPreview(null);
      toast.error(e.message);
    },
  });
  const clear = useMutation({
    mutationFn: () => remove({ data: { id: ws.id } }),
    onSuccess: () => {
      setPreview(null);
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });

  const pending = ws.icon_status === "pending";
  const current = ws.icon_url ?? ws.roblox_group_icon ?? null;
  const shown = preview ?? (pending ? ws.pending_icon_url : null) ?? current;

  return (
    <GlassCard className="card section-card ws-picture rounded-[20px]">
      <button
        type="button"
        className={`ws-picture-drop ${pending ? "is-pending" : ""}`}
        onClick={() => input.current?.click()}
        disabled={send.isPending}
        aria-label="Upload a workspace picture"
      >
        {shown ? <img src={shown} alt="" /> : <ImagePlus size={26} />}
        <span className="ws-picture-hover">
          <ImagePlus size={18} />
        </span>
      </button>
      <div className="list-grow">
        <h2>Workspace picture</h2>
        <p>
          Shows on your dashboard card and in the workspace menu. Square pictures work best, up to 1
          MB. The Mantra team checks every picture before it goes live.
        </p>
        <div className="ws-picture-status">
          {pending && (
            <span className="chip chip-pending">
              <Clock size={12} /> Under review
            </span>
          )}
          {ws.icon_status === "approved" && <span className="chip chip-active">Approved</span>}
          {ws.icon_status === "rejected" && (
            <span className="chip chip-bad">
              <X size={12} /> Not approved{ws.icon_review_note ? `: ${ws.icon_review_note}` : ""}
            </span>
          )}
        </div>
        <div className="page-actions">
          <GlassButton material="tinted"
            type="button"
            className="btn btn-light btn-sm"
            onClick={() => input.current?.click()}
            disabled={send.isPending}
          >
            <ImagePlus size={14} /> {send.isPending ? "Uploading…" : "Upload picture"}
          </GlassButton>
          {(ws.icon_url || pending) && (
            <GlassButton material="clear"
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() =>
                void confirmed("Remove the workspace picture?", {
                  body: "Your workspace goes back to the Roblox group icon.",
                  confirmLabel: "Remove",
                  danger: true,
                }).then((ok) => ok && clear.mutate())
              }
            >
              <Trash2 size={14} /> Remove
            </GlassButton>
          )}
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          if (file.size > 8 * 1024 * 1024) {
            toast.error("Pick a picture under 8 MB.");
            return;
          }
          try {
            const dataUrl = await toSquare(file);
            setPreview(dataUrl);
            send.mutate(dataUrl);
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "That picture didn't work.");
          }
        }}
      />
    </GlassCard>
  );
}
