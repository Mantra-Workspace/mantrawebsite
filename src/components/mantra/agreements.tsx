import { useRef, useState, type PointerEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Printer } from "lucide-react";
import { toast } from "sonner";
import {
  declineAgreement,
  myAgreement,
  myAgreementCard,
  signAgreement,
  type SignedAgreement,
} from "@/lib/mantra/agreements.functions";
import {
  isDrawn,
  PAD,
  signaturePath,
  TICKS,
  type AgreementDoc,
  type Signature,
} from "@/lib/mantra/agreements";
import { DocBody } from "./agree-sheet";
import { Checkbox, confirmed } from "./blocks";
import { Chips } from "./mod-kit";
import { ErrorNote, Field, Spinner } from "./ui";

/** Is there an agreement this person still has to sign? */
export function useAgreementToSign(enabled = true) {
  const load = useServerFn(myAgreementCard);
  return useQuery({
    queryKey: ["my-agreement-card"],
    queryFn: () => load(),
    staleTime: 30000,
    enabled,
  });
}

/** On the dashboard, until it's signed. */
export function AgreementCard() {
  const q = useAgreementToSign();
  if (!q.data) return null;
  return (
    <Link to="/agreement" className="card start-card review-ask">
      <span className="list-grow">
        <strong>Sign your team agreement</strong>
        <small>You need to sign it before you can start as {q.data.role}.</small>
      </span>
      <span className="btn btn-light btn-sm">Read and sign</span>
    </Link>
  );
}

/** Instead of a team portal, for someone who still has to sign. */
export function SignFirst() {
  return (
    <div className="empty">
      <h3>Sign your team agreement first</h3>
      <p>Your portal opens as soon as you've signed it.</p>
      <Link to="/agreement" className="btn btn-light btn-sm">
        Read and sign
      </Link>
    </div>
  );
}

const day = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

