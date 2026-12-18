import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check } from "lucide-react";
import { SiteFooter, SiteNav } from "@/components/mantra/site-chrome";
import { CtaSection, FaqSection, PageIntro, PricingSection } from "@/components/mantra/marketing";
import { ErrorNote, Field, Modal } from "@/components/mantra/ui";
import { submitPlanInquiry } from "@/lib/mantra/support.functions";
import { useReveal } from "@/components/mantra/ui";
import { canonicalLink, socialMeta } from "@/lib/seo";

export const Route = createFileRoute("/pricing")({
  head: () => ({
    links: [canonicalLink("/pricing")],
    meta: [
      { title: "Pricing | Mantra" },
      {
        name: "description",
        content: "Mantra is free to start. Pro and Ultra add room for bigger teams.",
      },
      ...socialMeta(
        "Pricing | Mantra",
        "Mantra is free to start. Pro and Ultra add room for bigger teams.",
        "/pricing",
      ),
    ],
  }),
  component: PricingPage,
});

type PlanName = "pro" | "ultra";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function InquiryModal({ plan, onClose }: { plan: PlanName | null; onClose: () => void }) {
  const submit = useServerFn(submitPlanInquiry);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [groupName, setGroupName] = useState("");
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState("");
  const [done, setDone] = useState(false);
  const run = useMutation({
    mutationFn: (planName: PlanName) =>
      submit({
        data: {
          name: name.trim(),
          email: email.trim(),
          groupName: groupName.trim() || undefined,
          plan: planName,
          message: message.trim(),
        },
      }),
    onSuccess: () => setDone(true),
    onError: (e) => setGeneral(e.message),
  });

  useEffect(() => {
    if (plan) {
      setDone(false);
      setErrors({});
      setGeneral("");
    }
  }, [plan]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!plan || run.isPending) return;
    setErrors({});
    setGeneral("");
    const next: Record<string, string> = {};
    if (name.trim().length < 2) next["name"] = "Enter your name.";
    if (!EMAIL_RE.test(email.trim())) next["email"] = "Enter a valid email address.";
    if (message.trim().length < 5) next["message"] = "Tell us a little about your group.";
    if (Object.keys(next).length) {
      setErrors(next);
      return;
    }
    run.mutate(plan);
  }

  const label = plan ? (plan === "pro" ? "Pro" : "Ultra") : "Pro";
  return (
    <Modal
      open={!!plan}
      onClose={onClose}
      title={done ? "Thanks, we got it" : `Ask about ${label}`}
      {...(done
        ? {}
        : {
            description:
              "Leave your details and the Mantra team will get back to you. No account needed.",
          })}
    >
      {done ? (
        <div className="form">
          <p className="muted">
            We'll reply to <strong>{email.trim()}</strong> about the {label} plan. You can also{" "}
            <Link to="/auth" className="link" onClick={onClose}>
              create a free account
            </Link>{" "}
            in the meantime.
          </p>
          <div className="form-actions">
            <button type="button" className="btn btn-light" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <form className="form" noValidate onSubmit={onSubmit}>
          <Field label="Your name">
            <input
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setErrors((p) => ({ ...p, name: "" }));
              }}
              maxLength={80}
              autoComplete="name"
              aria-invalid={errors["name"] ? "true" : undefined}
              aria-describedby={errors["name"] ? "inquiry-name-error" : undefined}
              required
            />
            {errors["name"] && (
              <p className="auth__field-error" id="inquiry-name-error" role="alert">
                {errors["name"]}
              </p>
            )}
          </Field>
          <Field label="Email">
            <input
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setErrors((p) => ({ ...p, email: "" }));
              }}
              type="email"
              inputMode="email"
              autoComplete="email"
              maxLength={160}
              aria-invalid={errors["email"] ? "true" : undefined}
              aria-describedby={errors["email"] ? "inquiry-email-error" : undefined}
              required
            />
            {errors["email"] && (
              <p className="auth__field-error" id="inquiry-email-error" role="alert">
                {errors["email"]}
              </p>
            )}
          </Field>
          <Field label="Group or community name" hint="Optional.">
            <input
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              maxLength={120}
            />
          </Field>
          <Field label="What do you need?">
            <textarea
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                setErrors((p) => ({ ...p, message: "" }));
              }}
              rows={4}
              maxLength={2000}
              placeholder="Team size, what you want to use Mantra for…"
              aria-invalid={errors["message"] ? "true" : undefined}
              aria-describedby={errors["message"] ? "inquiry-message-error" : undefined}
              required
            />
            {errors["message"] && (
              <p className="auth__field-error" id="inquiry-message-error" role="alert">
                {errors["message"]}
              </p>
            )}
          </Field>
          {general && <ErrorNote error={new Error(general)} />}
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn-light" disabled={run.isPending}>
              <Check size={15} /> {run.isPending ? "Sending…" : "Send inquiry"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function PricingPage() {
  const ref = useReveal<HTMLDivElement>();
  const [plan, setPlan] = useState<PlanName | null>(null);

  useEffect(() => {
    const onAsk = (event: Event) => {
      const detail = (event as CustomEvent<{ plan?: string }>).detail;
      const wanted = String(detail?.plan ?? "").toLowerCase();
      setPlan(wanted === "ultra" ? "ultra" : "pro");
    };
    window.addEventListener("mantra:plan-inquiry", onAsk);
    return () => window.removeEventListener("mantra:plan-inquiry", onAsk);
  }, []);

  return (
    <div className="site" ref={ref}>
      <SiteNav />
      <PageIntro
        eyebrow="Pricing"
        title="Start free, grow when you need to"
        text="Every plan gets the whole staff toolkit and the bot. Pro and Ultra add room for bigger teams and a few extras. Paid plans open soon."
      />
      <PricingSection head={false} />
      <section className="section pricing-ask">
        <div className="card pricing-ask-card">
          <div>
            <h2>Want Pro or Ultra for your group?</h2>
            <p className="muted">
              Send us a note and we'll tell you when paid plans open for your group. You don't need
              an account to ask.
            </p>
          </div>
          <div className="page-actions">
            <button type="button" className="btn btn-outline" onClick={() => setPlan("pro")}>
              Ask about Pro
            </button>
            <button type="button" className="btn btn-outline" onClick={() => setPlan("ultra")}>
              Ask about Ultra
            </button>
          </div>
        </div>
      </section>
      <FaqSection />
      <CtaSection />
      <SiteFooter />
      <InquiryModal plan={plan} onClose={() => setPlan(null)} />
    </div>
  );
}
