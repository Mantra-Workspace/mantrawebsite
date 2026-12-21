import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, Crown, Search, UsersRound } from "lucide-react";
import { toast } from "@/lib/toast";
import {
  createWorkspace,
  joinWorkspace,
  lookupRobloxGroup,
  myRobloxGroups,
} from "@/lib/mantra/api.functions";
import { ErrorNote, Field, Modal, Spinner } from "./ui";
import { DiscordIcon, RobloxIcon } from "./brand";
import { GlassButton } from "@/components/liquid-glass";

type Picked = { id: number; name: string; iconUrl: string | null; memberCount: number };

/**
 * Create a workspace in two steps: pick a Roblox group (found automatically from the
 * user's Roblox account, or by ID), then name it. The Discord server is linked later
 * by running /setup with the bot, so there's no ID to copy here.
 */
type Kind = "roblox" | "discord" | "both";
const KINDS: { value: Kind; title: string; text: string; tag?: string }[] = [
  {
    value: "both",
    title: "Roblox group and Discord server",
    text: "Ranks become Discord roles, staff verify once, and everything is in one place.",
    tag: "Recommended",
  },
  {
    value: "roblox",
    title: "Just a Roblox group",
    text: "Staff, ranks, sessions and in-game activity. Add Discord any time.",
  },
  {
    value: "discord",
    title: "Just a Discord server",
    text: "Staff come from your Discord roles. Verification, moderation and sessions.",
  },
];

/** What a new workspace comes with, shown before it's created. */
const INCLUDED = [
  ["Staff portal", "Sessions with co-host and helper slots, activity, leave and the wall"],
  ["Moderation portal", "Evidence, reviews, appeals and in-game command logs"],
  ["Management portal", "Promotions, warnings, leave approvals and an audit log"],
  ["Admin portal", "Roles by rank, invites, the Discord bot and your plan"],
] as const;

function Steps({ at, kind }: { at: number; kind: Kind | null }) {
  const steps = kind === "discord" ? ["Type", "Name"] : ["Type", "Group", "Name"];
  const index = kind === "discord" && at === 2 ? 1 : at;
  return (
    <ol className="create-steps" aria-label="Steps">
      {steps.map((s, i) => (
        <li key={s} className={i < index ? "is-done" : i === index ? "is-current" : ""}>
          <span>{i < index ? <Check size={12} strokeWidth={3} /> : i + 1}</span>
          {s}
        </li>
      ))}
    </ol>
  );
}

