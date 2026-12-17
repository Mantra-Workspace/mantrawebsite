import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BadgeCheck, LayoutGrid, LogOut, ShieldCheck } from "lucide-react";
import { useMantraAuth } from "./auth-context";
import { Avatar } from "./ui";
import { signOut } from "@/lib/mantra/oauth";
import { getMe } from "@/lib/mantra/admin.functions";

export function useDisplayName() {
  const { user } = useMantraAuth();
  const m = user?.user_metadata ?? {};
  return {
    name: String(m["full_name"] ?? m["preferred_username"] ?? m["name"] ?? user?.email ?? "You"),
    avatar: (m["avatar_url"] as string | undefined) ?? (m["picture"] as string | undefined) ?? null,
  };
}

export function UserMenu() {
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
  useEffect(() => {
    const close = (e: MouseEvent) =>
      ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  return (
    <div className="user-menu" ref={ref}>
      <button className="user-menu-btn" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Avatar name={name} src={avatar} size={28} />
        <span className="user-menu-name">{name}</span>
      </button>
      {open && (
        <div className="menu">
          <Link to="/dashboard" className="menu-item" onClick={() => setOpen(false)}>
            <LayoutGrid size={15} /> Workspaces
          </Link>
          <Link to="/verify" className="menu-item" onClick={() => setOpen(false)}>
            <BadgeCheck size={15} /> Verification
          </Link>
          {me.data?.isAdmin && (
            <Link to="/admin" className="menu-item" onClick={() => setOpen(false)}>
              <ShieldCheck size={15} /> Site admin
            </Link>
          )}
          <button
            className="menu-item menu-danger"
            onClick={async () => {
              await client.cancelQueries();
              client.clear();
              await signOut();
              window.location.assign("/");
            }}
          >
            <LogOut size={15} /> Log out
          </button>
        </div>
      )}
    </div>
  );
}
