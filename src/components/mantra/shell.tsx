import { useState, type ReactNode } from 'react';
import { Link, useRouterState } from '@tanstack/react-router';
import { LayoutDashboard, Layers3, UsersRound, CalendarDays, ClipboardList, Bot, Settings2, ChevronDown, ChevronRight, Bell, Search, ArrowUpRight, Menu, X, CircleHelp, Sparkles, Command, LogOut } from 'lucide-react';
import { Brand } from './brand';
import { useMantraAuth } from './auth-context';
import { supabase } from '@/integrations/supabase/client';
import { useQueryClient } from '@tanstack/react-query';
const mainNav = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/workspaces', label: 'Workspaces', icon: Layers3 },
  { to: '/team', label: 'Staff management', icon: UsersRound },
  { to: '/sessions', label: 'Sessions', icon: CalendarDays },
  { to: '/applications', label: 'Applications', icon: ClipboardList },
] as const;
export function Shell({ children, title = 'Overview' }: { children: ReactNode; title?: string }) {
  const pathname = useRouterState({ select: s => s.location.pathname });
  const [mobile, setMobile] = useState(false);
  const [search, setSearch] = useState(false);
  const [notifications, setNotifications] = useState(false);
  const { user } = useMantraAuth();
  const queryClient = useQueryClient();
  const display = user?.user_metadata['full_name'] ?? user?.user_metadata['name'] ?? 'Explorer';
  return <div className="app-layout">
    <aside className={`sidebar ${mobile ? 'sidebar-open' : ''}`}>
      <Link to="/" className="brand-link"><Brand /></Link>
      <button className="org-switch" onClick={() => setSearch(true)}><span className="org-avatar">M</span><span><strong>Mantra workspace</strong><small>Community management</small></span><ChevronDown size={15} /></button>
      <div className="nav-label">WORKSPACE</div>
      <nav aria-label="Main navigation">{mainNav.map(item => <Link key={item.to} to={item.to} onClick={() => setMobile(false)} className={`nav-item ${pathname === item.to ? 'nav-active' : ''}`}><item.icon size={18}/><span>{item.label}</span>{item.label === 'Applications' && <span className="nav-count">8</span>}</Link>)}</nav>
      <div className="nav-label tools-label">TOOLS & SETTINGS</div>
      <nav aria-label="Workspace tools"><Link to="/bot" className={`nav-item ${pathname === '/bot' ? 'nav-active' : ''}`}><Bot size={18}/><span>Mantra bot</span><span className="new-pill">NEW</span></Link><Link to="/settings" className={`nav-item ${pathname === '/settings' ? 'nav-active' : ''}`}><Settings2 size={18}/><span>Settings</span></Link></nav>
      <div className="sidebar-bottom"><div className="upgrade-box"><div className="upgrade-heading"><Sparkles size={16}/><strong>A little more possibility.</strong></div><p>Your community, without limits.<br/>Explore what's next for Mantra.</p><Link to="/bot">Explore Mantra <ArrowUpRight size={14}/></Link></div><Link to="/help" className="nav-item"><CircleHelp size={18}/><span>Help & resources</span><ArrowUpRight size={14}/></Link>
      <div className="user-box"><span className="user-avatar">{String(display).slice(0,1)}</span><span><strong>{String(display)}</strong><small>{user ? 'Workspace owner' : 'Preview account'}</small></span>{user ? <button aria-label="Sign out" onClick={async () => { await queryClient.cancelQueries(); queryClient.clear(); await supabase.auth.signOut(); }}><LogOut size={16}/></button> : <Link to="/auth" aria-label="Sign in"><ChevronRight size={16}/></Link>}</div></div>
    </aside>
    <div className="main-column"><header className="topbar"><div className="breadcrumb"><button className="mobile-menu icon-button" aria-label="Open navigation" onClick={() => setMobile(!mobile)}><Menu size={20}/></button><span className="breadcrumb-icon"><LayoutDashboard size={16}/></span><span>Workspace</span><ChevronRight size={14}/><strong>{title}</strong></div><div className="topbar-actions"><button className="search-trigger" onClick={() => setSearch(true)}><Search size={16}/><span>Search anything...</span><kbd>⌘ K</kbd></button><span className="topbar-separator"/><button className="icon-button notification-trigger" aria-label="Notifications" onClick={() => setNotifications(!notifications)}><Bell size={19}/><i/></button><Link to="/auth" className="top-avatar" aria-label="Account">{String(display).slice(0,1)}</Link></div></header>
    <main className="page-content">{children}<footer className="page-footer"><span>Made for communities. Built with care.</span><span><span className="status-dot"/> Mantra preview <span className="footer-divider">/</span> © 2026 Mantra</span></footer></main></div>
    {notifications && <div className="notification-panel"><strong>You're all caught up</strong><p>Workspace notifications will appear here once your bot is connected.</p><button className="text-button" onClick={() => setNotifications(false)}>Close</button></div>}
    {search && <div className="modal-overlay" onClick={() => setSearch(false)}><div className="search-dialog" role="dialog" aria-modal="true" aria-label="Search Mantra" onClick={e => e.stopPropagation()}><div className="dialog-heading"><h2>Where would you like to go?</h2><button className="icon-button" aria-label="Close search" onClick={() => setSearch(false)}><X size={20}/></button></div>{mainNav.map(item => <Link key={item.to} to={item.to} onClick={() => setSearch(false)} className="search-result"><item.icon size={18}/>{item.label}<ArrowUpRight size={16}/></Link>)}<small className="search-hint"><Command size={13}/> Your workspace, a click away.</small></div></div>}
  </div>;
}
