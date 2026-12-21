import { useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { DiscordIcon, RobloxIcon } from "@/components/mantra/brand";
import type { MantraUser } from "@/components/mantra/auth-context";
import { Modal } from "@/components/mantra/ui";
import { linkProvider, type Provider } from "@/lib/mantra/oauth";
import { GlassButton } from "@/components/liquid-glass";

const PROMPTED_KEY = "mantra-link-prompted";
const NAMES: Record<Provider, string> = { discord: "Discord", roblox: "Roblox" };

/** Which provider this account is missing, or null when it has both (or neither, e.g. email). */
function missingProvider(user: MantraUser | null): Provider | null {
  if (!user) return null;
  const ids = user.identities ?? [];
  const hasDiscord = ids.some((i) => i.provider === "discord");
  const hasRoblox = ids.some((i) => i.provider.includes("roblox"));
  if (hasDiscord && !hasRoblox) return "roblox";
  if (hasRoblox && !hasDiscord) return "discord";
  return null;
}

const Icon = ({ p, size = 18 }: { p: Provider; size?: number }) =>
  p === "discord" ? <DiscordIcon size={size} /> : <RobloxIcon size={size} />;

function explain(p: Provider) {
  const other = p === "discord" ? "Roblox" : "Discord";
  return `Link ${NAMES[p]} so logging in with ${other} or ${NAMES[p]} opens this same account. If you already made a separate Mantra account with ${NAMES[p]}, its workspaces and roles move into this one.`;
}

/**
 * Asks people who signed in with only one provider to link the other.
 * Pops up once per visit after login and stays on the dashboard as a card until linked.
 */
export function LinkAccounts({ user }: { user: MantraUser | null }) {
  const missing = missingProvider(user);
  const [open, setOpen] = useState(false);

  // Coming back from a successful link: say so and tidy the address bar.
  useEffect(() => {
    const url = new URL(window.location.href);
    const linked = url.searchParams.get("linked") as Provider | null;
    if (!linked || !(linked in NAMES)) return;
    toast.success(`${NAMES[linked]} linked. Both logins now open this account.`);
    url.searchParams.delete("linked");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, []);

  useEffect(() => {
    if (!missing) return;
    try {
      if (sessionStorage.getItem(PROMPTED_KEY)) return;
      sessionStorage.setItem(PROMPTED_KEY, "1");
    } catch {
      /* storage blocked: just show the card */
      return;
    }
    setOpen(true);
  }, [missing]);

  if (!missing) return null;
  const link = () => linkProvider(missing, `/dashboard?linked=${missing}`);

  return (
    <>
      <div className={`link-card link-${missing}`}>
        <span className="link-card-icon">
          <Icon p={missing} />
        </span>
        <div className="list-grow">
          <strong>Link your {NAMES[missing]} account</strong>
          <small>{explain(missing)}</small>
        </div>
        <GlassButton material="tinted" type="submit" className="btn btn-light btn-sm" onClick={link}>
          <Icon p={missing} size={14} /> Link {NAMES[missing]}
        </GlassButton>
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Link your ${NAMES[missing]} account`}
        description={explain(missing)}
      >
        <div className="link-modal-accounts">
          <span className="is-on">
            <Icon p={missing === "discord" ? "roblox" : "discord"} size={16} />
            {missing === "discord" ? "Roblox" : "Discord"} linked
          </span>
          <span>
            <Icon p={missing} size={16} />
            {NAMES[missing]} not linked
          </span>
        </div>
        <div className="form-actions">
          <GlassButton material="clear" type="submit" className="btn btn-outline" onClick={() => setOpen(false)}>
            Not now
          </GlassButton>
          <GlassButton material="tinted" type="submit" className="btn btn-light" onClick={link}>
            <Icon p={missing} size={15} /> Link {NAMES[missing]}
          </GlassButton>
        </div>
      </Modal>
    </>
  );
}