export function CreateWorkspaceModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [manual, setManual] = useState(false);
  const [groupId, setGroupId] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const loadGroups = useServerFn(myRobloxGroups);
  const lookup = useServerFn(lookupRobloxGroup);
  const create = useServerFn(createWorkspace);
  const navigate = useNavigate();
  const client = useQueryClient();

  const groups = useQuery({
    queryKey: ["my-roblox-groups"],
    queryFn: () => loadGroups(),
    enabled: open && !!kind && kind !== "discord",
    staleTime: 300000,
  });
  const find = useMutation({
    mutationFn: () => lookup({ data: { groupId: groupId.trim() } }),
    onSuccess: (g) =>
      choose({ id: g.id, name: g.name, iconUrl: g.iconUrl, memberCount: g.memberCount }),
  });
  const save = useMutation({
    mutationFn: () =>
      create({
        data: {
          name,
          kind: kind ?? "both",
          ...(picked ? { roblox_group_id: String(picked.id) } : {}),
          ...(description ? { description } : {}),
        },
      }),
    onSuccess: (ws) => {
      client.invalidateQueries({ queryKey: ["workspaces"] });
      toast.success(`${ws.name} is ready.`);
      close();
      navigate({ to: "/w/$workspaceId", params: { workspaceId: ws.id } });
    },
  });

  function choose(g: Picked) {
    setPicked(g);
    setName(g.name);
  }
  function close() {
    setKind(null);
    setPicked(null);
    setManual(false);
    setGroupId("");
    setName("");
    setDescription("");
    find.reset();
    save.reset();
    onClose();
  }

  const needsGroup = !!kind && kind !== "discord" && !picked;
  const list = groups.data?.groups ?? [];
  const showList = !manual && groups.data?.linked && list.length > 0;

  return (
    <Modal
      open={open}
      onClose={close}
      title={!kind ? "New workspace" : needsGroup ? "Pick your group" : "Name your workspace"}
      description={
        !kind
          ? "A workspace is your group's home on Mantra. What should it be for? You can add the other one later."
          : needsGroup
            ? "Pick the Roblox group this workspace is for. A workspace has one group."
            : "Almost done. You can change all of this later in Settings."
      }
    >
      <Steps at={!kind ? 0 : needsGroup ? 1 : 2} kind={kind} />
      {!kind ? (
        <div className="kind-list">
          {KINDS.map((k, i) => (
            <button
              key={k.value}
              type="button"
              className="kind-option"
              style={{ animationDelay: `${i * 60}ms` }}
              onClick={() => setKind(k.value)}
            >
              <span className="kind-icons">
                {k.value !== "discord" && <RobloxIcon size={18} />}
                {k.value !== "roblox" && <DiscordIcon size={18} />}
              </span>
              <span className="kind-text">
                <strong>
                  {k.title}
                  {k.tag && <span className="chip chip-active">{k.tag}</span>}
                </strong>
                <small>{k.text}</small>
              </span>
              <ArrowRight size={16} />
            </button>
          ))}
        </div>
      ) : needsGroup ? (
        <div className="form">
          {groups.isPending ? (
            <Spinner label="Finding your groups" />
          ) : showList ? (
            <>
              <div className="group-list" role="listbox" aria-label="Your Roblox groups">
                {list.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className="group-option"
                    onClick={() => choose(g)}
                  >
                    {g.iconUrl ? (
                      <img src={g.iconUrl} alt="" />
                    ) : (
                      <span className="group-fallback">
                        <RobloxIcon size={18} />
                      </span>
                    )}
                    <span className="group-option-text">
                      <strong>{g.name}</strong>
                      <small>
                        <UsersRound size={11} /> {g.memberCount.toLocaleString()},{" "}
                        {g.rank === 255 ? "Owner" : g.roleName}
                      </small>
                    </span>
                    {g.rank === 255 ? <Crown size={15} /> : <ArrowRight size={15} />}
                  </button>
                ))}
              </div>
              <button type="button" className="text-link" onClick={() => setManual(true)}>
                My group isn't listed
              </button>
            </>
          ) : (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                find.mutate();
              }}
            >
              {!groups.data?.linked && (
                <p className="field-hint">
                  Log in with Roblox and we'll find your groups for you. Or enter the ID below.
                </p>
              )}
              <Field
                label="Roblox group ID"
                hint="The number in your group's link: roblox.com/communities/12345678/…"
              >
                <div className="input-with-btn">
                  <input
                    value={groupId}
                    onChange={(e) => {
                      setGroupId(e.target.value.replace(/\D/g, ""));
                      find.reset();
                    }}
                    inputMode="numeric"
                    placeholder="12345678"
                    autoFocus
                    required
                    aria-invalid={!!find.error}
                    aria-describedby={find.error ? "group-id-error" : undefined}
                  />
                  <GlassButton material="tinted" type="submit" className="btn btn-light btn-sm" disabled={!groupId || find.isPending}>
                    <Search size={14} /> {find.isPending ? "Looking…" : "Find"}
                  </GlassButton>
                </div>
                {find.error && (
                  <p id="group-id-error" className="auth__field-error" role="alert">
                    {find.error.message}
                  </p>
                )}
              </Field>
              {showList === false && manual && (
                <button type="button" className="text-link" onClick={() => setManual(false)}>
                  Back to my groups
                </button>
              )}
            </form>
          )}
          {groups.error && <ErrorNote error={groups.error} />}
          <button type="button" className="text-link" onClick={() => setKind(null)}>
            <ArrowLeft size={13} /> Change type
          </button>
        </div>
      ) : (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          {picked && (
            <div className="group-preview">
              {picked.iconUrl ? (
                <img src={picked.iconUrl} alt="" />
              ) : (
                <span className="group-fallback">
                  <RobloxIcon />
                </span>
              )}
              <div>
                <strong>{picked.name}</strong>
                <span>
                  <UsersRound size={12} /> {picked.memberCount.toLocaleString()} members
                </span>
              </div>
              <Check size={18} className="ok" />
            </div>
          )}
          <Field label="Workspace name">
            <input
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                save.reset();
              }}
              minLength={2}
              maxLength={60}
              required
              autoFocus
              aria-invalid={!!save.error}
              aria-describedby={save.error ? "workspace-name-error" : undefined}
            />
            {save.error && (
              <p id="workspace-name-error" className="auth__field-error" role="alert">
                {save.error.message}
              </p>
            )}
          </Field>
          <Field label="Description" hint="Optional. Your team sees this.">
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={200}
            />
          </Field>
          <div className="create-included">
            <span className="side-label">What you get</span>
            {INCLUDED.map(([title, text]) => (
              <div key={title} className="create-included-item">
                <Check size={14} />
                <span>
                  <strong>{title}</strong>
                  <small>{text}</small>
                </span>
              </div>
            ))}
          </div>
          <p className="field-hint">
            {kind === "roblox"
              ? "Next: the overview shows a short checklist. You can add a Discord server any time."
              : "Next: invite the bot to your server and run /setup. The overview walks you through it."}
          </p>
          <div className="form-actions">
            <GlassButton material="clear"
              type="button"
              className="btn btn-ghost"
              onClick={() => (picked ? setPicked(null) : setKind(null))}
            >
              <ArrowLeft size={15} /> Back
            </GlassButton>
            <GlassButton material="tinted" type="submit" className="btn btn-light" disabled={save.isPending}>
              {save.isPending ? "Creating…" : "Create workspace"} <ArrowRight size={15} />
            </GlassButton>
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
      description="Paste the invite link or type the code a workspace admin sent you. We check your Roblox rank to see if you can join."
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          run.mutate();
        }}
      >
        <Field label="Invite link or code">
          <input
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              run.reset();
            }}
            placeholder="a1b2c3d4 or https://…/join/a1b2c3d4"
            required
            autoFocus
            aria-invalid={!!run.error}
            aria-describedby={run.error ? "join-code-error" : undefined}
          />
          {run.error && (
            <p id="join-code-error" className="auth__field-error" role="alert">
              {run.error.message}
            </p>
          )}
        </Field>
        <div className="form-actions">
          <GlassButton material="tinted" type="submit" className="btn btn-light" disabled={run.isPending}>
            {run.isPending ? "Joining…" : "Join workspace"}
          </GlassButton>
        </div>
      </form>
    </Modal>
  );
}
