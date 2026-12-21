import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BadgeCheck, Check, RefreshCw } from "lucide-react";
import { toast } from "@/lib/toast";
import { DiscordIcon, RobloxIcon } from "./brand";
import { ErrorNote, Spinner, timeAgo } from "./ui";
import { LinkedAvatar, useDisplayName } from "./user-menu";
import { getMyVerification, verifySelf } from "@/lib/mantra/api.functions";
import { linkProvider, type Provider } from "@/lib/mantra/oauth";
import { GlassButton, GlassCard } from "@/components/liquid-glass";

/** Your linked accounts and whether the bot treats you as verified, right on the dashboard. */
export function VerificationPanel() {
  const load = useServerFn(getMyVerification);
  const verify = useServerFn(verifySelf);
  const client = useQueryClient();
  const { name } = useDisplayName();
  const q = useQuery({ queryKey: ["my-verification"], queryFn: () => load() });
  const run = useMutation({
    mutationFn: () => verify(),
    onSuccess: (r) => {
      toast.success(`Verified as ${r.roblox_username}. Run /update in Discord to get your roles.`);
      client.invalidateQueries({ queryKey: ["my-verification"] });
    },
    onError: (e) => toast.error(e.message),
  });
  if (q.error) return <ErrorNote error={q.error} />;
  if (q.isPending) return <Spinner />;
  const v = q.data;
  const rows: { p: Provider; label: string; icon: typeof DiscordIcon; who: string | null }[] = [
    { p: "discord", label: "Discord", icon: DiscordIcon, who: v.discord?.name ?? null },
    { p: "roblox", label: "Roblox", icon: RobloxIcon, who: v.roblox?.name ?? null },
  ];
  const both = !!v.discord && !!v.roblox;

  return (
    <div className="verify-panel">
      <GlassCard className="card verify-hero rounded-[20px]">
        <LinkedAvatar name={name} size={64} />
        <div className="list-grow">
          <h2>{v.verified ? `Verified as ${v.verified.roblox_username}` : "Not verified yet"}</h2>
          <p>
            {v.verified
              ? `Servers using Mantra know your Roblox account. Linked ${timeAgo(v.verified.verified_at)}.`
              : both
                ? "Both accounts are linked. Verify once and every Mantra server can give you your roles."
                : "Link Discord and Roblox to verify. You only do this once for every server."}
          </p>
        </div>
        <GlassButton material="tinted" type="submit"
          className="btn btn-light"
          disabled={!both || run.isPending}
          onClick={() => run.mutate()}
        >
          {run.isPending ? <RefreshCw size={15} className="spin" /> : <BadgeCheck size={15} />}{" "}
          {v.verified ? "Refresh" : "Verify"}
        </GlassButton>
      </GlassCard>
      <div className="verify-accounts">
        {rows.map((r) => (
          <div key={r.p} className={`verify-account ${r.who ? "is-on" : ""}`}>
            <span className={`verify-account-icon is-${r.p}`}>
              <r.icon size={18} />
            </span>
            <div className="list-grow">
              <strong>{r.label}</strong>
              <small>{r.who ? `@${r.who}` : "Not linked"}</small>
            </div>
            {r.who ? (
              <span className="chip chip-active">
                <Check size={12} /> Linked
              </span>
            ) : (
              <GlassButton material="clear" type="submit"
                className="btn btn-outline btn-sm"
                onClick={() => linkProvider(r.p, "/dashboard?tab=verification")}
              >
                Link {r.label}
              </GlassButton>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
