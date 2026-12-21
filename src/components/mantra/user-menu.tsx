import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BadgeCheck,
  BookOpen,
  ChevronDown,
  LayoutGrid,
  Inbox,
  LifeBuoy,
  LogOut,
  Settings as SettingsIcon,
  ShieldCheck,
} from "lucide-react";
import { useMantraAuth } from "./auth-context";
import { Avatar } from "./ui";
import { signOut } from "@/lib/mantra/oauth";
import { getMe } from "@/lib/mantra/admin.functions";
import { getSetupStatus } from "@/lib/mantra/setup.functions";
import { robloxHeadshots } from "@/lib/mantra/api.functions";
import { GlassCard, GlassLayer } from "@/components/liquid-glass";

export function useDisplayName() {
  const { user } = useMantraAuth();
  const m = user?.user_metadata ?? {};
  const direct = [m["full_name"], m["preferred_username"], m["name"], m["user_name"]]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .find(Boolean);
  const email = user?.email ?? "";
  const local = email.includes("@") ? email.slice(0, email.indexOf("@")) : email;
  return {
    name: direct || local || "You",
    avatar: (m["avatar_url"] as string | undefined) ?? (m["picture"] as string | undefined) ?? null,
  };
}

/**
 * Both profile pictures when Discord and Roblox are linked: Discord is the main one and the
 * Roblox headshot sits smaller on its corner. One linked account shows just that picture.
 */
export function useLinkedAvatars() {
  const { user } = useMantraAuth();
  const m = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof m[k] === "string" && m[k] ? (m[k] as string) : null);
  const discordId = str("discord_id");
  const robloxId = str("roblox_id");
  const loadHeads = useServerFn(robloxHeadshots);
  // Accounts linked before pictures were stored per provider: look the headshot up.
  const head = useQuery({
    queryKey: ["roblox-head", robloxId],
    queryFn: () => loadHeads({ data: { userIds: [Number(robloxId)] } }),
    enabled: !!robloxId && !str("roblox_avatar") && /^\d+$/.test(robloxId ?? ""),
    staleTime: 3600000,
  });
  const robloxPic =
    str("roblox_avatar") ?? (robloxId ? (head.data?.[Number(robloxId)] ?? null) : null);
  const discordPic = str("discord_avatar") ?? (discordId ? str("avatar_url") : null);
  if (discordId && robloxId) return { main: discordPic, badge: robloxPic, both: true };
  return {
    main: discordPic ?? robloxPic ?? str("avatar_url") ?? str("picture"),
    badge: null,
    both: false,
  };
}

export function LinkedAvatar({ name, size = 34 }: { name: string; size?: number }) {
  const { main, badge, both } = useLinkedAvatars();
  return (
    <span
      className={`linked-avatar ${both ? "has-badge" : ""}`}
      style={{ width: size, height: size }}
    >
      <Avatar name={name} src={main} size={size} />
      {both && (
        <span className="linked-avatar-badge" title="Roblox account">
          <Avatar name={name} src={badge} size={Math.round(size * 0.46)} />
        </span>
      )}
    </span>
  );
}

export function UserMenu({ compact = false }: { compact?: boolean }) {
  const { name } = useDisplayName();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const client = useQueryClient();
  const { user } = useMantraAuth();
  const loadMe = useServerFn(getMe);
  const me = useQuery({
    queryKey: ["me", user?.id],
    queryFn: () => loadMe(),
    enabled: !!user,
    staleTime: 300000,
  });
  const loadSetup = useServerFn(getSetupStatus);
  const setup = useQuery({
    queryKey: ["setup-status"],
    queryFn: () => loadSetup(),
    enabled: !!user && !!me.data && !me.data.siteRole,
    staleTime: 60000,
  });
  const setupOpen = !!setup.data && (setup.data.open || !setup.data.databaseReady);
  useEffect(() => {
    const close = (e: MouseEvent) =>
      ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, []);
  const handle = String(
    user?.user_metadata?.["preferred_username"] ?? user?.user_metadata?.["user_name"] ?? name,
  );
  const item = (
    to: "/dashboard" | "/verify" | "/admin" | "/help" | "/setup" | "/support" | "/settings",
    label: string,
    Icon: typeof LayoutGrid,
  ) => (
    <Link to={to} className="am-item" role="menuitem" onClick={() => setOpen(false)}>
      <Icon size={17} strokeWidth={1.75} />
      {label}
    </Link>
  );
  return (
    <div className="user-menu" ref={ref}>
      <button
        data-glass-host=""
        className={`am-trigger glass-trigger ${compact ? "is-compact" : ""} ${open ? "is-open" : ""}`}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Account menu"
      >
        <GlassLayer material="clear" tint={0.72} blur={6} swell={false} pull={false} />
        <LinkedAvatar name={name} size={34} />
        {!compact && (
          <>
            <span className="user-menu-name">{name}</span>
            <ChevronDown size={15} className="am-chevron" />
          </>
        )}
      </button>
      {open && (
        <GlassCard
          material="clear"
          tint={0.82}
          blur={12}
          className="am rounded-[20px]"
          role="menu"
        >
          <div className="am-head am-head-row">
            <LinkedAvatar name={name} size={42} />
            <span>
              <strong>{name}</strong>
              <small>@{handle}</small>
            </span>
          </div>
          <div className="am-list">
            {item("/dashboard", "Dashboard", LayoutGrid)}
            <Link
              to="/dashboard"
              search={{ tab: "inbox" }}
              className="am-item"
              role="menuitem"
              onClick={() => setOpen(false)}
            >
              <Inbox size={17} strokeWidth={1.75} />
              Inbox
            </Link>
            {item("/verify", "Verification", BadgeCheck)}
            {me.data?.siteRole
              ? item(
                  "/admin",
                  me.data.siteRole === "admin"
                    ? "Admin portal"
                    : me.data.siteRole === "moderator"
                      ? "Moderation portal"
                      : "Staff portal",
                  ShieldCheck,
                )
              : setupOpen && item("/setup", "Set up admin portal", ShieldCheck)}
            {item("/settings", "Settings", SettingsIcon)}
            {item("/support", "Support Central", LifeBuoy)}
            {item("/help", "Docs", BookOpen)}
          </div>
          <button
            className="am-item am-signout"
            role="menuitem"
            onClick={async () => {
              await client.cancelQueries();
              client.clear();
              await signOut();
              window.location.assign("/");
            }}
          >
            <LogOut size={17} strokeWidth={1.75} />
            Sign out
          </button>
        </GlassCard>
      )}
    </div>
  );
}
