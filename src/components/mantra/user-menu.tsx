import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BadgeCheck,
  BookOpen,
  ChevronDown,
  LayoutGrid,
  LifeBuoy,
  LogOut,
  ShieldCheck,
} from "lucide-react";
import { useMantraAuth } from "./auth-context";
import { Avatar } from "./ui";
import { signOut } from "@/lib/mantra/oauth";
import { getMe } from "@/lib/mantra/admin.functions";
import { getSetupStatus } from "@/lib/mantra/setup.functions";

export function useDisplayName() {
  const { user } = useMantraAuth();
  const m = user?.user_metadata ?? {};
  return {
    name: String(m["full_name"] ?? m["preferred_username"] ?? m["name"] ?? user?.email ?? "You"),
    avatar: (m["avatar_url"] as string | undefined) ?? (m["picture"] as string | undefined) ?? null,
  };
}

export function UserMenu({ compact = false }: { compact?: boolean }) {
  const { name, avatar } = useDisplayName();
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
    to: "/dashboard" | "/verify" | "/admin" | "/help" | "/setup" | "/support",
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
        className={`am-trigger ${compact ? "is-compact" : ""} ${open ? "is-open" : ""}`}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Account menu"
      >
        <Avatar name={name} src={avatar} size={34} />
        {!compact && (
          <>
            <span className="user-menu-name">{name}</span>
            <ChevronDown size={15} className="am-chevron" />
          </>
        )}
      </button>
      {open && (
        <div className="am" role="menu">
          <div className="am-head">
            <strong>{name}</strong>
            <small>@{handle}</small>
          </div>
          <div className="am-list">
            {item("/dashboard", "Dashboard", LayoutGrid)}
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
        </div>
      )}
    </div>
  );
}
