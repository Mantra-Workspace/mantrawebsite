import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, Search, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { createWorkspace, joinWorkspace, lookupRobloxGroup } from "@/lib/mantra/api.functions";
import type { RobloxGroupInfo } from "@/lib/mantra/types";
import { ErrorNote, Field, Modal } from "./ui";
import { RobloxIcon } from "./brand";

export function CreateWorkspaceModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [groupId, setGroupId] = useState("");
  const [group, setGroup] = useState<RobloxGroupInfo | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [discord, setDiscord] = useState("");
  const lookup = useServerFn(lookupRobloxGroup);
  const create = useServerFn(createWorkspace);
  const navigate = useNavigate();
  const client = useQueryClient();

  const find = useMutation({
    mutationFn: () => lookup({ data: { groupId: groupId.trim() } }),
    onSuccess: (g) => {
      setGroup(g);
      setName((n) => n || g.name);
    },
  });
  const save = useMutation({
    mutationFn: () =>
      create({
        data: {
          name,
          roblox_group_id: groupId.trim(),
          ...(description ? { description } : {}),
          ...(discord ? { discord_server_id: discord.trim() } : {}),
        },
      }),
    onSuccess: (ws) => {
      client.invalidateQueries({ queryKey: ["workspaces"] });
      toast.success(`${ws.name} is ready.`);
      close();
      navigate({ to: "/w/$workspaceId/bot", params: { workspaceId: ws.id } });
    },
  });

  function close() {
    setStep(0);
    setGroupId("");
    setGroup(null);
    setName("");
    setDescription("");
    setDiscord("");
    find.reset();
    save.reset();
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Create a workspace"
      description="One workspace for each Roblox group."
    >
      <div className="stepper" aria-label={`Step ${step + 1} of 3`}>
        {["Roblox group", "Details", "Discord"].map((s, i) => (
          <span key={s} className={i <= step ? "is-active" : ""}>
            <i>{i < step ? <Check size={11} /> : i + 1}</i> {s}
          </span>
        ))}
      </div>

      {step === 0 && (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            if (group && String(group.id) === groupId.trim()) setStep(1);
            else find.mutate();
          }}
        >
          <Field
            label="Roblox group ID"
            hint="The number in your group's URL: roblox.com/communities/12345678/…"
          >
            <div className="input-with-btn">
              <input
                value={groupId}
                onChange={(e) => setGroupId(e.target.value.replace(/\D/g, ""))}
                inputMode="numeric"
                placeholder="12345678"
                autoFocus
                required
              />
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={!groupId || find.isPending}
                onClick={() => find.mutate()}
              >
                <Search size={14} /> {find.isPending ? "Finding…" : "Find"}
              </button>
            </div>
          </Field>
          {find.error && <ErrorNote error={find.error} />}
          {group && (
            <div className="group-preview">
              {group.iconUrl ? (
                <img src={group.iconUrl} alt="" />
              ) : (
                <span className="group-fallback">
                  <RobloxIcon />
                </span>
              )}
              <div>
                <strong>{group.name}</strong>
                <span>
                  <UsersRound size={12} /> {group.memberCount.toLocaleString()} members ·{" "}
                  {group.roles.length} ranks
                </span>
                {group.ownerName && <small>Owned by {group.ownerName}</small>}
              </div>
              <Check size={18} className="ok" />
            </div>
          )}
          <div className="form-actions">
            <button className="btn btn-light" disabled={!group}>
              Continue <ArrowRight size={15} />
            </button>
          </div>
        </form>
      )}

      {step === 1 && (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            setStep(2);
          }}
        >
          <Field label="Workspace name">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              minLength={2}
              maxLength={60}
              required
              autoFocus
            />
          </Field>
          <Field label="Description" hint="Optional. Shown to your team.">
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={200}
              placeholder="The friendliest café on Roblox"
            />
          </Field>
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setStep(0)}>
              <ArrowLeft size={15} /> Back
            </button>
            <button className="btn btn-light">
              Continue <ArrowRight size={15} />
            </button>
          </div>
        </form>
      )}

      {step === 2 && (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field
            label="Discord server ID"
            hint="Optional. Turn on Developer Mode in Discord, right-click your server, then Copy Server ID. You'll confirm it by running /setup with the bot."
          >
            <input
              value={discord}
              onChange={(e) => setDiscord(e.target.value.replace(/\D/g, ""))}
              inputMode="numeric"
              placeholder="123456789012345678"
            />
          </Field>
          {save.error && <ErrorNote error={save.error} />}
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setStep(1)}>
              <ArrowLeft size={15} /> Back
            </button>
            <button className="btn btn-light" disabled={save.isPending}>
              {save.isPending ? "Creating…" : "Create workspace"} <ArrowRight size={15} />
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export function JoinWorkspaceModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [code, setCode] = useState("");
  const join = useServerFn(joinWorkspace);
  const navigate = useNavigate();
  const client = useQueryClient();
  const run = useMutation({
    mutationFn: () => join({ data: { code } }),
    onSuccess: ({ id }) => {
      client.invalidateQueries({ queryKey: ["workspaces"] });
      onClose();
      navigate({ to: "/w/$workspaceId", params: { workspaceId: id } });
    },
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Join a workspace"
      description="Ask a workspace admin for its invite code."
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          run.mutate();
        }}
      >
        <Field label="Invite code">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="a1b2c3d4"
            required
            autoFocus
          />
        </Field>
        {run.error && <ErrorNote error={run.error} />}
        <div className="form-actions">
          <button className="btn btn-light" disabled={run.isPending}>
            {run.isPending ? "Joining…" : "Join workspace"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