function Drawing({ strokes }: { strokes: number[][] }) {
  return (
    <path
      d={signaturePath(strokes)}
      fill="none"
      stroke="currentColor"
      strokeWidth={3.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

/** A signed copy: the text they agreed to, with their signature under it. */
export function SignedPaper({ a }: { a: SignedAgreement }) {
  return (
    <>
      <article className="card sign-paper">
        <h1>{a.title}</h1>
        <p className="muted">
          Version {a.version}, signed by {a.name} as {a.role}
        </p>
        <DocBody text={a.body} />
        <ul className="sign-ticks">
          {a.ticks.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <div className="sign-line">
          {a.signature.kind === "drawn" ? (
            <svg
              viewBox={`0 0 ${PAD.width} ${PAD.height}`}
              role="img"
              aria-label={`Signature of ${a.signed_name}`}
            >
              <Drawing strokes={a.signature.strokes} />
            </svg>
          ) : (
            <span className="sign-typed">{a.signed_name}</span>
          )}
          <strong>{a.signed_name}</strong>
          <small>{a.answered_at && day(a.answered_at)}</small>
        </div>
      </article>
      <button type="button" className="btn btn-outline sign-print" onClick={() => window.print()}>
        <Printer size={15} /> Print or save as PDF
      </button>
    </>
  );
}

function SignaturePad({
  strokes,
  onChange,
}: {
  strokes: number[][];
  onChange: (s: number[][]) => void;
}) {
  const now = useRef<number[][] | null>(null);
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const at = (v: number, max: number) => Math.round(Math.min(max, Math.max(0, v)));
    return [
      at(((e.clientX - box.left) / box.width) * PAD.width, PAD.width),
      at(((e.clientY - box.top) / box.height) * PAD.height, PAD.height),
    ];
  };
  const stop = () => (now.current = null);
  return (
    <div className="sign-pad">
      <svg
        viewBox={`0 0 ${PAD.width} ${PAD.height}`}
        role="img"
        aria-label="Draw your signature here"
        onPointerDown={(e) => {
          if (e.button) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          now.current = [...strokes, point(e)];
          onChange(now.current);
        }}
        onPointerMove={(e) => {
          const all = now.current;
          if (!all) return;
          const last = all[all.length - 1]!;
          const [x, y] = point(e) as [number, number];
          // Tiny moves only make the drawing bigger to save, not nicer.
          if (Math.hypot(x - last[last.length - 2]!, y - last[last.length - 1]!) < 3) return;
          now.current = [...all.slice(0, -1), [...last, x, y]];
          onChange(now.current);
        }}
        onPointerUp={stop}
        onPointerCancel={stop}
      >
        <Drawing strokes={strokes} />
      </svg>
      {strokes.length ? (
        <button type="button" className="text-link" onClick={() => onChange([])}>
          Clear
        </button>
      ) : (
        <span aria-hidden="true">Draw here with your mouse or finger</span>
      )}
    </div>
  );
}

/** Read it, sign it, or look at the signed copy again. */
export function AgreementPage() {
  const load = useServerFn(myAgreement);
  const q = useQuery({
    queryKey: ["my-agreement"],
    queryFn: () => load(),
    refetchOnWindowFocus: false,
  });
  if (q.error) return <ErrorNote error={q.error} />;
  if (q.isPending) return <Spinner />;
  const { waiting, doc, signed } = q.data;
  if (waiting && doc)
    return <SignForm key={waiting.id} id={waiting.id} role={waiting.role} doc={doc} />;
  if (signed)
    return (
      <>
        <header className="iv-head">
          <span className="eyebrow">Mantra team</span>
          <h1>Your agreement is signed</h1>
          <p className="muted">This is your copy. You can come back to it any time.</p>
        </header>
        <SignedPaper a={signed} />
      </>
    );
  return (
    <div className="empty">
      <h3>Nothing to sign</h3>
      <p>When you join the Mantra team, your agreement shows up here.</p>
      <Link to="/dashboard" className="btn btn-light btn-sm">
        Back to workspaces
      </Link>
    </div>
  );
}

function SignForm({ id, role, doc }: { id: string; role: string; doc: AgreementDoc }) {
  const signFn = useServerFn(signAgreement);
  const declineFn = useServerFn(declineAgreement);
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Signature["kind"]>("drawn");
  const [strokes, setStrokes] = useState<number[][]>([]);
  const [ticks, setTicks] = useState(TICKS.map(() => false));
  const done = async () => {
    // Signing can open their portal, so everything about them is loaded again.
    await client.invalidateQueries();
    window.scrollTo({ top: 0 });
  };
  const sign = useMutation({
    mutationFn: () =>
      signFn({
        data: {
          agreementId: id,
          version: doc.version,
          name,
          signature: kind === "typed" ? { kind } : { kind, strokes },
          ticks: ticks.map(() => true as const),
        },
      }),
    onSuccess: async () => {
      toast.success("Signed. Welcome to the team!");
      await done();
    },
    onError: (e) => toast.error(e.message),
  });
  const decline = useMutation({
    mutationFn: () => declineFn({ data: { agreementId: id } }),
    onSuccess: done,
    onError: (e) => toast.error(e.message),
  });
  const missing =
    name.trim().length < 2
      ? "Fill in your Discord username"
      : kind === "drawn" && !isDrawn(strokes)
        ? "Draw your signature"
        : ticks.includes(false)
          ? "Tick every box"
          : null;
  const busy = sign.isPending || decline.isPending;
  return (
    <>
      <header className="iv-head">
        <span className="eyebrow">Mantra team</span>
        <h1>{doc.title}</h1>
        <p className="muted">
          You need to sign this before you can start as {role}. Read it all, then sign at the
          bottom.
        </p>
      </header>
      <article className="card sign-paper">
        <DocBody text={doc.body} />
      </article>
      <section className="card form sign-form">
        <h2>Your signature</h2>
        <Field
          label="Discord username"
          hint="Not your real name. Only you and Mantra admins see it."
        >
          <input
            value={name}
            maxLength={40}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <div className="mp-page admin-switch">
          <Chips
            value={kind}
            onChange={setKind}
            options={[
              { key: "drawn", label: "Draw it" },
              { key: "typed", label: "Type it" },
            ]}
          />
        </div>
        {kind === "drawn" ? (
          <SignaturePad strokes={strokes} onChange={setStrokes} />
        ) : (
          <div className="sign-pad">
            <span className="sign-typed">{name.trim() || "Your username"}</span>
          </div>
        )}
        {TICKS.map((t, n) => (
          <Checkbox
            key={t}
            checked={ticks[n]!}
            label={t}
            onChange={(v) => setTicks((all) => all.map((x, k) => (k === n ? v : x)))}
          />
        ))}
        <div className="iv-foot">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={() =>
              void confirmed("Don't want to sign?", {
                body: "You can't work on the Mantra team without it. An admin gets a message, and can ask you again later.",
                confirmLabel: "I don't want to sign",
                danger: true,
              }).then((ok) => ok && decline.mutate())
            }
          >
            I don't want to sign
          </button>
          <button
            type="button"
            className="btn btn-light"
            disabled={!!missing || busy}
            onClick={() => sign.mutate()}
          >
            {sign.isPending ? "One moment…" : (missing ?? "Sign the agreement")}
          </button>
        </div>
      </section>
    </>
  );
}
